// 毎日0時 (日本時間) のイベント: いちばん早く「ハッピーニューイヤー」と投稿した人を、その日1日ホームに表示する
const { canSee } = require('./visibility');
const JST = 9 * 3600;
const DAY = 86400;
const WINDOW = 10 * 3600; // 0:00〜9:59:59 だけ対象
const PHRASES = ['ハッピーニューイヤー', 'happy new year', 'ハッピーニュー イヤー'];

// 日本時間でその日の 0:00 (unix 秒)
const dayStart = (now = Math.floor(Date.now() / 1000)) => Math.floor((now + JST) / DAY) * DAY - JST;

// その日の最初の「ハッピーニューイヤー」(元の投稿のみ。返信・リポスト・引用は対象外。日本時間 0:00〜9:59 だけ数える)
// ミリ秒が無い昔の投稿は秒から求める
const MS = 'COALESCE(p.created_ms, p.created_at * 1000)';

async function findWinner(db, now) {
  const start = dayStart(now);
  const like = PHRASES.map(() => 'lower(COALESCE(p.orig_body, p.body)) LIKE ?').join(' OR '); // 編集前の本文で判定する
  return db.get(`SELECT p.id AS post_id, ${MS} AS ms, u.username, u.display_name, u.avatar_media_id, u.verified
    FROM posts p JOIN users u ON u.id = p.user_id
    WHERE u.is_active = 1 AND p.repost_of IS NULL AND p.reply_to IS NULL AND p.quote_of IS NULL
      AND ${MS} >= ? AND ${MS} < ? AND (${like})
    ORDER BY ${MS}, p.id LIMIT 1`, [start * 1000, (start + WINDOW) * 1000, ...PHRASES.map((s) => `%${s}%`)]);
}

// 今日の順位 (1人1回、その人のいちばん早い投稿)。見えない人 (ブロック・鍵アカウント) は除く
async function ranking(db, me, now = Math.floor(Date.now() / 1000), limit = 10) {
  const start = dayStart(now);
  const like = PHRASES.map((_, i) => `lower(COALESCE(p.orig_body, p.body)) LIKE :ph${i}`).join(' OR ');
  const args = { me, from: start * 1000, to: (start + WINDOW) * 1000, limit };
  PHRASES.forEach((x, i) => { args[`ph${i}`] = `%${x}%`; });
  return db.all(`SELECT * FROM (
      SELECT p.id AS post_id, ${MS} AS ms, u.username, u.display_name, u.avatar_media_id, u.verified,
        ROW_NUMBER() OVER (PARTITION BY p.user_id ORDER BY ${MS}, p.id) AS rn
      FROM posts p JOIN users u ON u.id = p.user_id
      WHERE u.is_active = 1 AND p.repost_of IS NULL AND p.reply_to IS NULL AND p.quote_of IS NULL
        AND ${MS} >= :from AND ${MS} < :to AND (${like}) AND ${canSee('p.user_id', { mute: false })}
    ) WHERE rn = 1 ORDER BY ms, post_id LIMIT :limit`, args);
}

const clock = (ms) => new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(new Date(ms)) + '.' + String(ms % 1000).padStart(3, '0');

function rankList(v, rank) {
  const first = rank[0].ms;
  return `<details class="ny-rank"><summary>順位を見る (${rank.length}人)</summary><ol>${rank.map((r, i) => `<li>
    <span class="ny-pos">${i + 1}</span>${v.avatar(r, 'tiny')}
    <a href="/posts/${r.post_id}" class="grow"><span class="name">${v.esc(r.display_name)}${v.check(r)}</span> <span class="handle">@${v.esc(r.username)}</span></a>
    <span class="handle">${clock(r.ms)}${i ? ` (+${((r.ms - first) / 1000).toFixed(3)}秒)` : ''}</span></li>`).join('')}</ol></details>`;
}

function banner(v, winner, now = Math.floor(Date.now() / 1000), rank = []) {
  const open = now - dayStart(now) < WINDOW;
  if (!winner) {
    return `<details class="card newyear"><summary class="ny-title">${v.icon('newyear')} 毎日0時のハッピーニューイヤー</summary>
      <p class="hint">${open ? '0時ぴったりに「ハッピーニューイヤー」と投稿しよう。今日の一番乗りはまだいません。' : '今日は一番乗りがいませんでした。明日の0時に挑戦しよう！ (受付は 0:00〜9:59)'}</p></details>`;
  }
  return `<details class="card newyear"><summary class="ny-title">${v.icon('newyear')} 今日のハッピーニューイヤー一番乗り</summary>
    <a class="ny-winner" href="/posts/${winner.post_id}">${v.avatar(winner, 'small')}
      <span class="name">${v.esc(winner.display_name)}${v.check(winner)}</span>
      <span class="handle">@${v.esc(winner.username)}</span>
      <span class="handle">${clock(winner.ms)}</span></a>
    ${rank.length > 1 ? rankList(v, rank) : ''}</details>`;
}

module.exports = { WINDOW, dayStart, findWinner, ranking, banner };
