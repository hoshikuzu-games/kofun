// 投稿の一覧・通知・削除など、複数の画面で使うデータ処理
const { canSee } = require('./visibility');

const PAGE_SIZE = 30;

// 投票の内容 (選択肢・票数・自分の票・締め切り) を JSON で1列にまとめる。p = 表示する投稿
const POLL_JSON = `(SELECT json_object('ends', pl.ends_at,
    'mine', (SELECT option_id FROM poll_votes WHERE post_id = p.id AND user_id = :me),
    'opts', (SELECT json_group_array(json_object('id', x.id, 'label', x.label, 'n', x.n)) FROM
      (SELECT o.id, o.label, (SELECT COUNT(*) FROM poll_votes v WHERE v.option_id = o.id) AS n
       FROM poll_options o WHERE o.post_id = p.id ORDER BY o.position) x))
  FROM polls pl WHERE pl.post_id = p.id)`;

// f = タイムラインに並ぶ行 (投稿 or リポスト)、p = 表示する投稿 (リポストなら元の投稿)
// orderBy を指定すると並び順を差し替えられる (話題の投稿など)
function feedSql({ joins = '', where = '', cursor = 'f.id', order = 'DESC', limit = '', orderBy = '', mute = true } = {}) {
  return `
  SELECT p.id, p.user_id, p.reply_to, p.body, p.created_at, p.edited_at,
    ${cursor} AS cursor,
    u.username, u.display_name, u.avatar_media_id, u.verified, u.is_private, u.deco, u.plate,
    (SELECT group_concat(r.name || char(31) || r.color, char(30)) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles_raw,
    CASE WHEN f.repost_of IS NOT NULL THEN fu.username END AS reposted_by_username,
    CASE WHEN f.repost_of IS NOT NULL THEN fu.display_name END AS reposted_by_name,
    pu.username AS parent_username,
    p.quote_of, p.quote_gone,
    qu.username AS quote_username, qu.display_name AS quote_display_name,
    qu.avatar_media_id AS quote_avatar_media_id, qu.verified AS quote_verified,
    qp.body AS quote_body, qp.created_at AS quote_created_at,
    (SELECT media_id FROM post_media WHERE post_id = qp.id ORDER BY position LIMIT 1) AS quote_media_id,
    (SELECT COUNT(*) FROM posts r WHERE r.quote_of = p.id) AS quote_count,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
    (SELECT COUNT(*) FROM posts r WHERE r.reply_to = p.id) AS reply_count,
    (SELECT COUNT(*) FROM posts r WHERE r.repost_of = p.id) AS repost_count,
    EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = :me) AS liked,
    EXISTS (SELECT 1 FROM posts r WHERE r.repost_of = p.id AND r.user_id = :me) AS reposted,
    EXISTS (SELECT 1 FROM bookmarks b WHERE b.post_id = p.id AND b.user_id = :me) AS bookmarked,
    (SELECT group_concat(mid) FROM (SELECT pm.media_id || CASE WHEN m.mime LIKE 'video/%' THEN 'v' ELSE '' END AS mid FROM post_media pm JOIN media m ON m.id = pm.media_id WHERE pm.post_id = p.id ORDER BY pm.position)) AS media_ids,
    ${POLL_JSON} AS poll_json
  FROM posts f
  JOIN users fu ON fu.id = f.user_id
  JOIN posts p ON p.id = COALESCE(f.repost_of, f.id)
  JOIN users u ON u.id = p.user_id
  LEFT JOIN posts pp ON pp.id = p.reply_to
  LEFT JOIN users pu ON pu.id = pp.user_id
  LEFT JOIN posts qp ON qp.id = p.quote_of
  LEFT JOIN users qu ON qu.id = qp.user_id AND qu.is_active = 1 AND ${canSee('qp.user_id', { mute: false })}
  ${joins}
  WHERE fu.is_active = 1 AND u.is_active = 1
    AND ${canSee('f.user_id', { mute })} AND ${canSee('p.user_id', { mute })} ${where}
  ORDER BY ${orderBy || `${cursor} ${order}`} ${limit}`;
}

// 「もっと見る」付きの一覧。cursor の列で新しい順に並べる
async function page(db, req, { joins, where = '', params = {}, cursor = 'f.id', baseHref, mute = true }) {
  const before = Number.parseInt(req.query.before, 10);
  const sql = feedSql({
    joins, cursor, mute,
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
  db.get(feedSql({ where: 'AND f.id = :id AND f.repost_of IS NULL', mute: false }), { me, id });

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
  for (const m of String(body).matchAll(/(^|[^\w/&])@([\p{L}\p{M}\p{N}_]{1,20})/gu)) names.add(m[2].normalize('NFKC').toLowerCase());
  return [...names];
}

// ---- 削除 ----
// 投稿と、それへの返信・リポスト (の返信…) をまとめて消す。画像も消す
async function deletePostTree(db, postId) {
  const tree = `WITH RECURSIVE t(id) AS (
    SELECT :id UNION SELECT p.id FROM posts p JOIN t ON p.reply_to = t.id OR p.repost_of = t.id)`;
  const inTree = '(SELECT id FROM t)';
  const a = { id: postId };
  // 1回の通信でまとめて削除する。最後に、どこからも使われなくなった画像を消す
  await db.batch([
    [`${tree} UPDATE users SET pinned_post_id = NULL WHERE pinned_post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM likes WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM reactions WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM bookmarks WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM notifications WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM post_media WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM poll_votes WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM poll_options WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM polls WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM post_tags WHERE post_id IN ${inTree}`, a],
    [`${tree} DELETE FROM translations WHERE post_id IN ${inTree}`, a],
    [`${tree} UPDATE posts SET quote_of = NULL, quote_gone = 1 WHERE quote_of IN ${inTree} AND id NOT IN ${inTree}`, a],
    [`${tree} DELETE FROM posts WHERE id IN ${inTree}`, a],
    [`DELETE FROM media WHERE id NOT IN (SELECT media_id FROM post_media)
      AND id NOT IN (SELECT media_id FROM message_media)
      AND id NOT IN (SELECT avatar_media_id FROM users WHERE avatar_media_id IS NOT NULL)
      AND id NOT IN (SELECT header_media_id FROM users WHERE header_media_id IS NOT NULL)`],
    ['DELETE FROM media_chunks WHERE media_id IS NOT NULL AND media_id NOT IN (SELECT id FROM media)'],
  ]);
}

module.exports = { POLL_JSON, PAGE_SIZE, feedSql, page, getPost, getReplies, notify, unnotify, mentionedNames, deletePostTree };
