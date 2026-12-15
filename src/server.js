const { openDb } = require('./db');
const { createApp, USERNAME_RE } = require('./app');
const { hashPassword } = require('./auth');
const { SITE_NAME } = require('./views');
const { loadKeys, createPusher } = require('./push');
const { backfillTags } = require('./tags');
const { createNewYearNotifier } = require('./newyearnotify');
const { cleanupAutoFollows, resetAllFollows } = require('./migrations');

async function main() {
  const db = await openDb();
  const port = Number(process.env.PORT) || 3000;

  // ユーザーが1人もいなければ、環境変数 ADMIN_USERNAME / ADMIN_PASSWORD から最初の管理者を作る
  // (Render の無料プランのようにコマンドを打てない環境向け)
  const { n } = await db.get('SELECT COUNT(*) AS n FROM users');
  if (n === 0) {
    const { ADMIN_USERNAME: username, ADMIN_PASSWORD: password } = process.env;
    if (username && password && USERNAME_RE.test(username) && password.length >= 8) {
      await db.run('INSERT INTO users (username, display_name, password_hash, is_admin, verified) VALUES (?, ?, ?, 1, 1)',
        [username, username, hashPassword(password)]);
      console.log(`管理者 @${username} を作成しました`);
    } else {
      console.warn('まだユーザーがいません。最初の管理者を作ってください:');
      console.warn('  npm run create-admin -- <username> <password> [表示名]');
      console.warn('  または環境変数 ADMIN_USERNAME と ADMIN_PASSWORD (8文字以上) を設定して再起動');
    }
  }

  await backfillTags(db);
  const removed = await cleanupAutoFollows(db);
  if (removed) console.log(`自動フォロー ${removed} 件を削除しました`);
  const reset = await resetAllFollows(db);
  if (reset) console.log(`全員のフォロー ${reset} 件を削除しました`);
  const pusher = createPusher(db, await loadKeys(db));
  createNewYearNotifier({ db, pusher }).start();
  createApp(db, { pusher }).listen(port, () => {
    console.log(`${SITE_NAME} を http://localhost:${port} で起動しました`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
