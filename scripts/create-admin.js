// 管理者アカウントを作る:
//   npm run create-admin -- <username> <password> [表示名]
// Turso に作る場合は DATABASE_URL と DATABASE_AUTH_TOKEN を設定してから実行
const { openDb } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { USERNAME_RE } = require('../src/app');

async function main() {
  const [username, password, displayName] = process.argv.slice(2);
  if (!username || !password) throw new Error('使い方: npm run create-admin -- <username> <password> [表示名]');
  if (!USERNAME_RE.test(username)) throw new Error('ユーザー名は英数字と _ で 3〜20 文字にしてください');
  if (password.length < 8) throw new Error('パスワードは 8 文字以上にしてください');

  const db = await openDb();
  await db.run('INSERT INTO users (username, display_name, password_hash, is_admin, verified) VALUES (?, ?, ?, 1, 1)',
    [username, displayName || username, hashPassword(password)]);
  console.log(`管理者 @${username} を作成しました`);
  db.close();
}

main().catch((e) => {
  console.error('作成できませんでした:', e.message);
  process.exit(1);
});
