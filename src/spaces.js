// スペース (音声ルーム) の状態。ライブ中だけの情報なので、DB ではなくメモリに持つ。
// 音声そのものはサーバーを通らず、ブラウザ同士 (WebRTC) でやり取りする。ここは参加者の管理と接続の取り次ぎだけ。
const MAX_MEMBERS = 30;
const MAX_SPEAKERS = 10;
const LISTENER_GRACE_MS = 20_000; // 通信が切れてもこの間に戻れば参加したまま
const HOST_GRACE_MS = 120_000;

function createSpaces({ graceMs = LISTENER_GRACE_MS, hostGraceMs = HOST_GRACE_MS } = {}) {
  const spaces = new Map();
  let seq = 0;

  const send = (res, event, data) => { try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* 切れた接続 */ } };
  const isSpeaker = (m) => m.role === 'host' || m.role === 'speaker';

  const publicState = (s) => ({
    id: s.id, title: s.title, hostId: s.hostId, startedAt: s.startedAt, maxSpeakers: MAX_SPEAKERS,
    members: [...s.members.values()].map((m) => ({
      id: m.id, username: m.username, name: m.display_name, avatar: m.avatar_media_id, verified: Number(m.verified) || 0,
      role: m.role, hand: m.hand, reqAt: m.reqAt || 0, invited: !!m.invited, muted: m.muted,
    })),
  });

  function broadcast(s) {
    const state = publicState(s);
    for (const m of s.members.values()) for (const c of m.clients) send(c, 'state', { you: m.id, ...state });
  }

  function end(s) {
    if (s.ended) return;
    s.ended = true;
    for (const m of s.members.values()) {
      clearTimeout(m.timer);
      for (const c of m.clients) { send(c, 'ended', {}); try { c.end(); } catch { /* 切れた接続 */ } }
    }
    spaces.delete(s.id);
  }

  function removeMember(s, id) {
    const m = s.members.get(id);
    if (!m) return;
    clearTimeout(m.timer);
    for (const c of m.clients) { try { c.end(); } catch { /* 切れた接続 */ } }
    s.members.delete(id);
    if (id === s.hostId) return end(s);
    broadcast(s);
  }

  return {
    get: (id) => spaces.get(id),
    live: () => [...spaces.values()].map((s) => ({ id: s.id, title: s.title, hostId: s.hostId, hostName: s.members.get(s.hostId)?.display_name, count: s.members.size }))
      .reverse(),
    byHost: (userId) => [...spaces.values()].find((s) => s.hostId === userId),

    create(user, title) {
      const s = { id: String(++seq) + Math.random().toString(36).slice(2, 8), title, hostId: user.id, startedAt: Date.now(), members: new Map(), ended: false };
      s.members.set(user.id, { ...pick(user), role: 'host', hand: false, muted: false, clients: new Set(), timer: null });
      spaces.set(s.id, s);
      return s;
    },

    // イベントの接続を登録する。返り値はエラー文字列 (または null)
    connect(s, user, res) {
      let m = s.members.get(user.id);
      if (!m) {
        if (s.members.size >= MAX_MEMBERS) return 'full';
        m = { ...pick(user), role: 'listener', hand: false, muted: true, clients: new Set(), timer: null };
        s.members.set(user.id, m);
      }
      clearTimeout(m.timer);
      for (const old of m.clients) { send(old, 'replaced', {}); try { old.end(); } catch { /* 切れた接続 */ } } // 別のタブで開いたら前のを閉じる
      m.clients = new Set([res]);
      res.on('close', () => {
        if (!m.clients.has(res)) return;
        m.clients.delete(res);
        if (m.clients.size || s.ended || s.members.get(user.id) !== m) return;
        m.timer = setTimeout(() => removeMember(s, user.id), user.id === s.hostId ? hostGraceMs : graceMs);
      });
      broadcast(s);
      return null;
    },

    signal(s, fromId, toId, data) {
      const to = s.members.get(toId);
      if (!to || !s.members.has(fromId)) return false;
      for (const c of to.clients) send(c, 'signal', { from: fromId, data });
      return true;
    },

    // 操作。返り値は エラー文字列 (または null)
    act(s, me, { type, target, muted }) {
      const m = s.members.get(me);
      if (!m) return 'forbidden';
      const host = me === s.hostId;
      const t = s.members.get(Number(target));
      switch (type) {
        case 'raise': if (m.role === 'listener' && !m.hand) { m.hand = true; m.reqAt = Date.now(); } break; // スピーカーのリクエスト
        case 'lower': m.hand = false; break;
        case 'deny': // ホストがリクエストを断る
          if (!host || !t) return 'forbidden';
          if (t.hand) { t.hand = false; for (const c of t.clients) send(c, 'denied', {}); }
          break;
        case 'invite': // ホストが、リスナーをスピーカーに招待する (本人が受けると話せる)
          if (!host || !t) return 'forbidden';
          if (t.role === 'listener') t.invited = true;
          break;
        case 'accept_invite':
          if (m.role !== 'listener' || !m.invited) break;
          if ([...s.members.values()].filter(isSpeaker).length >= MAX_SPEAKERS) return 'speakers_full';
          m.role = 'speaker'; m.invited = false; m.hand = false; m.muted = true;
          break;
        case 'decline_invite': m.invited = false; break;
        case 'mute': if (isSpeaker(m)) m.muted = !!muted; break;
        case 'selfdemote': if (m.role === 'speaker') { m.role = 'listener'; m.muted = true; } break;
        case 'promote':
          if (!host || !t) return 'forbidden';
          if (t.role === 'listener') {
            if ([...s.members.values()].filter(isSpeaker).length >= MAX_SPEAKERS) return 'speakers_full';
            t.role = 'speaker'; t.hand = false; t.invited = false; t.muted = true; // 話し始めは、ミュートから
          }
          break;
        case 'demote':
          if (!host || !t) return 'forbidden';
          if (t.role === 'speaker') { t.role = 'listener'; t.muted = true; }
          break;
        case 'kick':
          if (!host || !t || t.id === s.hostId) return 'forbidden';
          for (const c of t.clients) send(c, 'kicked', {});
          removeMember(s, t.id);
          return null;
        case 'end': if (!host) return 'forbidden'; end(s); return null;
        case 'leave': removeMember(s, me); return null;
        default: return 'bad_request';
      }
      broadcast(s);
      return null;
    },
    end,
    MAX_MEMBERS, MAX_SPEAKERS,
  };
}

const pick = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, avatar_media_id: u.avatar_media_id, verified: u.verified });

module.exports = { createSpaces, MAX_MEMBERS, MAX_SPEAKERS };
