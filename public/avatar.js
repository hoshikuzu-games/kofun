// 同じユーザーには投稿、プロフィール、動的な一覧で同じ背景色を使う。
function haniwaAvatar(username = '') {
  let color = 0;
  for (const c of String(username).toLowerCase()) color = (color * 31 + c.charCodeAt(0)) >>> 0;
  return '/haniwa-avatar.svg?v=2#a' + color % 5;
}
if (typeof module !== 'undefined') module.exports = haniwaAvatar;
