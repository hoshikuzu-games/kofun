// 最初の管理者アカウントを作る:
//   npm run create-admin -- <username> <password> [表示名]
const { openDb } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { USERNAME_RE } = require('../src/app');

const [username, password, displayName] = process.argv.slice(2);
if (!username || !password) {
  console.error('使い方: npm run create-admin -- <username> <password> [表示名]');
  process.exit(1);
}
if (!USERNAME_RE.test(username)) {
  console.error('ユーザー名は英数字と _ で 3〜20 文字にしてください');
  process.exit(1);
}
if (password.length < 8) {
  console.error('パスワードは 8 文字以上にしてください');
  process.exit(1);
}

const db = openDb();
try {
  db.prepare('INSERT INTO users (username, display_name, password_hash, is_admin) VALUES (?, ?, ?, 1)')
    .run(username, displayName || username, hashPassword(password));
  console.log(`管理者 @${username} を作成しました`);
} catch (e) {
  console.error('作成できませんでした:', e.message);
  process.exit(1);
}
