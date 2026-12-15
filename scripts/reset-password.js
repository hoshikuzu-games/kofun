// パスワードを忘れたときの再設定 (管理者自身にも使える):
//   npm run reset-password -- <username> <新しいパスワード>
// Turso の場合は DATABASE_URL と DATABASE_AUTH_TOKEN を設定してから実行
const { openDb } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { normalizeUsername } = require('../src/app');

async function main() {
  const [rawName, password] = process.argv.slice(2);
  const username = normalizeUsername(rawName);
  if (!rawName || !password) throw new Error('使い方: npm run reset-password -- <username> <新しいパスワード>');
  if (password.length < 8) throw new Error('パスワードは 8 文字以上にしてください');
  const db = await openDb();
  const r = await db.run('UPDATE users SET password_hash = ? WHERE username = ?', [hashPassword(password), username]);
  if (!r.changes) throw new Error(`@${username} が見つかりません`);
  await db.run('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = ?)', [username]);
  console.log(`@${username} のパスワードを変更しました`);
  db.close();
}

main().catch((e) => {
  console.error('変更できませんでした:', e.message);
  process.exit(1);
});
