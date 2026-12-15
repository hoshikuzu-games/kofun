const SITE_NAME = process.env.SITE_NAME || 'kofun';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 本文: エスケープしてから URL・@メンション・#ハッシュタグ をリンクにする (1回の走査で処理)
const TOKEN_RE = /(https?:\/\/[^\s<]+)|(^|[^\w/&])@([a-zA-Z0-9_]{3,20})|(^|[^\w/&])#([\p{L}\p{N}_]{1,50})/gu;
function renderBody(text) {
  return esc(text).replace(TOKEN_RE, (m, url, p1, name, p2, tag) => {
    if (url) return `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`;
    if (name) return `${p1}<a href="/u/${name}">@${name}</a>`;
    return `${p2}<a href="/search?q=${encodeURIComponent(`#${tag}`)}">#${tag}</a>`;
  });
}

const timeFmt = new Intl.DateTimeFormat('ja-JP', {
  timeZone: process.env.TZ_DISPLAY || 'Asia/Tokyo',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

function formatDate(unix) {
  return timeFmt.format(new Date(unix * 1000));
}

function formatTime(unix) {
  const diff = Math.floor(Date.now() / 1000) - unix;
  if (diff < 60) return 'たった今';
  if (diff < 3600) return `${Math.floor(diff / 60)}分前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}時間前`;
  return formatDate(unix);
}

// user には username, display_name, avatar_media_id が入っている想定
function avatar(user, cls = '') {
  if (user.avatar_media_id) {
    return `<img class="avatar ${cls}" src="/media/${Number(user.avatar_media_id)}" alt="" loading="lazy">`;
  }
  const name = user.display_name || user.username;
  let h = 0;
  for (const ch of user.username) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `<span class="avatar ${cls}" style="background:hsl(${h} 55% 45%)" aria-hidden="true">${esc([...name][0] || '?')}</span>`;
}

const badge = (n) => (n > 0 ? `<span class="count">${n > 99 ? '99+' : n}</span>` : '');

function layout({ title, me, body, flash, counts = {} }) {
  const nav = me
    ? `<nav>
        <a href="/">ホーム</a>
        <a href="/search">検索</a>
        <a href="/notifications">通知${badge(counts.notifications)}</a>
        <a href="/messages">メッセージ${badge(counts.messages)}</a>
        <a href="/bookmarks">ブックマーク</a>
        <a href="/members">メンバー</a>
        <a href="/u/${esc(me.username)}">プロフィール</a>
        <a href="/settings">設定</a>
        ${me.is_admin ? '<a href="/admin">管理</a>' : ''}
        <form method="post" action="/logout" class="inline"><button class="link">ログアウト</button></form>
      </nav>`
    : '';
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title ? `${title} - ${SITE_NAME}` : SITE_NAME)}</title>
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>
</head>
<body>
<header><a class="logo" href="/">${esc(SITE_NAME)}</a>${nav}</header>
<main>
${flash ? `<p class="flash ${esc(flash.type)}">${esc(flash.text)}</p>` : ''}
${body}
</main>
</body>
</html>`;
}

function tabs(items, active) {
  return `<div class="tabs">${items.map(([key, label, href]) =>
    `<a href="${esc(href)}" class="${key === active ? 'active' : ''}">${esc(label)}</a>`).join('')}</div>`;
}

function composer({ replyTo, placeholder = 'いまどうしてる？' } = {}) {
  return `<form method="post" action="/posts" class="composer" data-composer>
    ${replyTo ? `<input type="hidden" name="reply_to" value="${Number(replyTo)}">` : ''}
    <textarea name="body" maxlength="500" placeholder="${esc(placeholder)}" rows="3" data-counter></textarea>
    <div class="previews" data-previews></div>
    <div class="row">
      <label class="attach" title="画像を添付 (4枚まで)">🖼 画像<input type="file" accept="image/*" multiple data-images hidden></label>
      <span class="hint" data-count>0 / 500</span>
      <button>${replyTo ? '返信' : '投稿'}</button>
    </div>
  </form>`;
}

function mediaGrid(mediaIds) {
  const ids = String(mediaIds || '').split(',').filter(Boolean).map(Number);
  if (!ids.length) return '';
  return `<div class="media media-${ids.length}">${ids.map((id) =>
    `<a href="/media/${id}" target="_blank"><img src="/media/${id}" alt="添付画像" loading="lazy"></a>`).join('')}</div>`;
}

function postCard(p, me, { linkThread = true } = {}) {
  const canDelete = me && (me.id === p.user_id || me.is_admin);
  const n = (x) => (x ? ` ${x}` : '');
  return `<article class="post" id="p${p.id}">
    ${p.reposted_by_username ? `<div class="repost-by">↻ <a href="/u/${esc(p.reposted_by_username)}">${esc(p.reposted_by_name)}</a> がリポスト</div>` : ''}
    <div class="post-inner">
    ${avatar(p)}
    <div class="post-main">
      <div class="post-head">
        <a href="/u/${esc(p.username)}" class="name">${esc(p.display_name)}</a>
        <span class="handle">@${esc(p.username)}</span>
        <a href="/posts/${p.id}" class="time" title="${formatDate(p.created_at)}">${formatTime(p.created_at)}</a>
      </div>
      ${p.reply_to && p.parent_username ? `<div class="reply-to">↪ <a href="/posts/${p.reply_to}">@${esc(p.parent_username)} への返信</a></div>` : ''}
      ${p.body ? `<div class="body">${renderBody(p.body)}</div>` : ''}
      ${mediaGrid(p.media_ids)}
      <div class="actions">
        ${linkThread ? `<a href="/posts/${p.id}" class="link" title="返信">💬${n(p.reply_count)}</a>` : `<span class="link">💬${n(p.reply_count)}</span>`}
        <form method="post" action="/posts/${p.id}/repost" class="inline">
          <button class="link ${p.reposted ? 'reposted' : ''}" title="リポスト">↻${n(p.repost_count)}</button>
        </form>
        <form method="post" action="/posts/${p.id}/like" class="inline">
          <button class="link ${p.liked ? 'liked' : ''}" title="いいね">${p.liked ? '♥' : '♡'}${n(p.like_count)}</button>
        </form>
        <form method="post" action="/posts/${p.id}/bookmark" class="inline">
          <button class="link ${p.bookmarked ? 'bookmarked' : ''}" title="ブックマーク">${p.bookmarked ? '★' : '☆'}</button>
        </form>
        ${canDelete ? `<form method="post" action="/posts/${p.id}/delete" class="inline" data-confirm="この投稿を削除しますか？"><button class="link danger">削除</button></form>` : ''}
      </div>
    </div>
    </div>
  </article>`;
}

function postList(posts, me, moreHref, empty = 'まだ投稿がありません。') {
  if (!posts.length) return `<p class="empty">${esc(empty)}</p>`;
  return posts.map((p) => postCard(p, me)).join('') +
    (moreHref ? `<p class="more"><a href="${esc(moreHref)}">もっと見る</a></p>` : '');
}

function followButton(user, me) {
  if (!me || user.id === me.id) return '';
  return `<form method="post" action="/u/${esc(user.username)}/follow" class="inline">
    <button class="${user.following ? 'secondary' : ''}">${user.following ? 'フォロー中' : 'フォロー'}</button></form>`;
}

// メンバー一覧・フォロー一覧・いいねした人 などで使う
function userList(users, me, empty = 'まだいません。') {
  if (!users.length) return `<p class="empty">${esc(empty)}</p>`;
  return `<ul class="members">${users.map((u) => `
    <li>${avatar(u)}<div class="grow"><a href="/u/${esc(u.username)}" class="name">${esc(u.display_name)}</a>
      <span class="handle">@${esc(u.username)}</span>${u.follows_me ? ' <span class="badge">フォローされています</span>' : ''}
      ${u.bio ? `<p class="bio">${esc(u.bio)}</p>` : ''}</div>${followButton(u, me)}</li>`).join('')}
  </ul>`;
}

module.exports = {
  SITE_NAME, esc, renderBody, layout, tabs, composer, postCard, postList, userList, followButton,
  avatar, formatTime, formatDate,
};
