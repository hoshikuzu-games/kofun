// 古墳ワールド: 古墳ポイント(KP)・レベル・はにわの収集・毎日の発掘
const LEVELS = [0, 20, 60, 120, 200, 320, 480, 700, 1000, 1400]; // レベルNに必要な最小KP (index+1 = レベル)
const MAX_LEVEL = LEVELS.length;
// [1回で入るKP, 1日の上限]  連打で稼げないように、種類ごとに上限を付ける
const CAPS = { post: [3, 15], react: [1, 20], login: [2, 7], game: [5, 20], win: [5, 15], dig: [2, 2], daily: [10, 10] };

const level = (kp) => { let l = 1; for (let i = 0; i < LEVELS.length; i++) if (kp >= LEVELS[i]) l = i + 1; return l; };
const progress = (kp) => {
  const l = level(kp); if (l >= MAX_LEVEL) return { level: l, into: 0, need: 0, ratio: 1, next: null };
  const a = LEVELS[l - 1]; const b = LEVELS[l];
  return { level: l, into: kp - a, need: b - a, ratio: (kp - a) / (b - a), next: b };
};
const slots = (lv) => lv + 2; // 古墳に並べられるはにわの数

// 日付は日本時間で切り替える
const jstDay = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const yesterday = (day) => new Date(Date.parse(`${day}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
const msToMidnight = (now = Date.now()) => { const j = new Date(now + 9 * 3600_000); return 86400_000 - ((j.getUTCHours() * 60 + j.getUTCMinutes()) * 60 + j.getUTCSeconds()) * 1000 - j.getUTCMilliseconds(); };

// はにわ・宝物 (rarity: 1=よくある 2=ふつう 3=めずらしい 4=伝説)
const ITEMS = [
  { key: 'entou', name: '円筒はにわ', rarity: 1, text: '古墳をぐるっと囲んでいた、いちばん基本のはにわ。' },
  { key: 'ie', name: '家形はにわ', rarity: 1, text: '当時の家のかたちをうつした、小さな家。' },
  { key: 'tate', name: '盾形はにわ', rarity: 1, text: '古墳を守る大きな盾。' },
  { key: 'tori', name: '鳥形はにわ', rarity: 2, text: '魂を運ぶと信じられた水鳥。' },
  { key: 'inu', name: '犬形はにわ', rarity: 2, text: '猟に連れて行かれた、りりしい犬。' },
  { key: 'heishi', name: '武人はにわ', rarity: 2, text: 'よろいをまとった、頼もしい番人。' },
  { key: 'uma', name: '馬形はにわ', rarity: 3, text: '飾り馬。むかしの人の自慢の相棒。' },
  { key: 'miko', name: '巫女はにわ', rarity: 3, text: '祈りをささげる、やさしい巫女。' },
  { key: 'odori', name: '踊るはにわ', rarity: 3, text: '腕をあげて、いまにも踊りだしそう。' },
  { key: 'rikishi', name: '力士はにわ', rarity: 3, text: 'どっしりした体の力持ち。' },
  { key: 'kin', name: '金のはにわ', rarity: 4, text: 'ぴかぴかに輝く、伝説のはにわ。' },
  { key: 'magatama', name: '翡翠の勾玉', rarity: 4, text: '深い緑にきらめく、古代の宝物。' },
];
const WEIGHTS = { 1: 55, 2: 28, 3: 14, 4: 3 };
const RARITY = { 1: 'よくある', 2: 'ふつう', 3: 'めずらしい', 4: '伝説' };
const itemOf = (key) => ITEMS.find((i) => i.key === key);

// 飾りの解放レベル (キー: 'deco.gold' など)。一覧にないものは最初から使える
const UNLOCK = {
  'deco.sakura': 2, 'deco.gold': 3, 'deco.ocean': 4, 'deco.flame': 5, 'deco.aurora': 6, 'deco.neon': 7,
  'deco.pearl': 2, 'deco.chain': 2, 'deco.wood': 3, 'deco.maple': 3, 'deco.laurel': 4, 'deco.magatama': 4, 'deco.ice': 5, 'deco.mirror': 5,
  'deco.butterfly': 6, 'deco.gems': 6, 'deco.thunder': 7, 'deco.planet': 7, 'deco.halo': 8, 'deco.diamond': 9, 'deco.crown': 10,
  'fx.stars': 2, 'fx.snow': 3, 'fx.petals': 4, 'fx.fireflies': 5, 'fx.bubbles': 6,
  'fx.clouds': 3, 'fx.maple': 4, 'fx.rain': 5, 'fx.lanterns': 6, 'fx.sparkle': 7, 'fx.aurora': 8, 'fx.fireworks': 9,
  'frame.double': 3, 'frame.gold': 4, 'frame.dots': 5, 'frame.neon': 6,
  'plate.sunset': 2, 'plate.ocean': 3, 'plate.sakura': 4, 'plate.night': 5,
  'plate.wood': 2, 'plate.copper': 3, 'plate.silver': 4, 'plate.marble': 5, 'plate.carbon': 5, 'plate.hisui': 6, 'plate.lacquer': 7, 'plate.neon': 7, 'plate.crystal': 8, 'plate.gold': 9,
};
const unlockLevel = (kind, key) => UNLOCK[`${kind}.${key}`] || 1;

function create(db, random = Math.random) {
  // KP を足す。1日の上限までしか入らない。実際に入った量を返す
  async function award(userId, kind, pts) {
    const [each, cap] = CAPS[kind] || [0, 0]; const give0 = pts ?? each; if (!give0) return 0;
    const day = jstDay();
    const used = (await db.get('SELECT COALESCE(SUM(pts), 0) AS n FROM kofun_log WHERE user_id = ? AND kind = ? AND day = ?', [userId, kind, day])).n;
    const give = Math.min(give0, cap - used); if (give <= 0) return 0;
    await db.batch([['INSERT INTO kofun_log (user_id, kind, pts, day) VALUES (?, ?, ?, ?)', [userId, kind, give, day]], ['UPDATE users SET kp = kp + ? WHERE id = ?', [give, userId]]]);
    return give;
  }
  // 1日1回: ログインボーナス (連続日数ぶん増える)
  const seen = new Map();
  async function touch(user) {
    const day = jstDay(); if (seen.get(user.id) === day) return null; seen.set(user.id, day); if (seen.size > 5000) seen.clear();
    if (user.kofun_day === day) return null;
    const streak = user.kofun_day === yesterday(day) ? (user.streak || 0) + 1 : 1;
    await db.run('UPDATE users SET kofun_day = ?, streak = ? WHERE id = ?', [day, streak, user.id]);
    const got = await award(user.id, 'login', 2 + Math.min(streak - 1, 5));
    return { streak, got };
  }
  const pick = () => {
    let total = 0; for (const i of ITEMS) total += WEIGHTS[i.rarity];
    let r = random() * total; for (const i of ITEMS) { r -= WEIGHTS[i.rarity]; if (r < 0) return i; }
    return ITEMS[0];
  };
  // 毎日の発掘。はじめては必ず円筒はにわ。7日連続のごほうびは「めずらしい」以上
  async function dig(user) {
    const day = jstDay(); if (user.dig_day === day) return { error: 'done' };
    const owned = (await db.get('SELECT COALESCE(SUM(qty), 0) AS n FROM haniwa_owned WHERE user_id = ?', [user.id])).n;
    let item = owned === 0 ? itemOf('entou') : pick();
    if (owned && (user.streak || 0) > 0 && user.streak % 7 === 0 && item.rarity < 3) { const hi = ITEMS.filter((i) => i.rarity >= 3); item = hi[Math.floor(random() * hi.length)]; }
    const claimed = await db.run('UPDATE users SET dig_day = ? WHERE id = ? AND (dig_day IS NULL OR dig_day <> ?)', [day, user.id, day]);
    if (!claimed.changes) return { error: 'done' };
    await db.run(`INSERT INTO haniwa_owned (user_id, item, qty) VALUES (?, ?, 1) ON CONFLICT (user_id, item) DO UPDATE SET qty = qty + 1`, [user.id, item.key]);
    const got = await award(user.id, 'dig');
    return { item, got, isNew: !(await db.get('SELECT 1 AS x FROM haniwa_owned WHERE user_id = ? AND item = ? AND qty > 1', [user.id, item.key])) };
  }
  const owned = async (userId) => Object.fromEntries((await db.all('SELECT item, qty FROM haniwa_owned WHERE user_id = ?', [userId])).map((r) => [r.item, r.qty]));
  const placedOf = (u) => { try { const a = JSON.parse(u.placed || '[]'); return Array.isArray(a) ? a.filter((k) => itemOf(k)) : []; } catch { return []; } };
  async function place(user, key, on) {
    const have = await owned(user.id); if (!have[key]) return { error: 'not-owned' };
    const cur = placedOf(user); const lv = level(user.kp || 0);
    if (on) {
      const n = cur.filter((k) => k === key).length;
      if (cur.length >= slots(lv)) return { error: 'full' };
      if (n >= have[key]) return { error: 'no-more' };
      cur.push(key);
    } else { const i = cur.lastIndexOf(key); if (i >= 0) cur.splice(i, 1); }
    await db.run('UPDATE users SET placed = ? WHERE id = ?', [JSON.stringify(cur), user.id]);
    return { placed: cur };
  }
  return { award, touch, dig, owned, place, placedOf };
}
module.exports = { create, level, progress, slots, jstDay, msToMidnight, ITEMS, itemOf, RARITY, LEVELS, MAX_LEVEL, CAPS, unlockLevel, UNLOCK };
