// 将棋の対局部屋(メモリ上)。参加・指し手・投了・時間切れを管理し、SSEで全員に局面を配る。
const crypto = require('node:crypto');
const shogi = require('./shogi');
const chushogi = require('./chushogi');
const { pickMove } = require('./shogiai');
const chuPick = require('./chuai').pickMove;

// 将棋(九路)と中将棋は、同じ部屋の仕組みで、ルールだけを入れ替える
const VARIANTS = {
  std: { eng: shogi, pick: pickMove, label: '将棋' },
  chu: { eng: chushogi, pick: chuPick, label: '中将棋' },
};

// 持ち時間: main=持ち時間(秒) byo=秒読み(秒) inc=1手ごとの加算(秒)。null は無制限
const MODES = {
  casual: { label: 'のんびり(時間無制限)', main: null, byo: 0, inc: 0 },
  standard: { label: '10分 + 秒読み30秒', main: 600, byo: 30, inc: 0 },
  short: { label: '3分 + 秒読み10秒', main: 180, byo: 10, inc: 0 },
  fischer: { label: '5分 + 1手5秒加算', main: 300, byo: 0, inc: 5 },
};
const KAN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const ZEN = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９'];
const NAME = { P: '歩', L: '香', N: '桂', S: '銀', G: '金', B: '角', R: '飛', K: '玉', '+P': 'と', '+L': '成香', '+N': '成桂', '+S': '成銀', '+B': '馬', '+R': '龍' };
const MAX_GAMES = 100;
const CPU_ID = -1;
const CPU_LEVELS = { 1: '入門', 2: '初級', 3: '中級', 4: '上級' };

function createShogi({ now = () => Date.now(), cpuDelay = () => 500 + Math.random() * 700, store = null } = {}) {
  let endHook = null; // 対局が終わったら呼ぶ (古墳ポイント用)
  const games = new Map();
  const keep = require('./roomstore').persister(store);

  const snap = (g) => ({ board: g.board.map((r) => r.map((p) => (p ? { ...p } : null))), hands: g.hands.map((h) => ({ ...h })), lnl: !!g.lnl });
  const notate = (before, mv, last, variant) => {
    if (variant === 'chu') return chushogi.notate(before, mv, last);
    const o = before.turn;
    const dest = `${ZEN[9 - mv.t[0]]}${KAN[mv.t[1] + 1]}`;
    const same = last && last.t[0] === mv.t[0] && last.t[1] === mv.t[1] ? '同' : dest;
    if (mv.d) return `${o ? '△' : '▲'}${dest}${NAME[mv.d]}打`;
    const p = before.board[mv.f[1]][mv.f[0]];
    return `${o ? '△' : '▲'}${same}${NAME[p.t]}${mv.p ? '成' : ''}`;
  };

  const clockLeft = (r, o) => {
    const m = MODES[r.mode];
    if (m.main == null) return null;
    let main = r.clock[o];
    if (r.status === 'play' && r.g.turn === o) main -= now() - r.turnAt;
    return main;
  };
  const budget = (r, o) => { // この手番にあと何ms使えるか(秒読み込み)
    const m = MODES[r.mode];
    if (m.main == null) return Infinity;
    return clockLeft(r, o) + m.byo * 1000;
  };

  const view = (r, uid) => {
    const m = MODES[r.mode];
    const mine = r.players.findIndex((p) => p && p.id === uid);
    const eng = VARIANTS[r.variant].eng;
    const st = r.status === 'play' || r.status === 'done' ? eng.status(r.g) : { check: false, mate: false };
    const out = {
      id: r.id, title: r.title, variant: r.variant, size: r.variant === 'chu' ? chushogi.N : 9, cpu: r.cpu || 0, mode: r.mode, modeLabel: m.label, timed: m.main != null, byo: m.byo, inc: m.inc,
      status: r.status, you: mine, players: r.players.map((p) => p && { id: p.id, name: p.name }),
      board: r.g.board, hands: r.g.hands, turn: r.g.turn, check: r.status === 'play' && st.check,
      last: r.moves.length ? r.moves[r.moves.length - 1].mv : null,
      kifu: r.moves.map((x) => x.text), result: r.result, watchers: r.conns.size,
      clock: [clockLeft(r, 0), clockLeft(r, 1)], serverNow: now(), undone: r.undone || 0,
    };
    if (r.status === 'play' && mine === r.g.turn) out.legal = eng.legalMoves(r.g);
    return out;
  };

  const broadcast = (r) => { if (r.status === 'done' && !r.rewarded && endHook) { r.rewarded = true; try { endHook(r); } catch { /* ポイントの失敗でゲームを止めない */ } }
    keep.persist(r);
    for (const c of r.conns) {
      try { c.res.write(`event: state\ndata: ${JSON.stringify(view(r, c.uid))}\n\n`); } catch { /* 切れた接続 */ }
    }
  };

  const finish = (r, winner, reason) => {
    r.status = 'done'; r.result = { winner, reason }; r.endedAt = now();
    clearTimeout(r.timer);
    broadcast(r);
  };
  const arm = (r) => {
    clearTimeout(r.timer);
    if (r.status !== 'play') return;
    const left = budget(r, r.g.turn);
    if (left === Infinity) return;
    r.timer = setTimeout(() => { if (r.status === 'play') finish(r, 1 - r.g.turn, 'timeout'); }, Math.max(0, left) + 50);
    r.timer.unref?.();
  };

  const start = (r) => {
    r.status = 'play'; r.turnAt = now(); r.updatedAt = now();
    const m = MODES[r.mode];
    r.clock = [m.main == null ? 0 : m.main * 1000, m.main == null ? 0 : m.main * 1000];
    r.snaps.push(snap(r.g));
    arm(r); broadcast(r); cpuTurn(r);
  };
  // CPUの番なら、少し間をおいて指す
  const cpuTurn = (r) => {
    if (r.status !== 'play' || !r.cpu || r.players[r.g.turn]?.id !== CPU_ID) return;
    const timer = setTimeout(() => {
      if (r.status !== 'play' || r.players[r.g.turn]?.id !== CPU_ID) return;
      const m = VARIANTS[r.variant].pick(r.g, r.cpu);
      const err = m && api.move(r, CPU_ID, m, { fromCpu: true });
      if (err) finish(r, 1 - r.g.turn, 'resign');
    }, cpuDelay());
    timer.unref?.();
  };

  const sweep = () => {
    for (const [id, r] of games) {
      const idle = now() - (r.endedAt || r.updatedAt);
      if (!r.conns.size && (r.status === 'done' ? idle > 10 * 60_000 : idle > 6 * 3600_000)) { clearTimeout(r.timer); games.delete(id); keep.forget(id); }
    }
  };

  const api = {
    setOnEnd(f) { endHook = f; },
    MODES, CPU_LEVELS, VARIANTS,
    // 再起動のまえの部屋を戻す。持ち時間は、止まっていた間は減らさない (戻した時点から数え直す)
    async restore() {
      for (const r of await keep.load()) {
        if (games.has(r.id)) continue;
        games.set(r.id, r);
        if (r.status === 'play') { r.turnAt = now(); arm(r); cpuTurn(r); }
      }
    },
    create(user, title, mode, side, cpu = 0, variant = 'std') {
      sweep();
      if (games.size >= MAX_GAMES) return null;
      const id = crypto.randomBytes(5).toString('hex');
      const r = { id, title, mode: MODES[mode] ? mode : 'casual', players: [null, null], status: 'wait', variant: VARIANTS[variant] ? variant : 'std', g: (VARIANTS[variant] || VARIANTS.std).eng.newGame(),
        moves: [], snaps: [], cpu: CPU_LEVELS[cpu] ? Number(cpu) : 0, conns: new Set(), result: null, clock: [0, 0], turnAt: 0, updatedAt: now(), hostId: user.id };
      const slot = side === 'gote' ? 1 : side === 'random' ? (Math.random() < 0.5 ? 0 : 1) : 0;
      r.players[slot] = { id: user.id, name: user.display_name || user.username };
      games.set(id, r);
      if (r.cpu) { // CPU戦は、すぐ始まる
        r.players[1 - slot] = { id: CPU_ID, name: `CPU(${CPU_LEVELS[r.cpu]})` };
        start(r);
      }
      return r;
    },
    get: (id) => games.get(id),
    list: () => [...games.values()].filter((r) => r.status !== 'done' || now() - r.endedAt < 10 * 60_000),
    mineActive: (uid) => [...games.values()].find((r) => r.status !== 'done' && r.players.some((p) => p && p.id === uid)),
    view,
    connect(r, user, res) {
      const c = { uid: user.id, res };
      r.conns.add(c);
      res.write(`event: state\ndata: ${JSON.stringify(view(r, user.id))}\n\n`);
      res.on('close', () => { r.conns.delete(c); r.updatedAt = now(); broadcast(r); });
      broadcast(r);
    },
    join(r, user) {
      if (r.status !== 'wait') return '対局はもう始まっています。';
      if (r.players.some((p) => p && p.id === user.id)) return 'すでに参加しています。';
      const slot = r.players[0] ? 1 : 0;
      r.players[slot] = { id: user.id, name: user.display_name || user.username };
      start(r);
      return null;
    },
    move(r, uid, input, opts = {}) {
      if (r.status !== 'play') return '対局中ではありません。';
      const o = r.players.findIndex((p) => p && p.id === uid);
      if (o !== r.g.turn) return 'あなたの番ではありません。';
      const t = now();
      if (t - r.turnAt > budget(r, o)) { finish(r, 1 - o, 'timeout'); return '時間切れです。'; }
      const res = VARIANTS[r.variant].eng.tryMove(r.g, input);
      if (!res) return 'その手は指せません。';
      const m = MODES[r.mode];
      if (m.main != null) { // 持ち時間から引き、秒読み内なら0、加算があれば足す
        r.clock[o] = Math.max(0, r.clock[o] - (t - r.turnAt)) + m.inc * 1000;
      }
      const prev = r.moves.length ? r.moves[r.moves.length - 1].mv : null;
      r.moves.push({ mv: res.move, text: notate(r.g, res.move, prev, r.variant) });
      r.g = res.game; r.turnAt = t; r.updatedAt = t;
      r.snaps.push(snap(r.g));
      const st = VARIANTS[r.variant].eng.status(r.g);
      if (st.mate) finish(r, o, 'mate'); else { arm(r); broadcast(r); if (!opts.fromCpu) cpuTurn(r); }
      return null;
    },
    act(r, uid, body) {
      const o = r.players.findIndex((p) => p && p.id === uid);
      if (body.type === 'resign') {
        if (r.status !== 'play' || o < 0) return '投了できません。';
        finish(r, 1 - o, 'resign'); return null;
      }
      if (body.type === 'undo') { // CPU戦の「待った」: 自分の番に、自分の1手と相手の返しを取り消す
        if (!r.cpu || r.status !== 'play' || o < 0 || r.g.turn !== o || r.moves.length < 2) return '待ったはできません。';
        clearTimeout(r.timer);
        r.moves.length -= 2; r.snaps.length -= 2;
        const s = r.snaps[r.snaps.length - 1];
        r.g = { board: s.board.map((row) => row.map((p) => (p ? { ...p } : null))), hands: s.hands.map((h) => ({ ...h })), turn: o, moves: [], lnl: !!s.lnl };
        r.turnAt = now(); r.updatedAt = now(); r.undone = (r.undone || 0) + 1;
        arm(r); broadcast(r); return null;
      }
      if (body.type === 'cancel') {
        if (r.status !== 'wait' || r.hostId !== uid) return '取り消せません。';
        clearTimeout(r.timer);
        for (const c of r.conns) { try { c.res.write('event: gone\ndata: {}\n\n'); c.res.end(); } catch { /* 切れた接続 */ } }
        games.delete(r.id); keep.forget(r.id); return null;
      }
      return '不明な操作です。';
    },
    history: (r) => ({ snaps: r.snaps, kifu: r.moves.map((m) => m.text), moves: r.moves.map((m) => m.mv) }),
  };
  return api;
}
module.exports = { createShogi, MODES, VARIANTS };
