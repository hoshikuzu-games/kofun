// ハッピーニューイヤーの通知: 0時の5分前から1分ごとに知らせ、0時ちょうどに「時間です！」を送る
const JST = 9 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
const GRACE = 20_000; // 予定の時刻からこれ以上遅れたら送らない(眠っていたサーバーが起きた直後に古い知らせを出さない)

// いまの時刻が、どの知らせの時刻か。なければ null
function dueKey(nowMs) {
  const sod = (nowMs + JST) % DAY; // 日本時間の0時からの経過ミリ秒
  const day = Math.floor((nowMs + JST) / DAY);
  if (sod < GRACE) return { key: `${day}-0`, left: 0 };
  for (let left = 5; left >= 1; left--) {
    const at = DAY - left * 60_000; // 23:55, 23:56, ...
    if (sod >= at && sod < at + GRACE) return { key: `${day}-${left}`, left };
  }
  return null;
}

const messageFor = (left) => (left === 0
  ? { title: 'ハッピーニューイヤーの時間です！', body: '0時になりました。「ハッピーニューイヤー」と投稿しよう', url: '/', tag: 'newyear-go' }
  : { title: `ハッピーニューイヤーまであと${left}分`, body: '0時ぴったりに「ハッピーニューイヤー」と投稿しよう', url: '/', tag: 'newyear-count' });

function createNewYearNotifier({ db, pusher }) {
  let last = null;
  async function tick(nowMs = Date.now()) {
    const due = dueKey(nowMs);
    if (!due || due.key === last) return false;
    last = due.key;
    const users = await db.all(`SELECT DISTINCT s.user_id AS id FROM push_subscriptions s JOIN users u ON u.id = s.user_id WHERE u.is_active = 1`);
    if (users.length) pusher.toUsers(users.map((u) => u.id), messageFor(due.left));
    return true;
  }
  return { tick, start() { const t = setInterval(() => tick().catch((e) => console.error(e)), 1000); t.unref?.(); return t; } };
}

module.exports = { createNewYearNotifier, dueKey };
