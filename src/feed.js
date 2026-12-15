// 投稿の一覧・通知・削除など、複数の画面で使うデータ処理
const PAGE_SIZE = 30;

// f = タイムラインに並ぶ行 (投稿 or リポスト)、p = 表示する投稿 (リポストなら元の投稿)
function feedSql({ joins = '', where = '', cursor = 'f.id', order = 'DESC', limit = '' } = {}) {
  return `
  SELECT p.id, p.user_id, p.reply_to, p.body, p.created_at,
    ${cursor} AS cursor,
    u.username, u.display_name, u.avatar_media_id, u.verified,
    CASE WHEN f.repost_of IS NOT NULL THEN fu.username END AS reposted_by_username,
    CASE WHEN f.repost_of IS NOT NULL THEN fu.display_name END AS reposted_by_name,
    pu.username AS parent_username,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
    (SELECT COUNT(*) FROM posts r WHERE r.reply_to = p.id) AS reply_count,
    (SELECT COUNT(*) FROM posts r WHERE r.repost_of = p.id) AS repost_count,
    EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = :me) AS liked,
    EXISTS (SELECT 1 FROM posts r WHERE r.repost_of = p.id AND r.user_id = :me) AS reposted,
    EXISTS (SELECT 1 FROM bookmarks b WHERE b.post_id = p.id AND b.user_id = :me) AS bookmarked,
    (SELECT group_concat(media_id) FROM (SELECT media_id FROM post_media WHERE post_id = p.id ORDER BY position)) AS media_ids
  FROM posts f
  JOIN users fu ON fu.id = f.user_id
  JOIN posts p ON p.id = COALESCE(f.repost_of, f.id)
  JOIN users u ON u.id = p.user_id
  LEFT JOIN posts pp ON pp.id = p.reply_to
  LEFT JOIN users pu ON pu.id = pp.user_id
  ${joins}
  WHERE fu.is_active = 1 AND u.is_active = 1 ${where}
  ORDER BY ${cursor} ${order} ${limit}`;
}

// 「もっと見る」付きの一覧。cursor の列で新しい順に並べる
async function page(db, req, { joins, where = '', params = {}, cursor = 'f.id', baseHref }) {
  const before = Number.parseInt(req.query.before, 10);
  const sql = feedSql({
    joins, cursor,
    where: `${where} ${before ? `AND ${cursor} < :before` : ''}`,
    limit: `LIMIT ${PAGE_SIZE + 1}`,
  });
  const rows = await db.all(sql, { me: req.me.id, ...params, ...(before ? { before } : {}) });
  const posts = rows.slice(0, PAGE_SIZE);
  let moreHref = null;
  if (rows.length > PAGE_SIZE) {
    const u = new URL(baseHref, 'http://x');
    u.searchParams.set('before', posts[posts.length - 1].cursor);
    moreHref = u.pathname + u.search;
  }
  return { posts, moreHref };
}

const getPost = (db, id, me) =>
  db.get(feedSql({ where: 'AND f.id = :id AND f.repost_of IS NULL' }), { me, id });

const getReplies = (db, id, me) =>
  db.all(feedSql({ where: 'AND f.reply_to = :id AND f.repost_of IS NULL', order: 'ASC' }), { me, id });

// ---- 通知 ----
async function notify(db, { userId, actorId, type, postId = null }) {
  if (!userId || userId === actorId) return;
  await db.run('INSERT INTO notifications (user_id, actor_id, type, post_id) VALUES (?, ?, ?, ?)', [userId, actorId, type, postId]);
}

async function unnotify(db, { actorId, type, postId = null, userId = null }) {
  await db.run(`DELETE FROM notifications WHERE actor_id = ? AND type = ? AND is_read = 0
    AND (post_id IS ? ) AND (? IS NULL OR user_id = ?)`, [actorId, type, postId, userId, userId]);
}

function mentionedNames(body) {
  const names = new Set();
  for (const m of String(body).matchAll(/(^|[^\w/&])@([a-zA-Z0-9_]{3,20})/g)) names.add(m[2].toLowerCase());
  return [...names];
}

// ---- 削除 ----
// 投稿と、それへの返信・リポスト (の返信…) をまとめて消す。画像も消す
async function deletePostTree(db, postId) {
  await db.transaction(async (tx) => {
    const rows = await tx.all(`WITH RECURSIVE t(id) AS (
        SELECT ? UNION SELECT p.id FROM posts p JOIN t ON p.reply_to = t.id OR p.repost_of = t.id)
      SELECT id FROM t`, [postId]);
    const ids = JSON.stringify(rows.map((r) => r.id));
    const inIds = '(SELECT value FROM json_each(?))';
    const media = await tx.all(`SELECT media_id FROM post_media WHERE post_id IN ${inIds}`, [ids]);
    for (const table of ['likes', 'bookmarks', 'notifications', 'post_media']) {
      await tx.run(`DELETE FROM ${table} WHERE post_id IN ${inIds}`, [ids]);
    }
    await tx.run(`DELETE FROM posts WHERE id IN ${inIds}`, [ids]);
    if (media.length) {
      await tx.run(`DELETE FROM media WHERE id IN ${inIds}`, [JSON.stringify(media.map((m) => m.media_id))]);
    }
  });
}

module.exports = { PAGE_SIZE, feedSql, page, getPost, getReplies, notify, unnotify, mentionedNames, deletePostTree };
