const crypto = require('node:crypto');

const { blockedWith, actorVisible } = require('./visibility');

// ログインの有効期間。ブラウザが Cookie を保持できる上限 (400日)。使うたびに延長する
const SESSION_DAYS = 400;
const SESSION_SECONDS = SESSION_DAYS * 86400;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

// 存在しないユーザーでもハッシュ計算をして、応答時間でユーザーの有無が分からないようにする
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

// 読みやすい招待コード (紛らわしい文字 0/O, 1/I は除外) 例: ABCD-EFGH-JKLM
function inviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 文字なので偏りなし
  const bytes = crypto.randomBytes(12);
  let s = '';
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

async function createSession(db, userId, info = {}) {
  const token = randomToken();
  const expires = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const now = Math.floor(Date.now() / 1000);
  await db.run('INSERT INTO sessions (token, user_id, expires_at, ip, ua, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)', [token, userId, expires, info.ip || null, info.ua || null, now, now]);
  return { token, maxAgeMs: SESSION_DAYS * 86400 * 1000 };
}

async function userFromSession(db, token) {
  if (!token) return null;
  return db.get(`
    SELECT u.*, s.expires_at AS session_expires_at,
      -- 未読の通知・メッセージ数も同じ問い合わせで取る (通信を1回で済ませるため)
      (SELECT COUNT(*) FROM notifications n JOIN users a ON a.id = n.actor_id
        WHERE n.user_id = u.id AND n.is_read = 0 AND a.is_active = 1 AND ${actorVisible('a.id', 'u.id')}) AS unread_notifications,
      (SELECT COUNT(*) FROM messages m JOIN users x ON x.id = m.sender_id
        WHERE m.recipient_id = u.id AND m.is_read = 0 AND x.is_active = 1 AND NOT ${blockedWith('x.id', 'u.id')}) AS unread_messages,
      (SELECT COUNT(*) FROM follow_requests r JOIN users q ON q.id = r.requester_id AND q.is_active = 1
        WHERE r.target_id = u.id) AS pending_requests,
      -- 同じ人の他のアカウント (切り替え用)
      (SELECT json_group_array(json_object('id', x.id, 'username', x.username, 'display_name', x.display_name, 'avatar_media_id', x.avatar_media_id))
        FROM users x WHERE COALESCE(x.group_id, x.id) = COALESCE(u.group_id, u.id) AND x.is_active = 1) AS accounts_json,
      (SELECT COUNT(*) FROM users x WHERE COALESCE(x.group_id, x.id) = COALESCE(u.group_id, u.id)) AS accounts_total
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > unixepoch() AND u.is_active = 1
  `, [token]);
}

// 最後の延長から1日以上たっていれば、有効期限を今から 400 日後に延ばす
async function extendSession(db, token, user) {
  const now = Math.floor(Date.now() / 1000);
  if (user.session_expires_at - now > SESSION_SECONDS - 86400) return null;
  await db.run('UPDATE sessions SET expires_at = ? WHERE token = ?', [now + SESSION_SECONDS, token]);
  return { maxAgeMs: SESSION_SECONDS * 1000, seconds: SESSION_SECONDS };
}

module.exports = { extendSession, hashPassword, verifyPassword, DUMMY_HASH, randomToken, inviteCode, createSession, userFromSession };
