// 中将棋のCPU。駒の価値で評価する浅い読み。level 1=入門(ほぼでたらめ) 2=初級(1手読み+ゆらぎ) 3=中級(2手) 4=上級(2手+時間制限つきの深め)
const chu = require('./chushogi');

const { VALUE, PROMO } = chu;
const N = chu.N;
const MATE = 1_000_000;

function evaluate(g, o) {
  let s = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const p = g.board[y][x];
    if (!p) continue;
    const adv = p.t === 'K' || p.t === 'PR' || p.t === 'LN' ? 0 : (p.o === 0 ? N - 1 - y : y) * 2; // 前に進んだ駒を少し高く
    s += (p.o === o ? 1 : -1) * (VALUE[p.t] + adv);
  }
  return s;
}

// 1つ先まで、合法性は細かく見ない(獅子の制限などは無視)。取る手を先に並べる
function pseudo(g) {
  const o = g.turn; const out = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const p = g.board[y][x];
    if (!p || p.o !== o) continue;
    for (const m of chu.pieceMoves(g.board, x, y)) {
      const base = { f: [x, y], t: m.t, ...(m.v ? { v: m.v } : {}) };
      const cap = (m.v ? g.board[m.v[1]][m.v[0]] : null) || g.board[m.t[1]][m.t[0]];
      const second = m.v ? g.board[m.t[1]][m.t[0]] : null;
      const gain = (cap ? VALUE[cap.t] * 10 : 0) + (second ? VALUE[second.t] * 10 : 0) - (cap ? VALUE[p.t] : 0);
      out.push({ ...base, p: 0, gain });
    }
  }
  return out.sort((a, b) => b.gain - a.gain);
}

// 成れる手は、成る場合も候補にする (合法手のほうから p:1 を拾う)
function withPromos(g, legal) {
  const out = [];
  for (const m of legal) {
    const gain = (g.board[m.t[1]][m.t[0]] ? VALUE[g.board[m.t[1]][m.t[0]].t] * 10 : 0) + (m.v && g.board[m.v[1]][m.v[0]] ? VALUE[g.board[m.v[1]][m.v[0]].t] * 10 : 0);
    out.push({ ...m, p: 0, gain });
    if (m.p === 1) out.push({ ...m, p: 1, gain: gain + 80 });
  }
  return out.sort((a, b) => b.gain - a.gain);
}

const hasRoyal = (g, o) => chu.royals(g.board, o).length > 0;

function search(g, depth, alpha, beta, ply, deadline) {
  if (Date.now() > deadline) throw new Error('timeout');
  const me = g.turn;
  if (!hasRoyal(g, me)) return -MATE + ply;
  if (!hasRoyal(g, 1 - me)) return MATE - ply;
  if (depth === 0) return evaluate(g, me);
  const ms = pseudo(g).slice(0, 60);
  let best = -Infinity;
  for (const m of ms) {
    const p = g.board[m.f[1]][m.f[0]];
    const promo = !p.pr && PROMO[p.t] && (m.t[1] <= 3 ? me === 0 : m.t[1] >= 8) && (g.board[m.t[1]][m.t[0]] || (me === 0 ? m.f[1] > 3 : m.f[1] < 8)) ? 1 : 0;
    const v = -search(chu.play(g, { ...m, p: promo }), depth - 1, -beta, -alpha, ply + 1, deadline);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function pickMove(g, level) {
  const legal = chu.legalMoves(g);
  if (!legal.length) return null;
  const cands = withPromos(g, legal);
  const noise = { 1: 900, 2: 300, 3: 60, 4: 0 }[level] ?? 300;
  const depth = { 1: 0, 2: 0, 3: 1, 4: 2 }[level] ?? 0; // ここから先の読みの深さ (自分の手を除く)
  const deadline = Date.now() + (level === 4 ? 1800 : 900);
  let best = null; let bestV = -Infinity;
  for (const m of cands.slice(0, level === 4 ? 40 : 60)) {
    let v;
    try { v = -search(chu.play(g, m), depth, -Infinity, Infinity, 1, deadline); } catch { break; }
    v += (Math.random() - 0.5) * 2 * noise;
    if (v > bestV) { bestV = v; best = m; }
  }
  const m = best || cands[0];
  return { f: m.f, t: m.t, ...(m.v ? { v: m.v } : {}), p: m.p };
}

module.exports = { pickMove };
