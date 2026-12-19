// 荒らし対策: 短時間に同じ操作を繰り返す人を止める (メモリ上の窓方式)
function createLimiter(now = () => Date.now()) {
  const hits = new Map(); // key -> [時刻...]
  let lastSweep = 0;
  return {
    // key の操作が、win ミリ秒のあいだに limit 回を超えたら true
    hit(key, limit, win) {
      const t = now();
      if (t - lastSweep > 60_000) { lastSweep = t; for (const [k, v] of hits) if (!v.length || t - v[v.length - 1] > 3600_000) hits.delete(k); }
      const arr = (hits.get(key) || []).filter((x) => t - x < win);
      arr.push(t); hits.set(key, arr);
      return arr.length > limit;
    },
    reset: () => hits.clear(),
  };
}

// 操作ごとの上限。[メソッド, パス, 回数, 秒数, 言い方]
const RULES = [
  ['POST', /^\/posts$/, 10, 60, '投稿'],
  ['POST', /^\/posts\/\d+\/(edit|vote)$/, 20, 60, '操作'],
  ['POST', /^\/posts\/\d+\/react$/, 60, 60, 'リアクション'],
  ['POST', /^\/messages\/[^/]+$/, 30, 60, 'メッセージ'],
  ['POST', /^\/u\/[^/]+\/(follow|block|mute|alerts)$/, 30, 60, 'フォロー・ブロックなど'],
  ['POST', /^\/(shogi|games|games\/mahjong|games\/yacht|games\/mawashi|games\/puyo\/rooms|draw|spaces|channels)$/, 8, 600, '部屋づくり'],
  ['POST', /^\/report$/, 10, 3600, '通報'],
  ['POST', /^\/accounts\/link$/, 8, 600, 'アカウントの追加'],
  ['POST', /^\/posts\/\d+\/translate$/, 20, 60, '翻訳'],
  ['POST', /^\/settings\/(username|profile|password)$/, 10, 600, '設定の変更'],
];
// 高い頻度で届くのが普通なので、全体の上限には数えないもの
const EXEMPT = /^\/(spaces\/[^/]+\/(signal|action)|draw\/[^/]+\/(stroke|action)|media\/video|push|channels\/[^/]+\/(messages|read)|shogi\/[^/]+\/(move|action)|games\/(r|mahjong|puyo\/r|yacht\/r|mawashi\/r)\/[^/]+\/(move|action|msg)|session-check)/;

function middleware(limiter, onBlock) {
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || !req.me) return next();
    const who = `u${req.me.id}`;
    for (const [m, re, limit, sec, label] of RULES) {
      if (req.method === m && re.test(req.path) && limiter.hit(`${who}:${re}`, limit, sec * 1000)) return onBlock(req, res, `${label}が多すぎます。しばらくしてからにしてください。`);
    }
    if (!EXEMPT.test(req.path) && limiter.hit(`${who}:all`, 150, 60_000)) return onBlock(req, res, '操作が多すぎます。少し待ってからにしてください。');
    next();
  };
}
module.exports = { createLimiter, middleware, RULES };
