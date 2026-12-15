const crypto = require('node:crypto');

const SESSION_DAYS = 30;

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

function createSession(db, userId) {
  const token = randomToken();
  const expires = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
  return { token, maxAgeMs: SESSION_DAYS * 86400 * 1000 };
}

function userFromSession(db, token) {
  if (!token) return null;
  return db.prepare(`
    SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > unixepoch() AND u.is_active = 1
  `).get(token) || null;
}

module.exports = { hashPassword, verifyPassword, DUMMY_HASH, randomToken, inviteCode, createSession, userFromSession };
