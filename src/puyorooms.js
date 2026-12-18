// ぷよ落としのオンライン対戦。それぞれの端末で遊び、盤面だけをサーバーが相手へ中継する。
const crypto = require('node:crypto');
const MAX_ROOMS = 60;

function createPuyoRooms({ now = () => Date.now(), graceMs = 45000 } = {}) {
  let endHook = null; // 対局が終わったら呼ぶ (古墳ポイント用)
  const rooms = new Map();
  const view = (r, uid) => ({
    id: r.id, title: r.title, status: r.status, you: r.players.findIndex((p) => p && p.id === uid),
    players: r.players.map((p) => p && { name: p.name }), seed: r.seed, startAt: r.startAt, serverNow: now(), result: r.result,
  });
  const broadcast = (r) => { if (r.status === 'done' && !r.rewarded && endHook) { r.rewarded = true; try { endHook(r); } catch { /* ポイントの失敗でゲームを止めない */ } } for (const c of r.conns) { try { c.res.write(`event: state\ndata: ${JSON.stringify(view(r, c.uid))}\n\n`); } catch { /* 切れた接続 */ } } };
  const finish = (r, winner, reason) => { if (r.status === 'done') return; r.status = 'done'; r.result = { winner, reason }; r.endedAt = now(); broadcast(r); };
  const sweep = () => {
    for (const [id, r] of rooms) {
      const idle = now() - (r.endedAt || r.updatedAt);
      if (!r.conns.size && (r.status === 'done' ? idle > 5 * 60_000 : idle > 3600_000)) rooms.delete(id);
    }
  };
  const api = {
    setOnEnd(f) { endHook = f; },
    create(user, title) {
      sweep(); if (rooms.size >= MAX_ROOMS) return null;
      const id = crypto.randomBytes(5).toString('hex');
      const r = { id, title, hostId: user.id, players: [{ id: user.id, name: user.display_name || user.username }, null], status: 'wait', seed: null, startAt: 0, conns: new Set(), result: null, updatedAt: now(), timers: {} };
      rooms.set(id, r); return r;
    },
    get: (id) => rooms.get(id),
    list: () => [...rooms.values()].filter((r) => r.status !== 'done'),
    mineActive: (uid) => [...rooms.values()].find((r) => r.status !== 'done' && r.players.some((p) => p && p.id === uid)),
    view,
    connect(r, user, res) {
      const c = { uid: user.id, res }; r.conns.add(c);
      clearTimeout(r.timers[user.id]);
      res.write(`event: state\ndata: ${JSON.stringify(view(r, user.id))}\n\n`);
      res.on('close', () => {
        r.conns.delete(c); r.updatedAt = now();
        const seat = r.players.findIndex((p) => p && p.id === user.id);
        if (seat >= 0 && r.status === 'play' && ![...r.conns].some((x) => x.uid === user.id)) {
          r.timers[user.id] = setTimeout(() => finish(r, 1 - seat, 'leave'), graceMs); r.timers[user.id].unref?.();
        }
      });
    },
    join(r, user) {
      if (r.status !== 'wait') return '対戦はもう始まっています。';
      if (r.players.some((p) => p && p.id === user.id)) return 'すでに参加しています。';
      r.players[1] = { id: user.id, name: user.display_name || user.username };
      r.seed = crypto.randomInt(1, 2 ** 31); r.startAt = now() + 4000; r.status = 'play'; r.updatedAt = now();
      broadcast(r); return null;
    },
    // 盤面・おじゃま・ゲームオーバーを相手へ届ける
    relay(r, uid, msg) {
      const seat = r.players.findIndex((p) => p && p.id === uid);
      if (seat < 0 || r.status !== 'play') return '対戦中ではありません。';
      const text = JSON.stringify(msg || {});
      if (text.length > 1500) return '大きすぎます。';
      if (msg.t === 'over') { finish(r, 1 - seat, 'over'); return null; }
      if (msg.t !== 'snap' && msg.t !== 'g') return '不明な操作です。';
      if (msg.t === 'g' && !(Number.isInteger(msg.n) && msg.n > 0 && msg.n <= 120)) return null;
      r.updatedAt = now();
      for (const c of r.conns) if (c.uid !== uid) { try { c.res.write(`event: msg\ndata: ${text}\n\n`); } catch { /* 切れた接続 */ } }
      return null;
    },
    act(r, uid, body) {
      const seat = r.players.findIndex((p) => p && p.id === uid);
      if (body.type === 'cancel') {
        if (r.status !== 'wait' || r.hostId !== uid) return '取り消せません。';
        for (const c of r.conns) { try { c.res.write('event: gone\ndata: {}\n\n'); c.res.end(); } catch { /* 切れた接続 */ } }
        rooms.delete(r.id); return null;
      }
      if (body.type === 'resign') { if (seat < 0 || r.status !== 'play') return '降参できません。'; finish(r, 1 - seat, 'resign'); return null; }
      return '不明な操作です。';
    },
  };
  return api;
}
module.exports = { createPuyoRooms };
