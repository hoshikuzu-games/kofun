const { openDb } = require('./db');
const { createApp } = require('./app');
const { SITE_NAME } = require('./views');

const db = openDb();
const port = Number(process.env.PORT) || 3000;

const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (userCount === 0) {
  console.warn('まだユーザーがいません。最初に管理者を作ってください:');
  console.warn('  npm run create-admin -- <username> <password> [表示名]');
}

createApp(db).listen(port, () => {
  console.log(`${SITE_NAME} を http://localhost:${port} で起動しました`);
});
