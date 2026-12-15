// 毎日0時 (日本時間) のイベント: いちばん早く「ハッピーニューイヤー」と投稿した人を、その日1日ホームに表示する
const JST = 9 * 3600;
const DAY = 86400;
const PHRASES = ['ハッピーニューイヤー', 'happy new year', 'ハッピーニュー イヤー'];

// 日本時間でその日の 0:00 (unix 秒)
const dayStart = (now = Math.floor(Date.now() / 1000)) => Math.floor((now + JST) / DAY) * DAY - JST;

// その日の最初の「ハッピーニューイヤー」(元の投稿のみ。返信・リポスト・引用は対象外。0時より前は数えない)
async function findWinner(db, now) {
  const start = dayStart(now);
  const like = PHRASES.map(() => 'lower(p.body) LIKE ?').join(' OR ');
  return db.get(`SELECT p.id AS post_id, p.created_at, u.username, u.display_name, u.avatar_media_id, u.verified
    FROM posts p JOIN users u ON u.id = p.user_id
    WHERE u.is_active = 1 AND p.repost_of IS NULL AND p.reply_to IS NULL AND p.quote_of IS NULL
      AND p.created_at >= ? AND p.created_at < ? AND (${like})
    ORDER BY p.created_at, p.id LIMIT 1`, [start, start + DAY, ...PHRASES.map((s) => `%${s}%`)]);
}

const clock = (unix) => new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(new Date(unix * 1000));

function banner(v, winner) {
  if (!winner) {
    return `<div class="card newyear"><div class="ny-title">🎍 毎日0時のハッピーニューイヤー</div>
      <p class="hint">0時ぴったりに「ハッピーニューイヤー」と投稿しよう。今日の一番乗りはまだいません。</p></div>`;
  }
  return `<div class="card newyear"><div class="ny-title">🎍 今日のハッピーニューイヤー一番乗り</div>
    <a class="ny-winner" href="/posts/${winner.post_id}">${v.avatar(winner, 'small')}
      <span class="name">${v.esc(winner.display_name)}${v.check(winner)}</span>
      <span class="handle">@${v.esc(winner.username)}</span>
      <span class="handle">${clock(winner.created_at)}</span></a></div>`;
}

module.exports = { dayStart, findWinner, banner };
