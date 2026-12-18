// スマホ・パソコンへのプッシュ通知 (Web Push)
const webpush = require('web-push');
const { say } = require('./skin');

// プッシュ用の鍵 (VAPID)。無ければ作ってデータベースに保存する (Render 側の設定は不要)
async function loadKeys(db) {
  const row = await db.get("SELECT value FROM settings WHERE key = 'vapid'");
  if (row) return JSON.parse(row.value);
  await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('vapid', ?)", [JSON.stringify(webpush.generateVAPIDKeys())]);
  return JSON.parse((await db.get("SELECT value FROM settings WHERE key = 'vapid'")).value);
}

// send を差し替えるとテストで実際には送らずに済む
function createPusher(db, keys, { send } = {}) {
  // 連絡先 (プッシュのサービスが問題時に使う)。Render は RENDER_EXTERNAL_URL を自動で設定する
  const subject = process.env.PUSH_CONTACT || process.env.RENDER_EXTERNAL_URL || 'mailto:kofun@example.invalid';
  const sendOne = send || ((sub, payload) => webpush.sendNotification(sub, payload, {
    vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
    TTL: 24 * 3600,
  }));
  const inflight = new Set();

  async function deliver(userIds, rawMessage) {
    const { from, who, rest, ...message } = rawMessage; // from = 送った人 (端末には送らない) / who+rest = 題名の名前と定型文
    let ids = [...new Set(userIds.filter(Boolean))];
    if (from && ids.length) {
      // ブロック・ミュートしている人からの通知は送らない
      const hidden = new Set((await db.all(`SELECT blocker_id AS id FROM blocks WHERE blocked_id = :f
        UNION SELECT blocked_id FROM blocks WHERE blocker_id = :f
        UNION SELECT muter_id FROM mutes WHERE muted_id = :f`, { f: from })).map((r) => r.id));
      ids = ids.filter((id) => !hidden.has(id));
    }
    if (!ids.length) return;
    const subs = await db.all('SELECT * FROM push_subscriptions WHERE user_id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)]);
    // 受け取る人のスキンに合わせて題名の定型文を言い換える (名前や本文は人が書いたものなので触らない)
    const skins = new Map((await db.all('SELECT id, helsinki, like_word FROM users WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)])).map((u) => [u.id, Number(u.helsinki) === 2 ? 'hel' : Number(u.like_word) === 1 ? 'plain' : '']));
    const titleFor = (uid) => (rest === undefined ? message.title : `${who} ${say(rest, skins.get(uid) === 'hel', skins.get(uid) === 'plain')}`);
    await Promise.all(subs.map(async (s) => {
      const payload = JSON.stringify({ ...message, title: titleFor(s.user_id) });
      try {
        await sendOne({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      } catch (e) {
        // 404 / 410 = 通知を切った・アプリを消した端末。登録を消す
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.run('DELETE FROM push_subscriptions WHERE endpoint = ?', [s.endpoint]);
        } else {
          console.error('push failed:', e.statusCode || '', e.body || e.message);
        }
      }
    }));
  }

  return {
    publicKey: keys.publicKey,
    // 返事を待たずに裏で送る (画面の反応を遅くしない)
    toUsers(userIds, message) {
      const p = deliver(userIds, message).catch((e) => console.error('push error:', e));
      inflight.add(p);
      p.finally(() => inflight.delete(p));
    },
    // テスト用: 送信中のものが終わるまで待つ
    flush: () => Promise.all([...inflight]),
  };
}

// 通知の文面
const snippet = (text, n = 60) => {
  const chars = [...String(text || '').replace(/\s+/g, ' ').trim()];
  return chars.length > n ? `${chars.slice(0, n).join('')}…` : chars.join('');
};

function messageFor(type, actor, { postId, body, url: customUrl } = {}) {
  const who = actor.display_name;
  const t = {
    like: `${who} さんがいいねしました`,
    repost: `${who} さんがはにわを並べました`,
    quote: `${who} さんがあなたのはにわを引用しました`,
    reply: `${who} さんが返信しました`,
    mention: `${who} さんがあなたをメンションしました`,
    follow: `${who} さんにフォローされました`,
    dm: `${who} さんからメッセージ`,
    space: `${who} さんがスペースを始めました`,
    post: `${who} さんがはにわを立てました`,
    draw: `${who} さんが絵チャを始めました`,
    shogi: `${who} さんが将棋の対局相手を探しています`,
    report: `${who} さんが通報しました`,
    match: `${who} さんとマッチしました`,
    follow_request: `${who} さんからフォローリクエスト`,
    follow_accepted: `${who} さんがフォローリクエストを承認しました`,
  }[type];
  const url = customUrl || (type === 'follow_request' ? '/follow-requests' : type === 'follow' || type === 'follow_accepted' ? `/u/${actor.username}` : type === 'dm' || type === 'match' ? `/messages/${actor.username}` : postId ? `/posts/${postId}` : '/notifications');
  const rest = t.slice(who.length + 1);
  return { title: t, who, rest, body: snippet(body), url, tag: `${type}-${postId || actor.username}`, from: actor.id };
}

module.exports = { loadKeys, createPusher, messageFor };
