// ミルズ (ナイン・メンズ・モリス)。9個ずつ置いてから動かし、3つ並べたら(ミル)相手の石を1つ取れる。2つ以下か動けなくなったら負け。残り3つなら、好きな場所へ飛べる。
// 盤は7×7の格子に24点。セル: -1=点なし 0=空 1=先手 2=後手
const lines = []; const pts = [];
for (const r of [0, 1, 2]) {
  const a = r; const b = 6 - r;
  pts.push([a, a], [3, a], [b, a], [a, 3], [b, 3], [a, b], [3, b], [b, b]);
  lines.push([[a, a], [3, a], [b, a]], [[a, b], [3, b], [b, b]], [[a, a], [a, 3], [a, b]], [[b, a], [b, 3], [b, b]]);
}
lines.push([[3, 0], [3, 1], [3, 2]], [[3, 4], [3, 5], [3, 6]], [[0, 3], [1, 3], [2, 3]], [[4, 3], [5, 3], [6, 3]]);
const adj = new Map(); const K = (x, y) => y * 7 + x;
for (const p of pts) adj.set(K(...p), []);
for (const l of lines) for (let i = 0; i < 2; i++) { adj.get(K(...l[i])).push(l[i + 1]); adj.get(K(...l[i + 1])).push(l[i]); }
const init = () => { const board = Array.from({ length: 7 }, () => Array(7).fill(-1)); for (const [x, y] of pts) board[y][x] = 0; return { board, turn: 0, hand: [9, 9], remove: false, last: null, count: 0 }; };
const stones = (board, o) => { let n = 0; for (const [x, y] of pts) if (board[y][x] === o + 1) n++; return n; };
const inMill = (board, x, y) => { const c = board[y][x]; return c > 0 && lines.some((l) => l.some(([a, b]) => a === x && b === y) && l.every(([a, b]) => board[b][a] === c)); };
function gen(s) {
  const me = s.turn + 1; const out = [];
  if (s.remove) {
    const mine = pts.filter(([x, y]) => s.board[y][x] === 3 - me);
    const free = mine.filter(([x, y]) => !inMill(s.board, x, y));
    return (free.length ? free : mine).map((t) => ({ t }));
  }
  if (s.hand[s.turn] > 0) { for (const [x, y] of pts) if (!s.board[y][x]) out.push({ t: [x, y] }); return out; }
  const fly = stones(s.board, s.turn) === 3;
  for (const [x, y] of pts) {
    if (s.board[y][x] !== me) continue;
    if (fly) { for (const [a, b] of pts) if (!s.board[b][a]) out.push({ f: [x, y], t: [a, b] }); } else for (const [a, b] of adj.get(K(x, y))) if (!s.board[b][a]) out.push({ f: [x, y], t: [a, b] });
  }
  return out;
}
function result(s) {
  if (s.count >= 300) return { winner: null, reason: 'draw' };
  if (!s.remove) {
    const o = s.turn;
    if (stones(s.board, o) + s.hand[o] < 3) return { winner: 1 - o, reason: 'few' };
    if (!gen(s).length) return { winner: 1 - o, reason: 'nomove' };
  }
  return null;
}
const moves = (s) => (result(s) ? [] : gen(s));
function apply(s, m) {
  const me = s.turn + 1; const board = s.board.map((r) => r.slice()); const hand = s.hand.slice();
  const [x, y] = m.t;
  if (s.remove) { board[y][x] = 0; return { board, turn: 1 - s.turn, hand, remove: false, last: { t: m.t }, count: s.count + 1 }; }
  if (m.f) board[m.f[1]][m.f[0]] = 0; else hand[s.turn]--;
  board[y][x] = me;
  const mill = inMill(board, x, y);
  return { board, turn: mill ? s.turn : 1 - s.turn, hand, remove: mill, last: m.f ? { f: m.f, t: m.t } : { t: m.t }, count: s.count + 1 };
}
const potential = (board, c) => lines.filter((l) => l.filter(([a, b]) => board[b][a] === c).length === 2 && l.some(([a, b]) => board[b][a] === 0)).length;
function cpu(s, level) {
  const list = gen(s);
  if (level <= 1) return list[Math.floor(Math.random() * list.length)];
  const me = s.turn;
  const ev = (st) => { const tot = (o) => stones(st.board, o) + st.hand[o]; return (tot(me) - tot(1 - me)) * 10 + (potential(st.board, me + 1) - potential(st.board, 2 - me)) * 2; };
  const search = (st, depth, alpha, beta) => {
    const r = result(st);
    if (r) return r.winner == null ? 0 : r.winner === me ? 10000 + depth : -10000 - depth;
    if (depth === 0) return ev(st);
    const maxing = st.turn === me; let best = maxing ? -Infinity : Infinity;
    for (const m of gen(st)) {
      const v = search(apply(st, m), depth - 1, alpha, beta);
      if (maxing) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
      if (beta <= alpha) break;
    }
    return best;
  };
  const depth = level === 2 ? 1 : 3;
  let best = list[0]; let bv = -Infinity;
  for (const m of list) { const v = search(apply(s, m), depth - 1, -Infinity, Infinity) + Math.random() * 1.5; if (v > bv) { bv = v; best = m; } }
  return best;
}
module.exports = { id: 'mills', name: 'ミルズ', desc: '石を3つ並べると、相手の石を1つ取れる。欧州で昔から遊ばれている、ナイン・メンズ・モリス。', cols: 7, rows: 7, init, moves, apply, result, cpu };
