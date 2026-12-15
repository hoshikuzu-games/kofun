// 起動時に1回だけ行うデータの整理

// 以前は、登録した人と招待した人が自動でフォローし合っていた。その分だけを消す。
// 見分け方: フォローが「新しく登録した人の登録と同じ時刻」に作られていて、
// 相手が招待コードを発行した人であるもの。登録のあとに自分で押したフォローは時刻が違うので残る。
async function cleanupAutoFollows(db) {
  if (await db.get("SELECT 1 FROM settings WHERE key = 'autofollow_cleaned'")) return 0;
  const [, removed] = await db.batch([
    [`DELETE FROM follows WHERE rowid IN (
        SELECT f.rowid FROM follows f
        JOIN users a ON a.id = f.follower_id
        JOIN users b ON b.id = f.followee_id
        WHERE ABS(f.created_at - MAX(a.created_at, b.created_at)) <= 1
          AND (CASE WHEN a.created_at >= b.created_at THEN b.id ELSE a.id END) IN (SELECT created_by FROM invites)
      )`],
    ['SELECT changes() AS n'],
  ]).then((r) => [r[0], r[1][0].n]);
  await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('autofollow_cleaned', ?)", [String(removed)]);
  return removed;
}

// 全員のフォロー関係を1回だけ全部消す (ユーザーの依頼 2026-12-15)。
// 設定に印を残すので、2回目以降の起動では何もしない (そのあとのフォローは消えない)
async function resetAllFollows(db) {
  const key = 'follows_reset_20261215';
  if (await db.get('SELECT 1 FROM settings WHERE key = ?', [key])) return 0;
  const [{ n }] = await db.all('SELECT COUNT(*) AS n FROM follows');
  await db.batch([
    ['DELETE FROM follows'],
    ['INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [key, String(n)]],
  ]);
  return n;
}

module.exports = { cleanupAutoFollows, resetAllFollows };
