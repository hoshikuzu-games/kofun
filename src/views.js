const SITE_NAME = process.env.SITE_NAME || 'kofun';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 本文: エスケープしてから URL と @メンション をリンクにする
function renderBody(text) {
  return esc(text)
    .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`)
    .replace(/(^|[^\w/])@([a-zA-Z0-9_]{3,20})/g, (_, pre, name) => `${pre}<a href="/u/${name}">@${name}</a>`);
}

const timeFmt = new Intl.DateTimeFormat('ja-JP', {
  timeZone: process.env.TZ_DISPLAY || 'Asia/Tokyo',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

function formatTime(unix) {
  const diff = Math.floor(Date.now() / 1000) - unix;
  if (diff < 60) return 'たった今';
  if (diff < 3600) return `${Math.floor(diff / 60)}分前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}時間前`;
  return timeFmt.format(new Date(unix * 1000));
}

function formatDate(unix) {
  return timeFmt.format(new Date(unix * 1000));
}

function avatar(user) {
  const name = user.display_name || user.username;
  // ユーザー名から色を決める
  let h = 0;
  for (const ch of user.username) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `<span class="avatar" style="background:hsl(${h} 55% 45%)" aria-hidden="true">${esc([...name][0] || '?')}</span>`;
}

function layout({ title, me, body, flash }) {
  const nav = me
    ? `<nav>
        <a href="/">ホーム</a>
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

function composer({ replyTo, placeholder = 'いまどうしてる？' } = {}) {
  return `<form method="post" action="/posts" class="composer">
    ${replyTo ? `<input type="hidden" name="reply_to" value="${replyTo}">` : ''}
    <textarea name="body" maxlength="500" required placeholder="${esc(placeholder)}" rows="3"></textarea>
    <div class="row"><span class="hint">500文字まで</span><button>${replyTo ? '返信' : '投稿'}</button></div>
  </form>`;
}

function postCard(p, me, { linkThread = true } = {}) {
  const canDelete = me && (me.id === p.user_id || me.is_admin);
  return `<article class="post" id="p${p.id}">
    ${avatar(p)}
    <div class="post-main">
      <div class="post-head">
        <a href="/u/${esc(p.username)}" class="name">${esc(p.display_name)}</a>
        <span class="handle">@${esc(p.username)}</span>
        <a href="/posts/${p.id}" class="time">${formatTime(p.created_at)}</a>
      </div>
      ${p.reply_to && p.parent_username ? `<div class="reply-to">↪ <a href="/posts/${p.reply_to}">@${esc(p.parent_username)} への返信</a></div>` : ''}
      <div class="body">${renderBody(p.body)}</div>
      <div class="actions">
        <form method="post" action="/posts/${p.id}/like" class="inline">
          <button class="link ${p.liked ? 'liked' : ''}" title="いいね">${p.liked ? '♥' : '♡'} ${p.like_count || ''}</button>
        </form>
        ${linkThread ? `<a href="/posts/${p.id}" class="link">💬 ${p.reply_count || ''}</a>` : `<span class="link">💬 ${p.reply_count || ''}</span>`}
        ${canDelete ? `<form method="post" action="/posts/${p.id}/delete" class="inline" onsubmit="return confirm('この投稿を削除しますか？')"><button class="link danger">削除</button></form>` : ''}
      </div>
    </div>
  </article>`;
}

function postList(posts, me, moreHref) {
  if (!posts.length) return '<p class="empty">まだ投稿がありません。</p>';
  return posts.map((p) => postCard(p, me)).join('') +
    (moreHref ? `<p class="more"><a href="${esc(moreHref)}">もっと見る</a></p>` : '');
}

module.exports = { SITE_NAME, esc, layout, composer, postCard, postList, avatar, formatTime, formatDate };
