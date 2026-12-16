// 予約投稿: 時刻になったら、本人の投稿として公開する (文字と画像だけ)
const { extractTags } = require('./tags');
const feed = require('./feed');
const { messageFor } = require('./push');

const MAX_PENDING = 20;
const MAX_DAYS = 365;
const JST = 9 * 3600;

// 画面の「2026-01-01T09:30」(日本時間) を、秒の時刻にする。読めなければ null
function parseJst(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(text || ''));
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) - JST : null;
}

const fmtJst = (sec) => {
  const d = new Date((sec + JST) * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
};

async function publishOne(db, push, s) {
  const nowMs = Date.now();
  const a = { me: s.user_id, ms: nowMs, sec: Math.floor(nowMs / 1000), body: s.body, names: JSON.stringify(feed.mentionedNames(s.body)) };
  const NEW = '(SELECT MAX(id) FROM posts WHERE user_id = :me)';
  const imgs = await db.all('SELECT position, mime, data FROM scheduled_media WHERE sched_id = ? ORDER BY position', [s.id]);
  const stmts = [['INSERT INTO posts (user_id, body, created_at, created_ms) VALUES (:me, :body, :sec, :ms)', a]];
  imgs.forEach((img, i) => {
    stmts.push(['INSERT INTO media (user_id, mime, data) VALUES (:me, :mime, :data)', { me: a.me, mime: img.mime, data: img.data }]);
    stmts.push([`INSERT INTO post_media (post_id, media_id, position) VALUES (${NEW}, last_insert_rowid(), :i)`, { me: a.me, i }]);
  });
  for (const tag of extractTags(s.body)) stmts.push([`INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (${NEW}, :tag)`, { me: a.me, tag }]);
  stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
    SELECT id, :me, 'mention', ${NEW} FROM users
    WHERE is_active = 1 AND id != :me AND lower(username) IN (SELECT value FROM json_each(:names))`, a]);
  stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
    SELECT al.user_id, :me, 'post', ${NEW} FROM post_alerts al
    JOIN follows f ON f.follower_id = al.user_id AND f.followee_id = :me
    JOIN users u ON u.id = al.user_id AND u.is_active = 1
    WHERE al.target_id = :me
      AND al.user_id NOT IN (SELECT user_id FROM notifications WHERE actor_id = :me AND post_id = ${NEW})`, a]);
  stmts.push([`SELECT ${NEW} AS id`, a]);
  stmts.push([`SELECT user_id, type FROM notifications WHERE actor_id = :me AND post_id = ${NEW}`, a]);
  stmts.push(['DELETE FROM scheduled_media WHERE sched_id = :sid', { sid: s.id }]);
  stmts.push(['DELETE FROM scheduled_posts WHERE id = :sid', { sid: s.id }]);
  const results = await db.batch(stmts);
  const postId = results[results.length - 4][0].id;
  const author = await db.get('SELECT * FROM users WHERE id = ?', [s.user_id]);
  for (const n of results[results.length - 3]) {
    push?.toUsers([n.user_id], messageFor(n.type, author, { postId, body: author.is_private ? '' : s.body }));
  }
  return postId;
}

let running = false;
// 時刻になった予約を公開する。公開した件数を返す (本人が停止・削除中のものは、そのまま残す)
async function publishDue(db, push) {
  if (running) return 0;
  running = true;
  try {
    const due = await db.all(`SELECT s.* FROM scheduled_posts s JOIN users u ON u.id = s.user_id AND u.is_active = 1
      WHERE s.publish_at <= unixepoch() ORDER BY s.publish_at, s.id LIMIT 50`);
    let n = 0;
    for (const s of due) {
      try { await publishOne(db, push, s); n++; } catch (e) { console.error('予約投稿の公開に失敗', s.id, e); }
    }
    return n;
  } finally { running = false; }
}

module.exports = { MAX_PENDING, MAX_DAYS, parseJst, fmtJst, publishDue };
