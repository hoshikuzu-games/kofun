// 麻雀の判定: 和了・役・符・点数・シャンテン数。牌は 0..33 の番号 (0-8 萬子, 9-17 筒子, 18-26 索子, 27-30 東南西北, 31 白, 32 發, 33 中)
// 簡易ルール: チー・ポン・カンあり(食い下がりあり)・赤ドラなし・裏ドラなし・槍槓なし
const isHonor = (i) => i >= 27;
const isTerm = (i) => i >= 27 || i % 9 === 0 || i % 9 === 8;
const suitOf = (i) => (i < 9 ? 0 : i < 18 ? 1 : i < 27 ? 2 : 3);
const toCounts = (tiles) => { const c = Array(34).fill(0); for (const t of tiles) c[t]++; return c; };
const doraOf = (ind) => (ind < 27 ? (ind % 9 === 8 ? ind - 8 : ind + 1) : ind < 31 ? (ind === 30 ? 27 : ind + 1) : (ind === 33 ? 31 : ind + 1));
const NAMES = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const tileName = (t) => (t < 9 ? `${NAMES[t]}萬` : t < 18 ? `${t - 8}筒` : t < 27 ? `${t - 17}索` : ['東', '南', '西', '北', '白', '發', '中'][t - 27]);

function melds(c, i, acc, cb) {
  while (i < 34 && !c[i]) i++;
  if (i >= 34) { cb(acc); return; }
  if (c[i] >= 3) { c[i] -= 3; acc.push({ k: 't', t: i }); melds(c, i, acc, cb); acc.pop(); c[i] += 3; }
  if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; acc.push({ k: 's', t: i }); melds(c, i, acc, cb); acc.pop(); c[i]++; c[i + 1]++; c[i + 2]++; }
}
function decomps(c) {
  const out = [];
  for (let p = 0; p < 34; p++) if (c[p] >= 2) { c[p] -= 2; melds(c, 0, [], (m) => out.push({ pair: p, melds: m.slice() })); c[p] += 2; }
  return out;
}
const KOKU = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const isKokushi = (c) => KOKU.every((t) => c[t] >= 1) && KOKU.some((t) => c[t] === 2) && c.reduce((a, b) => a + b, 0) === 14;
const isChiitoi = (c) => c.filter((n) => n === 2).length === 7 && c.every((n) => n === 0 || n === 2);
const isWin = (c, nm = 0) => (!nm && (isKokushi(c) || isChiitoi(c))) || decomps(c).length > 0;
// nm = 鳴いた面子の数(鳴いていると、国士・七対子はできない)
const waits = (c13, nm = 0) => { const out = []; for (let t = 0; t < 34; t++) if (c13[t] < 4) { c13[t]++; if (isWin(c13, nm)) out.push(t); c13[t]--; } return out; };

function basicPoints(han, fu, yakuman) {
  if (yakuman) return 8000 * yakuman;
  if (han >= 13) return 8000; if (han >= 11) return 6000; if (han >= 8) return 4000; if (han >= 6) return 3000;
  return Math.min(fu * 2 ** (han + 2), 2000);
}
const up10 = (n) => Math.ceil(n / 10) * 10;
const up100 = (n) => Math.ceil(n / 100) * 100;

// 和了の評価。c13=手の中(鳴いていない牌)の枚数、win=あがり牌、
// ctx={tsumo,riichi,seat(自風),round(場風),dora:[ドラ牌...],melds:[{k:'s'|'t'|'k',t,open}],rinshan}  melds は鳴いた面子(s=順子 t=刻子 k=槓子)
function evaluate(c13, win, ctx) {
  const fm = ctx.melds || []; const menzen = fm.every((m) => !m.open);
  const c = c13.slice(); c[win]++;
  const full = c.slice();
  for (const m of fm) { if (m.k === 's') { full[m.t]++; full[m.t + 1]++; full[m.t + 2]++; } else full[m.t] += m.k === 'k' ? 4 : 3; }
  const doraN = (ctx.dora || []).reduce((a, d) => a + full[d], 0);
  const all = [...Array(34).keys()].filter((t) => full[t] > 0);
  const honors = all.some(isHonor); const suits = new Set(all.filter((t) => !isHonor(t)).map(suitOf));
  const tanyao = !all.some(isTerm);
  const hn = (closed, open) => (menzen ? closed : open);
  const common = [];
  if (ctx.riichi) common.push(['リーチ', 1]);
  if (ctx.tsumo && menzen) common.push(['門前ツモ', 1]);
  if (ctx.rinshan) common.push(['嶺上開花', 1]);
  if (tanyao) common.push(['タンヤオ', 1]);
  if (suits.size === 1 && !honors) common.push(['清一色', hn(6, 5)]); else if (suits.size === 1 && honors) common.push(['混一色', hn(3, 2)]);
  const finish = (yaku, fu, extraYakuman) => {
    const yakuman = (extraYakuman || 0);
    if (yakuman) return { yakuman, yaku: yaku.filter((y) => y[1] >= 13), han: 13 * yakuman, fu, basic: basicPoints(0, 0, yakuman), dora: 0 };
    const base = yaku.reduce((a, y) => a + y[1], 0); if (!base) return null;
    const han = base + doraN; const y2 = doraN ? [...yaku, ['ドラ', doraN]] : yaku;
    return { yakuman: 0, yaku: y2, han, fu, basic: basicPoints(han, fu, 0), dora: doraN };
  };
  if (!fm.length && isKokushi(c)) return { yakuman: 1, yaku: [['国士無双', 13]], han: 13, fu: 0, basic: 8000, dora: 0 };
  if (all.every(isHonor)) { // 字一色(七対子形・通常形)
    if ((!fm.length && isChiitoi(c)) || decomps(c).length) return { yakuman: 1, yaku: [['字一色', 13]], han: 13, fu: 0, basic: 8000, dora: 0 };
  }
  const cands = [];
  if (!fm.length && isChiitoi(c)) cands.push(finish([['七対子', 2], ...common], 25));
  for (const d of decomps(c)) {
    const ms = [...fm.map((m) => ({ k: m.k === 's' ? 's' : 't', t: m.t, open: !!m.open, kan: m.k === 'k' })), ...d.melds.map((m) => ({ ...m, open: false, kan: false }))];
    const opts = [];
    if (d.pair === win) opts.push({ wait: 'tanki' });
    ms.forEach((m, i) => {
      if (i < fm.length) return;
      if (m.k === 't' && m.t === win) opts.push({ wait: 'shanpon', i });
      if (m.k === 's' && win >= m.t && win <= m.t + 2) { const pos = win - m.t; opts.push({ wait: pos === 1 ? 'kanchan' : (pos === 0 && m.t % 9 === 6) || (pos === 2 && m.t % 9 === 0) ? 'penchan' : 'ryanmen', i }); }
    });
    const seen = new Set();
    for (const o of opts) {
      const key = `${o.wait}`; if (seen.has(key + (o.i ?? ''))) continue; seen.add(key + (o.i ?? ''));
      const tri = ms.filter((m) => m.k === 't'); const seq = ms.filter((m) => m.k === 's');
      const ronOpen = (m) => o.wait === 'shanpon' && !ctx.tsumo && m === ms[o.i];
      const closedTri = tri.filter((m) => !m.open && !ronOpen(m));
      const yaku = [...common];
      const dragons = [31, 32, 33];
      const pairIsYaku = dragons.includes(d.pair) || d.pair === ctx.round || d.pair === ctx.seat;
      const pinfu = menzen && !tri.length && !pairIsYaku && o.wait === 'ryanmen';
      if (pinfu) yaku.push(['平和', 1]);
      // 一盃口・二盃口(門前のみ)
      const sk = {}; for (const m of seq) sk[m.t] = (sk[m.t] || 0) + 1;
      if (menzen) { const pe = Object.values(sk).reduce((a, n) => a + Math.floor(n / 2), 0); if (pe >= 2) yaku.push(['二盃口', 3]); else if (pe === 1) yaku.push(['一盃口', 1]); }
      for (const m of tri) { if (dragons.includes(m.t)) yaku.push([`役牌 ${tileName(m.t)}`, 1]); if (m.t === ctx.round) yaku.push(['場風', 1]); if (m.t === ctx.seat) yaku.push(['自風', 1]); }
      if ([0, 1, 2, 3, 4, 5, 6].some((n) => [0, 9, 18].every((b) => sk[b + n]))) yaku.push(['三色同順', hn(2, 1)]);
      if ([0, 9, 18].some((b) => [0, 3, 6].every((n) => sk[b + n]))) yaku.push(['一気通貫', hn(2, 1)]);
      if (tri.length === 4) yaku.push(['対々和', 2]);
      if (closedTri.length >= 3 && tri.length >= 3) yaku.push(['三暗刻', 2]);
      if (ms.filter((m) => m.kan).length === 3) yaku.push(['三槓子', 2]);
      if (dragons.filter((t) => tri.some((m) => m.t === t)).length === 2 && dragons.includes(d.pair)) yaku.push(['小三元', 2]);
      const grp = [...ms.map((m) => (m.k === 's' ? [m.t, m.t + 2] : [m.t])), [d.pair]];
      if (grp.every((g) => g.some(isTerm)) && seq.length) yaku.push(honors ? ['混全帯么九', hn(2, 1)] : ['純全帯么九', hn(3, 2)]);
      let ym = 0; const yy = [];
      if (dragons.every((t) => tri.some((m) => m.t === t))) { ym++; yy.push(['大三元', 13]); }
      if (closedTri.length === 4 && tri.length === 4) { ym++; yy.push(['四暗刻', 13]); }
      if (ms.filter((m) => m.kan).length === 4) { ym++; yy.push(['四槓子', 13]); }
      // 符
      let fu;
      if (pinfu) fu = ctx.tsumo ? 20 : 30;
      else {
        fu = 20 + (ctx.tsumo ? 2 : menzen ? 10 : 0);
        if (dragons.includes(d.pair)) fu += 2; if (d.pair === ctx.round) fu += 2; if (d.pair === ctx.seat) fu += 2;
        if (o.wait === 'kanchan' || o.wait === 'penchan' || o.wait === 'tanki') fu += 2;
        for (const m of tri) { let f = isTerm(m.t) ? 8 : 4; if (m.open || ronOpen(m)) f /= 2; if (m.kan) f *= 4; fu += f; }
        fu = up10(fu);
        if (fu < 30 && !ctx.tsumo) fu = 30;
      }
      cands.push(ym ? { yakuman: ym, yaku: yy, han: 13 * ym, fu, basic: 8000 * ym, dora: 0 } : finish(yaku, fu));
    }
  }
  const ok = cands.filter(Boolean);
  if (!ok.length) return null;
  ok.sort((a, b) => b.basic - a.basic || b.han - a.han);
  return ok[0];
}

// ---- シャンテン数(あと何枚で聴牌か。-1 はあがり) ----
function shRegular(c, nm = 0) {
  let best = 8 - nm * 2; const cc = c.slice();
  const go = (i, m, t, p) => {
    while (i < 34 && !cc[i]) i++;
    if (i >= 34) { let tt = t; if (m + nm + tt > 4) tt = 4 - m - nm; const v = 8 - (m + nm) * 2 - tt - p; if (v < best) best = v; return; }
    if (cc[i] >= 3) { cc[i] -= 3; go(i, m + 1, t, p); cc[i] += 3; }
    if (i < 27 && i % 9 <= 6 && cc[i + 1] && cc[i + 2]) { cc[i]--; cc[i + 1]--; cc[i + 2]--; go(i, m + 1, t, p); cc[i]++; cc[i + 1]++; cc[i + 2]++; }
    if (cc[i] >= 2 && !p) { cc[i] -= 2; go(i, m, t, 1); cc[i] += 2; }
    if (cc[i] >= 2) { cc[i] -= 2; go(i, m, t + 1, p); cc[i] += 2; }
    if (i < 27 && i % 9 <= 7 && cc[i + 1]) { cc[i]--; cc[i + 1]--; go(i, m, t + 1, p); cc[i]++; cc[i + 1]++; }
    if (i < 27 && i % 9 <= 6 && cc[i + 2]) { cc[i]--; cc[i + 2]--; go(i, m, t + 1, p); cc[i]++; cc[i + 2]++; }
    cc[i]--; go(i, m, t, p); cc[i]++;
  };
  go(0, 0, 0, 0); return best;
}
const shChiitoi = (c) => { const pairs = c.filter((n) => n >= 2).length; const kinds = c.filter((n) => n >= 1).length; return 6 - pairs + (kinds < 7 ? 7 - kinds : 0); };
const shKokushi = (c) => { const kinds = KOKU.filter((t) => c[t] >= 1).length; return 13 - kinds - (KOKU.some((t) => c[t] >= 2) ? 1 : 0); };
const shanten = (c, nm = 0) => (nm ? shRegular(c, nm) : Math.min(shRegular(c), shChiitoi(c), shKokushi(c)));

// 支払い。ron: loser が払う。tsumo: 全員が払う。戻り値は各席の増減
function settle({ winner, loser, tsumo, dealer, basic, honba, sticks }) {
  const d = [0, 0, 0, 0]; const isDealer = winner === dealer;
  if (tsumo) {
    for (let s = 0; s < 4; s++) { if (s === winner) continue; const pay = up100(basic * (isDealer || s === dealer ? 2 : 1)) + 100 * honba; d[s] -= pay; d[winner] += pay; }
  } else { const pay = up100(basic * (isDealer ? 6 : 4)) + 300 * honba; d[loser] -= pay; d[winner] += pay; }
  d[winner] += sticks * 1000;
  return d;
}
module.exports = { isHonor, isTerm, suitOf, toCounts, doraOf, tileName, decomps, isWin, isKokushi, isChiitoi, waits, evaluate, shanten, settle, basicPoints, up100 };
