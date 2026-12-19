const haniwaAvatar = require('../public/avatar');
const { normalizeTag } = require('./tags');

const SITE_NAME = process.env.SITE_NAME || 'kofun';

// CSS・JS の中身から作る版番号。変わったときだけ新しく取りに行き、それ以外はブラウザの保存分を使う (通信ゼロ)
const ASSET_VERSION = (() => {
  const h = require('node:crypto').createHash('sha1');
  for (const f of ['style.css', 'avatar.js', 'haniwa-avatar.svg', 'kofun-mark.svg', 'app.js', 'space.js', 'draw.js', 'shogi.js', 'games.js', 'hall.js', 'game-audio.js', 'arena.css', 'puyo.js', 'mahjong.js', 'yacht.js', 'mawashi.js', 'channels.js', 'tierlist.js', 'reactions.js', 'effects.js', 'fx3d.js', 'splash.js', 'daily.js']) {
    try { h.update(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', f))); } catch { /* 無ければ無視 */ }
  }
  return h.digest('hex').slice(0, 10);
})();

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 本文: エスケープしてから URL・@メンション・#ハッシュタグ をリンクにする (1回の走査で処理)
const TOKEN_RE = /(https?:\/\/[^\s<]+)|(^|[^\w/&])@([\p{L}\p{M}\p{N}_]{1,20})|(^|[^\w/&])([#＃])([\p{L}\p{N}_]{1,50})/gu;
function renderBody(text) {
  return esc(text).replace(TOKEN_RE, (m, url, p1, name, p2, hash, tag) => {
    if (url) return `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`;
    if (name) return `${p1}<a href="/u/${name}">@${name}</a>`;
    return `${p2}<a href="/tags/${encodeURIComponent(normalizeTag(tag))}" class="tag">${hash}${tag}</a>`;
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
// 数の表記: 9,999 まではそのまま(桁区切り)。1万からは「1万」「1.2万」、1億からは「1.2億」
function compactCount(n) {
  n = Math.trunc(Number(n) || 0);
  if (n < 0) return `-${compactCount(-n)}`; // 管理画面で負の数を足したときだけ、マイナスになる
  const unit = (div, u) => { const x = Math.floor((n / div) * 10) / 10; return `${Number.isInteger(x) ? x : x.toFixed(1)}${u}`; };
  if (n >= 100000000) return unit(100000000, '億');
  if (n >= 10000) return unit(10000, '万');
  return n.toLocaleString('en-US');
}
// 金のチェックマーク (verified な人だけ)
// users.verified: 0=なし 1=金のチェック 2=緑の古墳バッジ 3=青のチェック 4=AIバッジ
// Helsinki スキン: 大聖堂のシルエット (中央のドームと4つの小さなドーム、白い本体)
const HEL_GLYPH = '<path d="M12 3.2c-2 0-3.3 1.5-3.3 3.3v1.3h6.6V6.5c0-1.8-1.3-3.3-3.3-3.3zM11.4 1.4h1.2V3h-1.2zM4.6 8.6a1.4 1.4 0 0 1 2.8 0v.6H4.6zM16.6 8.6a1.4 1.4 0 0 1 2.8 0v.6h-2.8zM3.4 10h17.2v1H3.4zM4.6 11.6h14.8V19H4.6zM2.6 19.6h18.8v1.6H2.6z"/>';
const HEL_BADGE = `<svg class="verified hel" viewBox="0 0 24 24" role="img" aria-label="Helsinki"><title>Helsinki</title><circle cx="12" cy="12" r="11" fill="#003580"/><g fill="#fff" transform="translate(12 12.3) scale(.62) translate(-12 -11.5)">${HEL_GLYPH}</g></svg>`;
// バッジは2つまで付けられる: verified = 1つ目 + 10 × 2つ目 (例: 34 = 青チェックとAI)
function check(user) {
  const v = Number(user?.verified) || 0;
  if (!v) return '';
  return badge(v % 10) + (v >= 10 ? badge(Math.floor(v / 10) % 10) : '');
}
function badge(v) {
  if (!v) return '';
  const user = { verified: v };
  if (Number(user.verified) === 4) return `<svg class="verified ai" viewBox="0 0 24 24" role="img" aria-label="AI"><title>AI アカウント</title><rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill="#7c3aed"/><text x="12" y="16.3" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="11.5" font-weight="800" fill="#fff" letter-spacing="-.3">AI</text></svg>`;
  if (Number(user.verified) === 2) return `<svg class="verified kofun" viewBox="0 0 24 24" role="img" aria-label="古墳"><title>古墳</title><circle cx="12" cy="12" r="11" fill="#2f9e5e"/><path fill="#fff" d="M9 12a4.4 4.4 0 1 1 6 0l1.6 6.4H7.4Z"/></svg>${HEL_BADGE}`;
  const blue = Number(user.verified) === 3;
  return `<svg class="verified${blue ? ' blue' : ''}" viewBox="0 0 24 24" role="img" aria-label="認証済み"><title>認証済み</title>
    <path fill="${blue ? '#1d9bf0' : '#E2A700'}" d="M12 1.5l2.4 1.9 3-.3 1.1 2.8 2.8 1.1-.3 3 1.9 2.4-1.9 2.4.3 3-2.8 1.1-1.1 2.8-3-.3L12 22.5l-2.4-1.9-3 .3-1.1-2.8-2.8-1.1.3-3L1.1 12 3 9.6l-.3-3 2.8-1.1 1.1-2.8 3 .3z"/>
    <path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M7.5 12.3l3 3 6-6.3"/></svg>`;
}

// アイコンを押すとプロフィールへ飛べる
function avatarLink(user, cls = '') {
  return `<a href="/u/${esc(user.username)}" class="avatar-link" aria-label="${esc(user.display_name || user.username)}のプロフィール">${avatar(user, cls)}</a>`;
}

// 鍵アカウントの目印
function lockBadge(user) {
  return user?.is_private ? `<span class="lock" title="非公開アカウント">${icon('lock')}</span>` : '';
}

const { pick: pickDecor } = require('./decor');
const plateClass = (k) => (pickDecor('plate', k) ? ` plate plate-${pickDecor('plate', k)}` : '');
function avatar(user, cls = '') {
  const d = pickDecor('deco', user.deco);
  // アイコンの飾りがある人だけ、輪を描くための外枠で包む
  const wrap = (img) => (d ? `<span class="av-deco deco-${d}${/\bbig\b/.test(cls) ? ' av-big' : ''}">${img}</span>` : img);
  if (user.avatar_media_id) {
    return wrap(`<img class="avatar ${cls}" src="/m/${Number(user.avatar_media_id)}" alt="" loading="lazy">`);
  }
  // 画像のない人には、ユーザー名ごとの配色を使用
  return wrap(`<img class="avatar ${cls}" src="${haniwaAvatar(user.username)}" alt="" loading="lazy">`);
}

// 線画アイコン (24x24)
const ICON_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  quote: '<path d="M10 6H6a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-4"/><path d="m10 14 1-4 7-7a2.12 2.12 0 0 1 3 3l-7 7Z"/>',
  micoff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>',
  hand: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V11M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v6.5c0 4.2-2.4 7.5-6.2 7.5-2.8 0-4-1.4-5.8-4.4l-1.3-2.1a1.5 1.5 0 0 1 2.5-1.6L8 13"/>',
  cake: '<path d="M4 20h16v-6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z"/><path d="M4 16.5c2 1.5 3 1.5 4 0s2-1.5 4 0 3 1.5 4 0 2-1.5 4 0M12 12V8.5M12 5v.01"/>',
  newyear: '<path d="M6 20V11M12 20V4.5M18 20V11M4.5 12.5l3-3M10.5 6l3-3M16.5 12.5l3-3M5 16h2M11 12.5h2M17 16h2M3 21.5h18"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1"/>',
  follow: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  block: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  more: '<circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/>',
  pin: '<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>',
  bookmark: '<path d="M5 6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v14a.7.7 0 0 1-1.1.6L12 16.8l-5.9 3.8A.7.7 0 0 1 5 20Z"/>',
  smileplus: '<path d="M20.5 12.2A8.5 8.5 0 1 1 11.8 3.5"/><path d="M8.5 14c.8 1.3 2 2 3.5 2s2.7-.7 3.5-2"/><path d="M9 9.5h.01M15 9.5h.01"/><path d="M18 2v6M15 5h6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H4"/>',
  plant: '<path d="M6 21V9a5 5 0 0 1 10 0v12ZM6 15q-4 0-4-5M16 16q4 0 4 4M9 9v1m4-1v1m-2 3v1M19 2v5m-2.5-2.5h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  replyarrow: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/>',
  reply: '<path d="M12 3C6.1 3 2.5 6.6 2.5 11.2c0 3.9 2.7 7 7.2 7.7v3c4.5-1.6 11.8-5.3 11.8-10.7C21.5 6.6 17.9 3 12 3Z"/>',
  repost: '<path d="m1.8 8 4-4 4 4M5.8 4v11.5A3.5 3.5 0 0 0 9.3 19H12m10.2-3-4 4-4-4m4 4V8.5A3.5 3.5 0 0 0 14.7 5H12"/>',
  heart: '<path d="M12 21C9.8 19.4 2 14.4 2 8.6 2 2.9 9 1.1 12 6c3-4.9 10-3.1 10 2.6C22 14.4 14.2 19.4 12 21Z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6M10 11v6M14 11v6"/>',
  poll: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  game: '<rect x="3" y="8" width="18" height="10" rx="5"/><path d="M8 11v4M6 13h4"/><circle cx="15.5" cy="12" r=".8"/><circle cx="17.5" cy="14" r=".8"/>',
  cards: '<rect x="5" y="4" width="12" height="16" rx="2"/><path d="M19 7l2 1-3 11"/><path d="M9 11.5a1.6 1.6 0 0 1 3-.6 1.6 1.6 0 0 1 0 2.2L10.5 15 9 13.4a1.6 1.6 0 0 1 0-1.9z"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h12l-2 4 2 4H5"/>',
  shogi: '<path d="M12 3l6 3 2 14H4L6 6z"/><path d="M12 9v6M9.5 12h5"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  tier: '<path d="M4 5h16M4 12h11M4 19h6"/>',
  mound: '<path d="M8.1 12.4a5.7 5.7 0 1 1 7.8 0L18 21H6Z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hash: '<path d="M5 9h15M4 15h15M10 3 8 21M16 3l-2 18"/>',
  pen: '<path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16z"/><path d="M14 7l3 3"/>',
  eraser: '<path d="M9 20l-4.4-4.4a2 2 0 0 1 0-2.8l8.2-8.2a2 2 0 0 1 2.8 0l4.8 4.8a2 2 0 0 1 0 2.8L11.4 20M9 20h11"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  video: '<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-3v10l-6-3z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;

// メニューの中の「アカウント切り替え」(同じ人の他のアカウントがあるときと、追加できるとき)
function accountSwitcher(me) {
  let all = [];
  try { all = JSON.parse(me.accounts_json || '[]'); } catch { all = []; }
  const others = all.filter((a) => a.id !== me.id).sort((a, b) => a.id - b.id);
  const canAdd = (me.accounts_total || 1) < 5;
  if (!others.length && !canAdd) return '';
  return `<div class="menu-accounts">
    ${others.map((a) => `<form method="post" action="/accounts/switch/${Number(a.id)}"><button class="acct">${avatar(a, 'small')}
      <span><b>${esc(a.display_name)}</b><span class="handle">@${esc(a.username)}</span></span><span class="hint">切り替え</span></button></form>`).join('')}
    ${canAdd ? `<a href="/accounts/new" class="acct-add">${icon('plus')}アカウントを追加</a>` : ''}
  </div>`;
}

// アプリアイコンと同じ輪郭でホームを切り抜く。外側の長方形は横長画面にも対応。
const markPath = require('node:fs').readFileSync(
  require('node:path').join(__dirname, '../public/kofun-mark.svg'), 'utf8'
).match(/<path[^>]* d="([^"]+)"/)[1];

function splash(hel) {
  const outline = hel
    ? 'M18 86V58H22V50a4.5 4.5 0 0 1 9 0V58H38V44a12 12 0 0 1 24 0V58H69V50a4.5 4.5 0 0 1 9 0V58H82V86Z'
    : markPath;
  return `<div id="splash" aria-hidden="true"><svg viewBox="0 0 100 100" focusable="false">
    <g class="sp-g">
      <path d="M-2600-2600H2700V2700H-2600Z${outline}" fill="${hel ? '#003580' : '#126859'}" fill-rule="evenodd"/>
      <path class="sp-fill" d="${outline}" fill="white" fill-rule="evenodd"/>
    </g></svg></div>`;
}

function layout({ title, me, body, flash, counts = {}, path = '', theme = '', skin = '', splash: showSplash = false, fx3d = false, plainLike = false }) {
  const hel = skin === 'helsinki';
  const SITE = hel ? 'Helsinki' : SITE_NAME;
  const logo = `<a class="logo" href="/">${hel ? `<svg class="logo-mark" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${HEL_GLYPH}</svg>` : ''}${esc(SITE)}</a>`;
  const on = (prefix) => (prefix === '/' ? path === '/' : path.startsWith(prefix)) ? ' active' : '';
  const tab = (href, name, label, n = 0) =>
    `<a href="${href}" class="tab${on(href)}" aria-label="${label}">${icon(name)}<span class="nav-label">${label}</span>${n > 0 ? `<span class="dot">${n > 99 ? '99+' : n}</span>` : ''}</a>`;
  const item = (href, name, label) => `<a href="${href}" class="${on(href).trim()}">${icon(name)}${label}</a>`;
  const arena = /^\/(games|daily|shogi)(?:\/|$)/.test(path);
  const sub = !['/', '/search', '/notifications', '/messages', '/compose'].includes(path); // 一覧ではないページには、戻るボタンを出す
  const header = me
    ? `<header>
        <details class="menu">
          <summary aria-label="メニュー">${avatar(me, 'small')}</summary>
          <div class="menu-panel">
            <a href="/u/${esc(me.username)}" class="menu-me">${avatar(me, 'big')}
              <b>${esc(me.display_name)}${check(me)}</b><span class="handle">@${esc(me.username)}</span></a>
            ${accountSwitcher(me)}
            ${item(`/u/${esc(me.username)}`, 'user', 'プロフィール')}
            ${me.is_private || me.pending_requests ? item('/follow-requests', 'follow', `フォローリクエスト${me.pending_requests ? ` (${me.pending_requests})` : ''}`) : ''}
            ${item('/spaces', 'mic', 'スペース')}
            ${item('/channels', 'hash', 'チャンネル')}
            ${item('/scheduled', 'clock', '予約投稿')}
            ${item('/draw', 'pen', '絵チャ')}
            ${item('/tierlist', 'tier', 'ティア表')}
            ${item('/shogi', 'shogi', '将棋')}
            ${item('/kofun', 'mound', '古墳')}
            ${item('/daily', 'cards', '毎日のパズル')}
            ${item('/games', 'game', 'ゲーム')}
            ${item('/bookmarks', 'bookmark', 'ブックマーク')}
            ${item('/members', 'users', 'メンバー')}
            ${item('/settings', 'gear', '設定')}
            ${me.is_admin ? item('/admin', 'shield', '管理') : ''}
            <form method="post" action="/logout"><button class="link">${icon('logout')}ログアウト</button></form>
          </div>
        </details>
        ${sub ? `<a href="/" class="back-btn" data-back aria-label="戻る">${icon('back')}</a>` : ''}
        ${logo}
        ${sub ? '<span class="header-spacer"></span>' : ''}<a class="head-saved" href="/bookmarks" aria-label="ブックマーク">${icon('bookmark')}</a>
      </header>
      <nav class="tabbar" aria-label="メインメニュー">
        ${tab('/', hel ? 'home' : 'mound', 'ホーム')}
        ${tab('/search', 'search', '検索')}
        ${tab('/notifications', 'bell', '通知', counts.notifications)}
        ${tab('/messages', 'chat', 'メッセージ', counts.messages)}
        <div class="nav-extra">
          ${item('/bookmarks', 'bookmark', 'ブックマーク')}
          ${item(`/u/${esc(me.username)}`, 'user', 'プロフィール')}
          ${item('/settings', 'gear', '設定')}
        </div>
      </nav>
      <aside class="world-links" aria-label="古墳ワールド">
        <a href="/kofun" class="world-art"><strong>マイ古墳</strong><span>Lv. ${require('./kofun').level(me.kp || 0)}</span>${icon('back')}</a>
        <div class="world-menu">
          ${item('/village', 'mound', 'みんなの村')}
          ${item('/daily', 'cards', '毎日のパズル')}
          ${item('/games', 'game', 'ゲーム')}
          ${item('/spaces', 'mic', 'スペース')}
          ${item('/channels', 'hash', 'チャンネル')}
        </div>
      </aside>
      ${path.startsWith('/messages/') || path === '/compose' || arena ? '' : `<a href="/compose" class="fab" aria-label="はにわを立てる">${icon(hel ? 'plus' : 'plant')}<span>はにわを立てる</span></a>`}`
    : `<header><span class="header-spacer"></span>${logo}<span class="header-spacer"></span></header>`;
  const html = `<!DOCTYPE html>
<html lang="ja"${theme === 'light' || theme === 'dark' ? ` data-theme="${theme}"` : ''}${hel ? ' data-skin="helsinki"' : ''}${fx3d ? ' data-fx3d="1"' : ''}${plainLike ? ' data-like="plain"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title ? `${title} - ${SITE}` : SITE)}</title>
<link rel="stylesheet" href="/style.css?v=${ASSET_VERSION}">
${arena ? `<link rel="stylesheet" href="/arena.css?v=${ASSET_VERSION}"><script src="/game-audio.js?v=${ASSET_VERSION}" defer></script>` : ''}
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=3">
<link rel="icon" href="/icon-192.png?v=3">
<meta name="theme-color" content="${hel ? '#003580' : '#126859'}">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${esc(SITE)}">
${showSplash ? `<script src="/splash.js?v=${ASSET_VERSION}"></script>` : ''}
<script src="/avatar.js?v=${ASSET_VERSION}" defer></script>
<script src="/app.js?v=${ASSET_VERSION}" defer></script>
<script src="/reactions.js?v=${ASSET_VERSION}" defer></script>
<script src="/effects.js?v=${ASSET_VERSION}" defer></script>
${me ? `<script src="/space.js?v=${ASSET_VERSION}" defer></script>` : ''}
</head>
<body class="${me ? 'signed-in' : ''}">
${showSplash ? splash(hel) : ''}
${header}
<main${arena ? ' class="arena"' : ''}>
${arena ? `<div class="play-tools"><a class="arena-back" href="${path === '/games' ? '/' : '/games'}">${icon('back')}${path === '/games' ? 'ホーム' : 'ゲーム一覧'}</a><button type="button" class="secondary" data-game-audio aria-label="ゲームの効果音" aria-pressed="false" hidden>SE</button></div>` : ''}
${flash ? `<p class="flash ${esc(flash.type)}">${esc(flash.text)}</p>` : ''}
${body}
</main>
</body>
</html>`;
  return require('./skin').localize(html, hel, plainLike);
}

function tabs(items, active) {
  return `<div class="tabs">${items.map(([key, label, href]) =>
    `<a href="${esc(href)}" class="${key === active ? 'active' : ''}">${esc(label)}</a>`).join('')}</div>`;
}

// 投稿欄に出す問いかけ (はにわにちなんだもの)。開くたびにどれかが出る
const PROMPTS = ['いま、どんなはにわを立てる？', 'はにわを立てよう', '古墳にはにわを並べよう', 'きょうは何を埋める？'];
const randomPrompt = () => PROMPTS[Math.floor(Math.random() * PROMPTS.length)];

function composer({ replyTo, quoteOf, placeholder = randomPrompt() } = {}) {
  return `<form method="post" action="/posts" class="composer" data-composer>
    ${quoteOf ? `<input type="hidden" name="quote_of" value="${Number(quoteOf)}">` : ''}
    ${replyTo ? `<input type="hidden" name="reply_to" value="${Number(replyTo)}">` : ''}
    <textarea name="body" lang="ja" placeholder="${esc(placeholder)}" rows="3" data-counter></textarea>
    <div class="previews" data-previews></div>
    <div class="row">
      <label class="attach" title="画像を添付 (4枚まで)">${icon('image')}<input type="file" accept="image/*" multiple data-images hidden></label>
      <label class="attach" title="動画を添付 (1分・24MBまで。大きい動画は自動で小さくします)">${icon('video')}<input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" data-video hidden></label>
      <span class="hint" data-count>0 文字</span>
      <button>${replyTo ? '返信' : quoteOf ? '引用' : 'はにわる'}</button>
    </div>
  </form>`;
}

// 返信画面: 返信ボタンを押したときだけ開く。相手の投稿を上に見せて、下に返信を書く
function replyScreen(me, post) {
  const snippet = [...String(post.body || '')].slice(0, 120).join('');
  return `<div class="compose-screen" data-compose-screen>
    <div class="compose-bar">
      <a href="/posts/${Number(post.id)}" class="compose-cancel" data-cancel>キャンセル</a>
      <span class="grow"></span>
      <button form="compose-form" class="post-btn" data-submit>返信</button>
    </div>
    <form method="post" action="/posts" id="compose-form" class="composer standalone" data-composer data-reply="${Number(post.id)}">
      <input type="hidden" name="reply_to" value="${Number(post.id)}">
      <input type="hidden" name="from" value="reply">
      <div class="reply-context">${avatar(post, 'small')}<div><b>${esc(post.display_name)}</b> <span class="handle">@${esc(post.username)}</span>
        <p>${esc(snippet) || '(画像)'}</p><p class="hint">@${esc(post.username)} さんに返信</p></div></div>
      <div class="compose-body">
        ${avatar(me, 'small')}
        <textarea name="body" lang="ja" placeholder="返信をはにわる" data-counter autofocus></textarea>
      </div>
      <div class="previews" data-previews></div>
      <div class="compose-tools">
        <label class="attach tool" title="画像を添付 (4枚まで)">${icon('image')}<input type="file" accept="image/*" multiple data-images hidden></label>
        <label class="attach tool" title="動画を添付 (1分・24MBまで。大きい動画は自動で小さくします)">${icon('video')}<input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" data-video hidden></label>
        <span class="grow"></span>
        <span class="hint" data-count>0 文字</span>
      </div>
    </form>
  </div>`;
}

// 投稿画面 (Twitter のような全画面)。上に キャンセル / 下書き / 投稿、下に 画像・投票・スペースの道具
function composeScreen(me, reply = null, prefill = '') {
  if (reply) return replyScreen(me, reply);
  return `<div class="compose-screen" data-compose-screen>
    <div class="compose-bar">
      <a href="/" class="compose-cancel" data-cancel>キャンセル</a>
      <span class="grow"></span>
      <button type="button" class="link compose-drafts" data-drafts>下書き</button>
      <button form="compose-form" class="post-btn" data-submit>はにわる</button>
    </div>
    <form method="post" action="/posts" id="compose-form" class="composer standalone" data-composer data-uid="${Number(me.id)}">
      <input type="hidden" name="from" value="compose">
      <div class="compose-body">
        ${avatar(me, 'small')}
        <textarea name="body" lang="ja" placeholder="${randomPrompt()}" data-counter autofocus>${esc(prefill)}</textarea>
      </div>
      <div class="previews" data-previews></div>
      <div class="poll-edit" data-poll-edit hidden>
        <input name="poll_opt" maxlength="25" placeholder="選択肢 1">
        <input name="poll_opt" maxlength="25" placeholder="選択肢 2">
        <input name="poll_opt" maxlength="25" placeholder="選択肢 3 (任意)" hidden>
        <input name="poll_opt" maxlength="25" placeholder="選択肢 4 (任意)" hidden>
        <div class="poll-edit-row"><button type="button" class="link" data-poll-add>選択肢を追加</button>
          <label>期間 <select name="poll_hours"><option value="1">1時間</option><option value="24" selected>1日</option><option value="72">3日</option><option value="168">7日</option></select></label></div>
      </div>
      <div class="sched-edit" data-sched hidden>
        <label>投稿する日時 (日本時間) <input type="datetime-local" name="schedule_at" disabled></label>
        <p class="hint">文字と画像だけ予約できます。予約した投稿は、メニューの「予約投稿」で確認・取り消しができます。</p>
      </div>
      <p class="hint space-note" data-space-note hidden>入力した文字がスペースのタイトルになります。フォロワーに通知されます。</p>
      <div class="compose-tools">
        <label class="attach tool" title="画像を添付 (4枚まで)">${icon('image')}<input type="file" accept="image/*" multiple data-images hidden></label>
        <label class="attach tool" title="動画を添付 (1分・24MBまで。大きい動画は自動で小さくします)">${icon('video')}<input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" data-video hidden></label>
        <button type="button" class="tool" title="投票" data-poll-toggle>${icon('poll')}</button>
        <button type="button" class="tool" title="予約投稿" data-sched-toggle>${icon('clock')}</button>
        <button type="button" class="tool" title="スペース" data-space-toggle>${icon('mic')}</button>
        <span class="grow"></span>
        <span class="hint" data-count>0 文字</span>
      </div>
    </form>
  </div>`;
}

function mediaGrid(mediaIds) {
  const raw = String(mediaIds || '').split(',').filter(Boolean);
  const video = raw.find((x) => x.endsWith('v'));
  if (video) return `<div class="media media-video"><video src="/m/${Number.parseInt(video, 10)}" poster="/m/${Number.parseInt(video, 10)}/poster" controls playsinline preload="none"></video></div>`;
  const ids = raw.map(Number);
  if (!ids.length) return '';
  return `<div class="media media-${ids.length}">${ids.map((id) =>
    `<a href="/m/${id}" data-zoom="post" aria-label="画像を拡大"><img src="/m/${id}" alt="添付画像" loading="lazy"></a>`).join('')}</div>`;
}

// 引用元の投稿を小さく埋め込む。本文はリンクなしの短い文字だけにする
function quoteEmbed(p) {
  if (p.quote_gone) return '<div class="quote gone">引用元のはにわは削除されました</div>';
  if (!p.quote_of) return '';
  if (!p.quote_username) return '<div class="quote gone">このはにわは表示できません</div>';
  const text = [...String(p.quote_body || '')].slice(0, 140).join('') + ([...String(p.quote_body || '')].length > 140 ? '…' : '');
  return `<a class="quote" href="/posts/${Number(p.quote_of)}">
    <div class="quote-head">${avatar({ username: p.quote_username, avatar_media_id: p.quote_avatar_media_id }, 'tiny')}
      <span class="name">${esc(p.quote_display_name)}${check({ verified: p.quote_verified })}</span>
      <span class="handle">@${esc(p.quote_username)}</span>
      <span class="handle">${formatTime(p.quote_created_at)}</span></div>
    ${text ? `<div class="quote-body">${esc(text)}</div>` : ''}
    ${p.quote_media_id ? `<img src="/m/${Number(p.quote_media_id)}" alt="" loading="lazy">` : ''}
  </a>`;
}

// 投票。投票前は選択肢のボタン、投票後・終了後・自分の投稿は結果の棒グラフ
// ロール(肩書き)の小さなラベル。raw は feed.js の roles_raw (名前 US 色 RS 名前 US 色…)
function roleTags(raw) {
  if (!raw) return '';
  return String(raw).split('\x1e').map((t) => t.split('\x1f')).filter(([n, c]) => n && /^#[0-9a-fA-F]{6}$/.test(c || ''))
    .map(([n, c]) => `<span class="role role-sm" style="--rc:${c}">${esc(n)}</span>`).join('');
}

function pollBlock(p, me) {
  if (!p.poll_json) return '';
  const poll = JSON.parse(p.poll_json);
  const now = Math.floor(Date.now() / 1000);
  const ended = poll.ends <= now;
  const total = poll.opts.reduce((a, o) => a + o.n, 0);
  const mine = p.user_id === me?.id;
  let rows;
  if (!ended && !mine && !poll.mine) {
    rows = `<form method="post" action="/posts/${p.id}/vote" data-vote>${poll.opts.map((o) =>
      `<button class="poll-opt" name="option" value="${o.id}">${esc(o.label)}</button>`).join('')}</form>`;
  } else {
    const top = Math.max(...poll.opts.map((o) => o.n));
    rows = poll.opts.map((o) => {
      const pct = total ? Math.round((o.n / total) * 100) : 0;
      return `<div class="poll-row${o.id === poll.mine ? ' mine' : ''}${ended && o.n === top && top > 0 ? ' win' : ''}">
        <span class="bar" style="width:${pct}%"></span><span class="lbl">${esc(o.label)}${o.id === poll.mine ? ' ✓' : ''}</span><span class="pct">${pct}%</span></div>`;
    }).join('');
  }
  const left = poll.ends - now;
  const when = ended ? '終了' : left >= 86400 ? `残り${Math.floor(left / 86400)}日` : left >= 3600 ? `残り${Math.floor(left / 3600)}時間` : `残り${Math.max(1, Math.ceil(left / 60))}分`;
  return `<div class="poll" data-poll="${p.id}">${rows}<p class="hint"${me?.is_admin ? ` data-voters="${p.id}" title="長押しで、だれが投票したか見られます(管理者だけ)"` : ''}>${total}票 ・ ${when}</p></div>`;
}

// 編集・固定・削除は、三点リーダーのメニューにまとめる
function moreMenu(p, me, canDelete) {
  const mine = me && me.id === p.user_id;
  const items = [`<button type="button" class="pop-item pop-share" data-share="/posts/${p.id}">${icon('share')}共有</button>`];
  if (me && p.bookmarked) items.push(`<a href="/posts/${p.id}/folder" class="pop-item pop-folder">${icon('folder')}ブックマークのフォルダ</a>`);
  if (mine && !p.reply_to && !p.repost_of) {
    const pinned = me.pinned_post_id === p.id;
    items.push(`<form method="post" action="/posts/${p.id}/pin" class="inline"><button class="pop-item pop-pin${pinned ? ' on' : ''}">${icon('pin')}${pinned ? '固定を外す' : 'プロフィールに固定'}</button></form>`);
  }
  if (mine && !p.repost_of && Math.floor(Date.now() / 1000) - p.created_at < 3600) {
    items.push(`<a href="/posts/${p.id}/edit" class="pop-item pop-edit">${icon('pen')}編集 <span class="hint">(1時間以内)</span></a>`);
  }
  if (me && !mine) items.push(`<a href="/report/post/${p.id}" class="pop-item pop-report">${icon('flag')}通報</a>`);
  if (canDelete) {
    items.push(`<form method="post" action="/posts/${p.id}/delete" class="inline" data-confirm="このはにわを削除しますか？"><button class="pop-item danger pop-delete">${icon('trash')}削除</button></form>`);
  }
  return `<details class="repost-wrap more-wrap">
          <summary class="act act-more" title="その他" aria-label="その他">${icon('more')}</summary>
          <div class="repost-pop">${items.join('')}</div>
        </details>`;
}

function postCard(p, me, { linkThread = true } = {}) {
  const canDelete = me && (me.id === p.user_id || me.is_admin);
  const num = (x) => `<span class="num">${x || ''}</span>`;
  return `<article class="post" id="p${p.id}"${linkThread ? ` data-href="/posts/${p.id}"` : ''}>
    ${p.reposted_by_username ? `<div class="repost-by">${icon('repost')}<a href="/u/${esc(p.reposted_by_username)}">${esc(p.reposted_by_name)}</a> が並べました</div>` : ''}
    <div class="post-inner">
    ${avatarLink(p)}
    <div class="post-main">
      <div class="post-head">
        <div class="post-author">
        <a href="/u/${esc(p.username)}" class="name${plateClass(p.plate)}">${esc(p.display_name)}${check(p)}${lockBadge(p)}</a>
        ${roleTags(p.roles_raw)}<span class="handle">@${esc(p.username)}</span></div>
        <div class="post-date"><a href="/posts/${p.id}" class="time" title="${formatDate(p.created_at)}">${formatTime(p.created_at)}</a>${p.edited_at ? ' <span class="edited" title="編集済み">編集済み</span>' : ''}</div>
        ${moreMenu(p, me, canDelete)}
      </div>
      ${p.reply_to && p.parent_username ? `<div class="reply-to">${icon('replyarrow')} <a href="/posts/${p.reply_to}">@${esc(p.parent_username)} への返信</a></div>` : ''}
      ${p.body ? `<div class="body">${renderBody(p.body)}</div>` : ''}
      ${mediaGrid(p.media_ids)}
      ${pollBlock(p, me)}
      ${quoteEmbed(p)}
      <div class="post-controls"><div class="actions">
        <a href="/compose?reply=${p.id}" class="act act-reply" title="返信" aria-label="返信">${icon('reply')}${num(p.reply_count)}</a>
        <details class="repost-wrap">
          <summary class="act act-repost${p.reposted ? ' on' : ''}" title="並べる・引用" aria-label="再投稿・引用" data-quotes="${Number(p.quote_count) || 0}">${icon('repost')}${num((p.repost_count || 0) + (p.quote_count || 0))}</summary>
          <div class="repost-pop">
            <form method="post" action="/posts/${p.id}/repost" class="inline" data-toggle="repost">
              <button class="pop-item">${icon('repost')}<span><span class="lbl">${p.reposted ? '並べるのを取り消す' : 'はにわを並べる'}</span><small>${p.reposted ? '自分の再投稿を解除' : 'タイムラインに再投稿'}</small></span></button>
            </form>
            <a href="/posts/${p.id}/quote" class="pop-item">${icon('quote')}<span>引用<small>コメントを添えて投稿</small></span></a>
          </div>
        </details>
        <form method="post" action="/posts/${p.id}/like" class="inline" data-toggle="like">
          <button class="act act-like${p.liked ? ' on' : ''}" title="いいね" aria-label="いいね" aria-pressed="${p.liked ? 'true' : 'false'}">${icon('heart')}${num(p.like_count)}</button>
        </form>
        <form method="post" action="/posts/${p.id}/bookmark" class="inline" data-toggle="bookmark">
          <button class="act act-bookmark${p.bookmarked ? ' on' : ''}" title="ブックマーク" aria-label="ブックマーク" aria-pressed="${p.bookmarked ? 'true' : 'false'}">${icon('bookmark')}</button>
        </form>
        <button type="button" class="act act-share" data-share="/posts/${p.id}" title="共有" aria-label="共有">${icon('share')}</button>
      </div>
      <div class="rx" data-rx="${p.id}"><button type="button" class="rx-add" title="絵文字でリアクション" aria-label="絵文字でリアクションをつける">${icon('smileplus')}</button></div>
      </div>
    </div>
    </div>
  </article>`;
}

function postList(posts, me, moreHref, empty = 'まだはにわがありません。') {
  if (!posts.length) return `<p class="empty">${esc(empty)}</p>`;
  return posts.map((p) => postCard(p, me)).join('') +
    (moreHref ? `<p class="more"><a href="${esc(moreHref)}">もっと見る</a></p>` : '');
}

function followButton(user, me) {
  if (!me || user.id === me.id) return '';
  const on = user.following || user.requested;
  const label = user.following ? 'フォロー中' : user.requested ? 'リクエスト済み' : user.is_private ? 'フォローをリクエスト' : 'フォロー';
  return `<form method="post" action="/u/${esc(user.username)}/follow" class="inline" data-toggle="follow">
    <button class="${on ? 'secondary' : ''}"${user.is_private ? ' data-private="1"' : ''}>${label}</button></form>`;
}

// メンバー一覧・フォロー一覧・いいねした人 などで使う
function userList(users, me, empty = 'まだいません。') {
  if (!users.length) return `<p class="empty">${esc(empty)}</p>`;
  return `<ul class="members">${users.map((u) => `
    <li>${avatarLink(u)}<div class="grow"><a href="/u/${esc(u.username)}" class="name">${esc(u.display_name)}${check(u)}</a>
      <span class="handle">@${esc(u.username)}</span>${u.follows_me ? ' <span class="badge">フォローされています</span>' : ''}
      ${u.bio ? `<p class="bio">${esc(u.bio)}</p>` : ''}</div>${followButton(u, me)}</li>`).join('')}
  </ul>`;
}

module.exports = {
  roleTags,
  ASSET_VERSION, SITE_NAME, HEL_GLYPH, esc, renderBody, pollBlock, layout, tabs, composer, composeScreen, postCard, quoteEmbed, icon, postList, userList, followButton,
  haniwaAvatar, avatar, avatarLink, check, compactCount, lockBadge, formatTime, formatDate, mediaGrid,
};
