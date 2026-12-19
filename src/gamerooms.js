// ボードゲームの対局部屋(メモリ上)。ゲームごとのルールは src/games/*.js に分けてある。
const crypto = require('node:crypto');

const GAMES = {};
for (const id of ['reversi', 'gomoku', 'connect4', 'checkers', 'chess', 'hasami', 'go', 'mills', 'diamond', 'haniwa']) { const g = require(`./games/${id}`); GAMES[g.id] = g; }
const CPU_LEVELS = { 1: 'よわい', 2: 'ふつう', 3: 'つよい' };
const MAX_ROOMS = 100;
const CPU_ID = -1;
const REASONS = { territory: '陣取りの得点で決着', five: '5つ並びました', four: '4つ並びました', full: '盤がいっぱいになりました', nomove: '動かせるコマがなくなりました', checkmate: 'チェックメイト', stalemate: 'ステイルメイト', insufficient: '勝負がつきません', draw: '引き分け', repetition: '同じ形が3回', end: '石の数で決着', count: '石の数', score: '陣地の数で決着', few: '石が2つになりました', capture: '駒を取りつくしました', goal: '全部ゴールに入りました', resign: '投了' };

const same = (a, b) => (!a && !b) || (a && b && a[0] === b[0] && a[1] === b[1]);

// 入力された手を、ルール上の手のどれかに照らし合わせる
function matchMove(game, state, input) {
  const list = game.moves(state);
  if (input && input.pass) return list.find((m) => m.pass) || null;
  if (!input || !Array.isArray(input.t)) return null;
  const t = [Number(input.t[0]), Number(input.t[1])];
  const f = Array.isArray(input.f) ? [Number(input.f[0]), Number(input.f[1])] : null;
  let c = list.filter((m) => !m.pass && (game.byColumn ? m.t[0] === t[0] : same(m.t, t)) && same(m.f || null, f));
  if (!c.length) return null;
  if (c.length > 1) {
    const p = input.p && c.find((m) => m.p === input.p);
    if (p) return p;
    const q = c.find((m) => m.p === 'q'); if (q) return q;
    c = c.slice().sort((a, b) => (b.cap?.length || 0) - (a.cap?.length || 0)); // チェッカーは、たくさん取れる手を優先
  }
  return c[0];
}

function createGameRooms({ now = () => Date.now(), cpuDelay = () => 400 + Math.random() * 500, store = null } = {}) {
  let endHook = null; // 対局が終わったら呼ぶ (古墳ポイント用)
  const rooms = new Map();
  const keep = require('./roomstore').persister(store);

  const view = (r, uid) => {
    const g = GAMES[r.game];
    const mine = r.players.findIndex((p) => p && p.id === uid);
    const out = {
      id: r.id, title: r.title, game: r.game, name: g.name, cols: g.cols, rows: g.rows, byColumn: !!g.byColumn,
      cpu: r.cpu, status: r.status, you: mine, players: r.players.map((p) => p && { id: p.id, name: p.name }),
      state: r.state, turn: r.state.turn, result: r.result && { ...r.result, text: REASONS[r.result.reason] || '' }, watchers: r.conns.size, count: r.count,
    };
    if (r.status === 'play' && mine === r.state.turn) {
      const seen = new Set();
      out.legal = g.moves(r.state).map((m) => ({ f: m.f, t: m.t, pass: m.pass })).filter((m) => { const k = JSON.stringify([m.f, m.t, m.pass]); return seen.has(k) ? false : (seen.add(k), true); });
    }
    return out;
  };
  const broadcast = (r) => { if (r.status === 'done' && !r.rewarded && endHook) { r.rewarded = true; try { endHook(r); } catch { /* ポイントの失敗でゲームを止めない */ } }
    keep.persist(r);
    for (const c of r.conns) { try { c.res.write(`event: state\ndata: ${JSON.stringify(view(r, c.uid))}\n\n`); } catch { /* 切れた接続 */ } }
  };
  const finish = (r, winner, reason) => { r.status = 'done'; r.result = { winner, reason }; r.endedAt = now(); broadcast(r); };
  const afterMove = (r) => {
    const res = GAMES[r.game].result(r.state);
    if (res) finish(r, res.winner, res.reason); else { broadcast(r); cpuTurn(r); }
  };
  const cpuTurn = (r) => {
    if (r.status !== 'play' || !r.cpu || r.players[r.state.turn]?.id !== CPU_ID) return;
    const timer = setTimeout(() => {
      if (r.status !== 'play' || r.players[r.state.turn]?.id !== CPU_ID) return;
      const g = GAMES[r.game];
      const m = g.cpu(r.state, r.cpu);
      if (!m) return finish(r, 1 - r.state.turn, 'resign');
      r.state = g.apply(r.state, m); r.count++; r.updatedAt = now();
      afterMove(r);
    }, cpuDelay());
    timer.unref?.();
  };
  const start = (r) => { r.status = 'play'; r.updatedAt = now(); broadcast(r); cpuTurn(r); };
  const sweep = () => {
    for (const [id, r] of rooms) {
      const idle = now() - (r.endedAt || r.updatedAt);
      if (!r.conns.size && (r.status === 'done' ? idle > 10 * 60_000 : idle > 6 * 3600_000)) { rooms.delete(id); keep.forget(id); }
    }
  };

  const api = {
    setOnEnd(f) { endHook = f; },
    // 再起動のまえの部屋を戻す。CPUの番なら続きを指す
    async restore() {
      for (const r of await keep.load()) {
        if (rooms.has(r.id)) continue;
        rooms.set(r.id, r);
        if (r.status === 'play') cpuTurn(r);
      }
    },
    GAMES, CPU_LEVELS,
    create(user, game, title, side, cpu = 0) {
      sweep();
      if (!Object.hasOwn(GAMES, game) || rooms.size >= MAX_ROOMS) return null;
      const id = crypto.randomBytes(5).toString('hex');
      const r = { id, game, title, players: [null, null], status: 'wait', state: GAMES[game].init(), cpu: CPU_LEVELS[cpu] ? Number(cpu) : 0, count: 0, conns: new Set(), result: null, updatedAt: now(), hostId: user.id };
      const slot = side === 'second' ? 1 : side === 'random' ? (Math.random() < 0.5 ? 0 : 1) : 0;
      r.players[slot] = { id: user.id, name: user.display_name || user.username };
      rooms.set(id, r);
      if (r.cpu) { r.players[1 - slot] = { id: CPU_ID, name: `CPU(${CPU_LEVELS[r.cpu]})` }; start(r); }
      return r;
    },
    get: (id) => rooms.get(id),
    list: () => [...rooms.values()].filter((r) => r.status !== 'done' || now() - r.endedAt < 10 * 60_000),
    mineActive: (uid) => [...rooms.values()].find((r) => r.status !== 'done' && r.players.some((p) => p && p.id === uid)),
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
      r.players[r.players[0] ? 1 : 0] = { id: user.id, name: user.display_name || user.username };
      start(r); return null;
    },
    move(r, uid, input) {
      if (r.status !== 'play') return '対局中ではありません。';
      const o = r.players.findIndex((p) => p && p.id === uid);
      if (o !== r.state.turn) return 'あなたの番ではありません。';
      const g = GAMES[r.game];
      const m = matchMove(g, r.state, input);
      if (!m) return 'その手は指せません。';
      r.state = g.apply(r.state, m); r.count++; r.updatedAt = now();
      afterMove(r);
      return null;
    },
    act(r, uid, body) {
      const o = r.players.findIndex((p) => p && p.id === uid);
      if (body.type === 'resign') {
        if (r.status !== 'play' || o < 0) return '投了できません。';
        finish(r, 1 - o, 'resign'); return null;
      }
      if (body.type === 'cancel') {
        if (r.status !== 'wait' || r.hostId !== uid) return '取り消せません。';
        for (const c of r.conns) { try { c.res.write('event: gone\ndata: {}\n\n'); c.res.end(); } catch { /* 切れた接続 */ } }
        rooms.delete(r.id); keep.forget(r.id); return null;
      }
      return '不明な操作です。';
    },
  };
  return api;
}
module.exports = { createGameRooms, GAMES, matchMove };
