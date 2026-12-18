// 回り将棋: 将棋盤のふちをぐるっと1周する、すごろくのような遊び(2〜4人)。
// 歩を5枚振って、表(歩)が出た数だけ進む。自分の陣地(隅)でない隅に止まると、次の隅まで飛ぶ。
const crypto = require('node:crypto');

const RING = 32; const MAX_ROOMS = 60; const TURN_MS = 45_000;
const COLORS = ['#d33', '#2a7ad8', '#2f9e54', '#e0a300'];
const startsFor = (n) => (n === 2 ? [0, 16] : n === 3 ? [0, 8, 16] : [0, 8, 16, 24]);

function createMawashi({ now = () => Date.now(), delay = () => 900, turnMs = TURN_MS, store = null } = {}) {
  let endHook = null; // 対局が終わったら呼ぶ (古墳ポイント用)
  const keep = require('./roomstore').persister(store);
  const rooms = new Map();
  const toss = () => Array.from({ length: 5 }, () => crypto.randomInt(0, 2) === 1); // true = 歩(表)
  const pos = (r, s) => (r.starts[s] + r.prog[s]) % RING;

  const view = (r, uid) => ({
    id: r.id, title: r.title, status: r.status, size: r.size, host: r.hostId === uid, you: r.players.findIndex((p) => p && !p.cpu && p.id === uid),
    players: r.players.map((p, i) => p && { name: p.name, cpu: !!p.cpu, color: COLORS[i] }), starts: r.starts, prog: r.prog, turn: r.turn,
    last: r.last, log: r.log.slice(-6), winner: r.winner, deadline: r.status === 'play' ? r.deadline : null,
  });
  const broadcast = (r) => { if (r.status === 'done' && !r.rewarded && endHook) { r.rewarded = true; try { endHook(r); } catch { /* ポイントの失敗でゲームを止めない */ } } keep.persist(r); for (const c of r.conns) { try { c.res.write(`event: state\ndata: ${JSON.stringify(view(r, c.uid))}\n\n`); } catch { /* 切れた接続 */ } } };
  const say = (r, t) => { r.log.push(t); };

  function arm(r) {
    clearTimeout(r.timer);
    if (r.status !== 'play') return;
    const p = r.players[r.turn]; const wait = p.cpu ? delay() : turnMs;
    r.deadline = p.cpu ? null : now() + turnMs;
    r.timer = setTimeout(() => step(r), wait); r.timer.unref?.();
  }
  function step(r) { if (r.status === 'play') doToss(r); }

  function doToss(r) {
    const s = r.turn; const name = r.players[s].name; const t = toss(); const steps = t.filter(Boolean).length;
    r.seq++; let note = '';
    if (Math.random() < 0.04) { // 駒が盤から落ちた
      r.last = { seat: s, toss: t, steps: 0, note: '落ち駒(進めません)', seq: r.seq }; say(r, `${name}: 落ち駒! 進めません`);
      r.turn = (s + 1) % r.size; arm(r); return broadcast(r);
    }
    if (steps === 0) { // 全部「と」: もう一度
      r.last = { seat: s, toss: t, steps: 0, note: '全部「と」。もう一度ふります', seq: r.seq }; say(r, `${name}: 全部「と」。もう一度`);
      arm(r); return broadcast(r);
    }
    r.prog[s] += steps; note = `${steps}マス進む`;
    let idx = pos(r, s);
    if (r.prog[s] < RING && idx % 8 === 0 && idx !== r.starts[s]) { r.prog[s] += 8; note += '・隅に止まったので、次の隅へ飛ぶ'; idx = pos(r, s); }
    r.last = { seat: s, toss: t, steps, note, seq: r.seq }; say(r, `${name}: ${note}`);
    if (r.prog[s] >= RING) { r.prog[s] = RING; r.status = 'done'; r.winner = s; r.endedAt = now(); say(r, `${name} がひと回りして勝ち!`); clearTimeout(r.timer); return broadcast(r); }
    r.turn = (s + 1) % r.size; arm(r); broadcast(r);
  }
  const begin = (r) => {
    const humans = r.players.filter(Boolean).length;
    // 2人未満は、CPUで埋める
    for (let i = 0; i < r.size; i++) if (!r.players[i]) r.players[i] = { id: -1 - i, name: `CPU${i + 1}`, cpu: true };
    r.starts = startsFor(r.size); r.prog = Array(r.size).fill(0); r.turn = 0; r.status = 'play'; r.updatedAt = now(); say(r, humans > 1 ? 'はじめ!' : 'CPUと対戦です。はじめ!');
    arm(r); broadcast(r);
  };
  const sweep = () => { for (const [id, r] of rooms) { const idle = now() - (r.endedAt || r.updatedAt); if (!r.conns.size && (r.status === 'done' ? idle > 10 * 60_000 : idle > 3 * 3600_000)) { clearTimeout(r.timer); rooms.delete(id); keep.forget(id); } } };

  return {
    setOnEnd(f) { endHook = f; },
    RING, COLORS,
    // 再起動のまえの部屋を戻す。時間切れの数え直しもする
    async restore() {
      for (const r of await keep.load()) { if (rooms.has(r.id)) continue; rooms.set(r.id, r); if (r.status === 'play') arm(r); }
    },
    create(user, title, size = 4) {
      sweep(); if (rooms.size >= MAX_ROOMS) return null;
      const n = [2, 3, 4].includes(Number(size)) ? Number(size) : 4; const id = crypto.randomBytes(5).toString('hex');
      const r = { id, title, hostId: user.id, size: n, players: Array(n).fill(null), status: 'wait', starts: startsFor(n), prog: Array(n).fill(0), turn: 0, last: null, log: [], winner: null, seq: 0, conns: new Set(), updatedAt: now() };
      r.players[0] = { id: user.id, name: user.display_name || user.username }; rooms.set(id, r); return r;
    },
    get: (id) => rooms.get(id),
    list: () => [...rooms.values()].filter((r) => r.status !== 'done' || now() - r.endedAt < 10 * 60_000),
    mineActive: (uid) => [...rooms.values()].find((r) => r.status !== 'done' && r.players.some((p) => p && !p.cpu && p.id === uid)),
    view,
    connect(r, user, res) { const c = { uid: user.id, res }; r.conns.add(c); res.write(`event: state\ndata: ${JSON.stringify(view(r, user.id))}\n\n`); res.on('close', () => { r.conns.delete(c); r.updatedAt = now(); }); },
    join(r, user) {
      if (r.status !== 'wait') return '対戦はもう始まっています。';
      if (r.players.some((p) => p && p.id === user.id)) return 'すでに参加しています。';
      const i = r.players.findIndex((p) => !p); if (i < 0) return '満員です。';
      r.players[i] = { id: user.id, name: user.display_name || user.username }; r.updatedAt = now(); broadcast(r); return null;
    },
    act(r, uid, body) {
      const s = r.players.findIndex((p) => p && !p.cpu && p.id === uid); const t = body.type;
      if (t === 'cancel') {
        if (r.status !== 'wait' || r.hostId !== uid) return '取り消せません。';
        for (const c of r.conns) { try { c.res.write('event: gone\ndata: {}\n\n'); c.res.end(); } catch { /* 切れた接続 */ } }
        rooms.delete(r.id); keep.forget(r.id); return null;
      }
      if (t === 'start') { if (r.status !== 'wait' || r.hostId !== uid) return 'はじめられません。'; begin(r); return null; }
      if (s < 0 || r.status !== 'play') return '対戦中ではありません。';
      if (t === 'leave') { // 抜けたら、CPUが代わりに続ける
        const left = r.players[s].name; r.players[s] = { id: -1 - s, name: `CPU${s + 1}`, cpu: true }; say(r, `${left} が抜けました。CPUが代わります`);
        if (!r.players.some((p) => p && !p.cpu)) { r.status = 'done'; r.endedAt = now(); clearTimeout(r.timer); } else if (r.turn === s) arm(r);
        broadcast(r); return null;
      }
      if (t === 'toss') { if (s !== r.turn) return 'あなたの番ではありません。'; doToss(r); return null; }
      return '不明な操作です。';
    },
  };
}
module.exports = { createMawashi, startsFor };
