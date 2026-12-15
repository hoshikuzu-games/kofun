// 絵チャ (みんなで同じキャンバスに描きながらチャットする部屋) の状態。
// ライブ中だけの情報なので DB ではなくメモリに持つ。線は少しずつ全員に配る (Server-Sent Events)。
const W = 800;
const H = 600;
const MAX_MEMBERS = 20;
const MAX_STROKES = 3000;
const MAX_POINTS = 250_000; // キャンバス全体の点の数の上限 (メモリを守る)
const MAX_PTS_PER_MSG = 150;
const MAX_CHAT = 100;
const GRACE_MS = 20_000; // 通信が切れてもこの間に戻れば参加したまま

const COLOR_RE = /^#[0-9a-f]{6}$/i;

function createDrawing({ graceMs = GRACE_MS } = {}) {
  const rooms = new Map();
  let seq = 0;

  const send = (res, event, data) => { try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* 切れた接続 */ } };
  const pick = (u) => ({ id: u.id, username: u.username, name: u.display_name, avatar: u.avatar_media_id, verified: !!u.verified });
  const members = (r) => [...r.members.values()].map((m) => m.user);
  const toAll = (r, event, data, exceptId = null) => {
    for (const m of r.members.values()) if (m.user.id !== exceptId) for (const c of m.clients) send(c, event, data);
  };
  const roster = (r) => toAll(r, 'members', { hostId: r.hostId, members: members(r) });

  function end(r) {
    if (r.ended) return;
    r.ended = true;
    for (const m of r.members.values()) {
      clearTimeout(m.timer);
      for (const c of m.clients) { send(c, 'ended', {}); try { c.end(); } catch { /* 切れた接続 */ } }
    }
    rooms.delete(r.id);
  }

  function removeMember(r, id) {
    const m = r.members.get(id);
    if (!m) return;
    clearTimeout(m.timer);
    for (const c of m.clients) { try { c.end(); } catch { /* 切れた接続 */ } }
    r.members.delete(id);
    if (!r.members.size) return end(r);
    if (id === r.hostId) r.hostId = r.members.keys().next().value; // ホストが抜けたら、いちばん長くいる人へ
    roster(r);
  }

  return {
    get: (id) => rooms.get(id),
    live: () => [...rooms.values()].map((r) => ({ id: r.id, title: r.title, hostName: r.members.get(r.hostId)?.user.name, count: r.members.size })).reverse(),
    byHost: (userId) => [...rooms.values()].find((r) => r.hostId === userId),

    create(user, title) {
      const r = { id: String(++seq) + Math.random().toString(36).slice(2, 8), title, hostId: user.id, members: new Map(), strokes: [], index: new Map(), points: 0, chat: [], ended: false };
      r.members.set(user.id, { user: pick(user), clients: new Set(), timer: null });
      rooms.set(r.id, r);
      return r;
    },

    // イベントの接続を登録する。いまの絵とチャットを最初に全部送る。返り値はエラー文字列 (または null)
    connect(r, user, res) {
      let m = r.members.get(user.id);
      if (!m) {
        if (r.members.size >= MAX_MEMBERS) return 'full';
        m = { user: pick(user), clients: new Set(), timer: null };
        r.members.set(user.id, m);
      }
      clearTimeout(m.timer);
      for (const old of m.clients) { send(old, 'replaced', {}); try { old.end(); } catch { /* 切れた接続 */ } }
      m.clients = new Set([res]);
      res.on('close', () => {
        if (!m.clients.has(res)) return;
        m.clients.delete(res);
        if (m.clients.size || r.ended || r.members.get(user.id) !== m) return;
        m.timer = setTimeout(() => removeMember(r, user.id), graceMs);
      });
      send(res, 'init', { you: user.id, id: r.id, title: r.title, hostId: r.hostId, members: members(r), chat: r.chat,
        strokes: r.strokes.map((s) => ({ uid: s.uid, sid: s.sid, color: s.color, size: s.size, pts: s.pts })) });
      roster(r);
      return null;
    },

    // 線の続き (点のまとまり) を受け取って、ほかの人に配る
    stroke(r, me, body) {
      if (!r.members.has(me)) return 'forbidden';
      const { sid, color, size, pts } = body || {};
      if (typeof sid !== 'string' || !/^[a-z0-9]{1,24}$/i.test(sid)) return 'bad_request';
      if (!COLOR_RE.test(color || '') || !(size >= 1 && size <= 40)) return 'bad_request';
      if (!Array.isArray(pts) || !pts.length || pts.length > MAX_PTS_PER_MSG * 2 || pts.length % 2) return 'bad_request';
      const clean = [];
      for (let i = 0; i < pts.length; i += 2) {
        const x = Number(pts[i]); const y = Number(pts[i + 1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return 'bad_request';
        clean.push(Math.round(Math.min(Math.max(x, 0), W) * 10) / 10, Math.round(Math.min(Math.max(y, 0), H) * 10) / 10);
      }
      const key = `${me}:${sid}`;
      let s = r.index.get(key);
      if (!s) {
        if (r.strokes.length >= MAX_STROKES || r.points >= MAX_POINTS) return 'full';
        s = { uid: me, sid, color, size: Math.round(size), pts: [] };
        r.strokes.push(s); r.index.set(key, s);
      }
      if (r.points + clean.length / 2 > MAX_POINTS) return 'full';
      s.pts.push(...clean); r.points += clean.length / 2;
      toAll(r, 'stroke', { uid: me, sid, color: s.color, size: s.size, pts: clean }, me);
      return null;
    },

    // 操作。返り値は エラー文字列 (または null)
    act(r, me, { type, text, target } = {}) {
      const m = r.members.get(me);
      if (!m) return 'forbidden';
      const host = me === r.hostId;
      switch (type) {
        case 'chat': {
          const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
          if (!t) return 'bad_request';
          const msg = { uid: me, name: m.user.name, text: t, at: Date.now() };
          r.chat.push(msg); if (r.chat.length > MAX_CHAT) r.chat.shift();
          toAll(r, 'chat', msg);
          return null;
        }
        case 'undo': { // 自分の最後の1本を消す
          for (let i = r.strokes.length - 1; i >= 0; i--) {
            const s = r.strokes[i];
            if (s.uid !== me) continue;
            r.strokes.splice(i, 1); r.index.delete(`${s.uid}:${s.sid}`); r.points -= s.pts.length / 2;
            toAll(r, 'undo', { uid: s.uid, sid: s.sid });
            return null;
          }
          return null;
        }
        case 'clear':
          if (!host) return 'forbidden';
          r.strokes = []; r.index = new Map(); r.points = 0;
          toAll(r, 'clear', {});
          return null;
        case 'kick': {
          const t = r.members.get(Number(target));
          if (!host || !t || t.user.id === r.hostId) return 'forbidden';
          for (const c of t.clients) send(c, 'kicked', {});
          removeMember(r, t.user.id);
          return null;
        }
        case 'end': if (!host) return 'forbidden'; end(r); return null;
        case 'leave': removeMember(r, me); return null;
        default: return 'bad_request';
      }
    },
    end,
    W, H, MAX_MEMBERS,
  };
}

module.exports = { createDrawing, W, H, MAX_MEMBERS };
