// 「だれの投稿が見えるか」を決める SQL の部品。ブロック・ミュート・鍵アカウントで共通に使う。
//  - ブロック: 自分がブロックした人、自分をブロックした人は、お互いに見えない
//  - ミュート: 自分がミュートした人の投稿・通知は見えない (相手には分からない)
//  - 鍵アカウント: 本人と、フォローが承認された人だけが投稿を見られる
// col は「投稿者の user id」を表す SQL の式、me は「見ている人の id」を表す SQL の式。

const blockedWith = (col, me = ':me') => `EXISTS (SELECT 1 FROM blocks bk
  WHERE (bk.blocker_id = ${me} AND bk.blocked_id = ${col}) OR (bk.blocker_id = ${col} AND bk.blocked_id = ${me}))`;

const mutedBy = (col, me = ':me') => `EXISTS (SELECT 1 FROM mutes mu WHERE mu.muter_id = ${me} AND mu.muted_id = ${col})`;

// 鍵アカウントで、まだフォローが承認されていない (本人でもない)
const lockedFrom = (col, me = ':me') => `(${col} != ${me}
  AND EXISTS (SELECT 1 FROM users lk WHERE lk.id = ${col} AND lk.is_private = 1)
  AND NOT EXISTS (SELECT 1 FROM follows lf WHERE lf.follower_id = ${me} AND lf.followee_id = ${col}))`;

// その人の投稿を見てよいか。mute = false のときはミュートを無視する (その人のプロフィールや投稿ページを開いたとき)
const canSee = (col, { mute = true, me = ':me' } = {}) =>
  `(NOT ${blockedWith(col, me)} AND NOT ${lockedFrom(col, me)}${mute ? ` AND NOT ${mutedBy(col, me)}` : ''})`;

// 鍵ではない、または自分の投稿 (リポスト・引用してよい相手か)
const isShareable = (col, me = ':me') => `(${col} = ${me} OR NOT EXISTS (SELECT 1 FROM users sh WHERE sh.id = ${col} AND sh.is_private = 1))`;

// 通知の送り主が見えてよいか (ブロック・ミュートしていない)
const actorVisible = (col, me = ':me') => `(NOT ${blockedWith(col, me)} AND NOT ${mutedBy(col, me)})`;

module.exports = { blockedWith, mutedBy, lockedFrom, canSee, isShareable, actorVisible };
