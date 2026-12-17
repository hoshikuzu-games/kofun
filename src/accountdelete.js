// アカウント削除: 削除から30日間は、ID とパスワードで復活できる。30日たったら中身を完全に消す
const feed = require('./feed');

const RESTORE_DAYS = 30;
const RESTORE_SECONDS = RESTORE_DAYS * 86400;

// 本人が削除した。見えなくして、ログイン状態を解除する (中身はまだ消さない)
async function softDelete(db, userId) {
  await db.batch([
    ['UPDATE users SET is_active = 0, deleted_at = unixepoch() WHERE id = :id', { id: userId }],
    ['DELETE FROM sessions WHERE user_id = :id', { id: userId }],
    ['DELETE FROM push_subscriptions WHERE user_id = :id', { id: userId }],
  ]);
}

// 復活: 削除から30日以内で、まだ中身が残っているときだけ
async function restore(db, userId) {
  await db.run('UPDATE users SET is_active = 1, deleted_at = NULL WHERE id = :id AND deleted_at IS NOT NULL AND deleted_at > unixepoch() - :s', { id: userId, s: RESTORE_SECONDS });
}

// 30日たったアカウントの中身を消す。ユーザーの行だけは残して、名前を空ける (他の人の記録とのつながりを保つため)
async function purgeUser(db, userId) {
  const a = { id: userId };
  const posts = await db.all('SELECT id FROM posts WHERE user_id = :id AND repost_of IS NULL', a);
  for (const p of posts) await feed.deletePostTree(db, p.id);
  await db.batch([
    ['DELETE FROM reactions WHERE user_id = :id', a],
    ['DELETE FROM posts WHERE user_id = :id', a], // 残ったリポスト
    ['DELETE FROM scheduled_media WHERE sched_id IN (SELECT id FROM scheduled_posts WHERE user_id = :id)', a],
    ['DELETE FROM scheduled_posts WHERE user_id = :id', a],
    ['DELETE FROM likes WHERE user_id = :id', a],
    ['DELETE FROM bookmarks WHERE user_id = :id', a],
    ['DELETE FROM bookmark_folders WHERE user_id = :id', a],
    ['DELETE FROM poll_votes WHERE user_id = :id', a],
    ['DELETE FROM follows WHERE follower_id = :id OR followee_id = :id', a],
    ['DELETE FROM follow_requests WHERE requester_id = :id OR target_id = :id', a],
    ['DELETE FROM blocks WHERE blocker_id = :id OR blocked_id = :id', a],
    ['DELETE FROM mutes WHERE muter_id = :id OR muted_id = :id', a],
    ['DELETE FROM post_alerts WHERE user_id = :id OR target_id = :id', a],
    ['DELETE FROM notifications WHERE user_id = :id OR actor_id = :id', a],
    ['DELETE FROM media WHERE id IN (SELECT mm.media_id FROM message_media mm JOIN messages m ON m.id = mm.message_id WHERE m.sender_id = :id OR m.recipient_id = :id) AND id NOT IN (SELECT media_id FROM post_media)', a],
    ['DELETE FROM message_media WHERE message_id IN (SELECT id FROM messages WHERE sender_id = :id OR recipient_id = :id)', a],
    ['DELETE FROM messages WHERE sender_id = :id OR recipient_id = :id', a],
    ['DELETE FROM channel_messages WHERE user_id = :id', a],
    ['DELETE FROM channel_reads WHERE user_id = :id', a],
    ['DELETE FROM push_subscriptions WHERE user_id = :id', a],
    ['DELETE FROM sessions WHERE user_id = :id', a],
    ['DELETE FROM username_changes WHERE user_id = :id', a],
    [`UPDATE users SET username = 'deleted_' || id, display_name = '削除されたユーザー', bio = '', password_hash = '!',
      avatar_media_id = NULL, header_media_id = NULL, pinned_post_id = NULL, is_active = 0, verified = 0, is_admin = 0,
      birth_year = NULL, birth_month = NULL, birth_day = NULL, purged_at = unixepoch() WHERE id = :id`, a],
    ['DELETE FROM media_chunks WHERE user_id = :id', a],
    ['DELETE FROM media WHERE user_id = :id AND id NOT IN (SELECT media_id FROM post_media)', a],
  ]);
}

async function purgeExpired(db) {
  const rows = await db.all('SELECT id FROM users WHERE deleted_at IS NOT NULL AND purged_at IS NULL AND deleted_at <= unixepoch() - :s', { s: RESTORE_SECONDS });
  for (const r of rows) await purgeUser(db, r.id);
  return rows.length;
}

module.exports = { RESTORE_DAYS, softDelete, restore, purgeUser, purgeExpired };
