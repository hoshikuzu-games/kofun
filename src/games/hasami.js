// ハサミ将棋 (9×9)。駒は縦横に好きなだけ進める。相手の駒を2つの自駒で挟むと取れる。相手を残り1枚にしたら勝ち。セル: 0=空 1=先手 2=後手
const N = 9;
const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const inb = (x, y) => x >= 0 && x < N && y >= 0 && y < N;
const init = () => {
  const board = Array.from({ length: N }, () => Array(N).fill(0));
  for (let x = 0; x < N; x++) { board[0][x] = 2; board[1][x] = 2; board[N - 1][x] = 1; board[N - 2][x] = 1; }
  return { board, turn: 0, last: null, count: 0 };
};
const gen = (s) => {
  const me = s.turn + 1; const out = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (s.board[y][x] !== me) continue;
    for (const [dx, dy] of dirs) for (let k = 1; ; k++) { const a = x + dx * k; const b = y + dy * k; if (!inb(a, b) || s.board[b][a]) break; out.push({ f: [x, y], t: [a, b] }); }
  }
  return out;
};
const counts = (board) => { let a = 0; let b = 0; for (const r of board) for (const c of r) { if (c === 1) a++; else if (c === 2) b++; } return [a, b]; };
function result(s) {
  const [a, b] = counts(s.board);
  if (b <= 1) return { winner: 0, reason: 'capture' };
  if (a <= 1) return { winner: 1, reason: 'capture' };
  if (s.count >= 300) return { winner: null, reason: 'draw' };
  if (!gen(s).length) return { winner: 1 - s.turn, reason: 'nomove' };
  return null;
}
const moves = (s) => (result(s) ? [] : gen(s));
function apply(s, m) {
  const me = s.turn + 1; const board = s.board.map((r) => r.slice());
  board[m.f[1]][m.f[0]] = 0; board[m.t[1]][m.t[0]] = me;
  for (const [dx, dy] of dirs) {
    const run = []; let a = m.t[0] + dx; let b = m.t[1] + dy;
    while (inb(a, b) && board[b][a] === 3 - me) { run.push([a, b]); a += dx; b += dy; }
    if (run.length && inb(a, b) && board[b][a] === me) for (const [p, q] of run) board[q][p] = 0;
  }
  return { board, turn: 1 - s.turn, last: { f: m.f, t: m.t }, count: s.count + 1 };
}
function cpu(s, level) {
  const list = gen(s);
  if (level <= 1) return list[Math.floor(Math.random() * list.length)];
  const me = s.turn;
  const ev = (st) => { const c = counts(st.board); return (c[me] - c[1 - me]) * 10; };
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
  const depth = level === 2 ? 1 : 2;
  let best = list[0]; let bv = -Infinity;
  for (const m of list) { const v = search(apply(s, m), depth - 1, -Infinity, Infinity) + Math.random() * 3; if (v > bv) { bv = v; best = m; } }
  return best;
}
module.exports = { id: 'hasami', name: 'ハサミ将棋', desc: '歩を縦横に動かして、相手の駒を挟んで取る。残り1枚にしたら勝ち。', cols: N, rows: N, init, moves, apply, result, cpu };
