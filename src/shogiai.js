// 将棋のCPU。駒の価値で評価する浅い読み。level 1=入門(ほぼでたらめ) 2=初級(1手読み+大きなゆらぎ) 3=中級(2手) 4=上級(4手、時間制限つき)
const shogi = require('./shogi');

const VAL = { P: 100, L: 300, N: 400, S: 500, G: 600, B: 850, R: 1000, K: 0, '+P': 600, '+L': 600, '+N': 600, '+S': 600, '+B': 1050, '+R': 1250 };
const MATE = 1_000_000;

// 手番 o から見た評価値
function evaluate(g, o) {
  let s = 0;
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const p = g.board[y][x];
    if (!p) continue;
    // 前に進んだ駒を少し高く評価して、動かない指し方を避ける
    const adv = p.t === 'K' || p.t === 'G' ? 0 : (p.o === 0 ? 8 - y : y) * 2;
    s += (p.o === o ? 1 : -1) * (VAL[p.t] + adv);
  }
  for (const [k, n] of Object.entries(g.hands[o])) s += VAL[k] * n * 1.1;
  for (const [k, n] of Object.entries(g.hands[1 - o])) s -= VAL[k] * n * 1.1;
  return s;
}

// p===1(成/不成を選べる)は両方、p===2 は成りだけにして、取る手を先に並べる
function candidates(g) {
  const out = [];
  for (const m of shogi.legalMoves(g)) {
    if (m.p === 1) { out.push({ ...m, p: 1 }); out.push({ ...m, p: 0 }); } else out.push({ ...m, p: m.p === 2 ? 1 : 0 });
  }
  const gain = (m) => {
    const cap = g.board[m.t[1]][m.t[0]];
    return (cap ? VAL[cap.t] * 10 - (m.f ? VAL[g.board[m.f[1]][m.f[0]].t] : 0) : 0) + (m.p ? 50 : 0);
  };
  return out.sort((a, b) => gain(b) - gain(a));
}

function search(g, depth, alpha, beta, ply, deadline) {
  if (Date.now() > deadline) throw new Error('timeout');
  const me = g.turn;
  if (depth === 0) return evaluate(g, me);
  const ms = candidates(g);
  if (!ms.length) return -MATE + ply; // 詰まされた
  let best = -Infinity;
  for (const m of ms) {
    const v = -search(shogi.play(g, m), depth - 1, -beta, -alpha, ply + 1, deadline);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function pickMove(g, level = 2, { budgetMs = 1200, rnd = Math.random } = {}) {
  const ms = candidates(g);
  if (!ms.length) return null;
  const maxDepth = level >= 4 ? 4 : level === 3 ? 2 : 1;
  const noiseAmp = level === 1 ? 900 : level === 2 ? 300 : 0;
  const deadline = Date.now() + budgetMs;
  let best = ms[0];
  let order = ms.map((m) => ({ m, v: 0 }));
  for (let depth = 1; depth <= maxDepth; depth++) {
    const scored = [];
    try {
      let alpha = -Infinity;
      for (const { m } of order) {
        const noise = (rnd() - 0.5) * noiseAmp;
        const v = -search(shogi.play(g, m), depth - 1, -Infinity, -alpha, 1, deadline) + noise;
        scored.push({ m, v });
        if (v > alpha) alpha = v;
      }
    } catch { break; } // 時間切れ: ひとつ前の深さの結果を使う
    scored.sort((a, b) => b.v - a.v);
    best = scored[0].m;
    order = scored;
    if (scored[0].v > MATE / 2) break; // 詰みが見えた
  }
  return { f: best.f, d: best.d, t: best.t, p: best.p ? 1 : 0 };
}

module.exports = { pickMove, evaluate };
