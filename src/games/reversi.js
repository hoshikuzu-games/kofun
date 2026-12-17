// リバーシ (8×8)。セル: 0=空 1=黒(先手) 2=白(後手)
const N = 8;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const init = () => {
  const board = Array.from({ length: N }, () => Array(N).fill(0));
  board[3][3] = 2; board[3][4] = 1; board[4][3] = 1; board[4][4] = 2;
  return { board, turn: 0 };
};
const flips = (board, x, y, me) => {
  const out = [];
  for (const [dx, dy] of DIRS) {
    const line = []; let nx = x + dx; let ny = y + dy;
    while (nx >= 0 && nx < N && ny >= 0 && ny < N && board[ny][nx] === 3 - me) { line.push([nx, ny]); nx += dx; ny += dy; }
    if (line.length && nx >= 0 && nx < N && ny >= 0 && ny < N && board[ny][nx] === me) out.push(...line);
  }
  return out;
};
const placements = (s) => {
  const me = s.turn + 1; const out = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!s.board[y][x] && flips(s.board, x, y, me).length) out.push({ t: [x, y] });
  return out;
};
const canMove = (board, me) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!board[y][x] && flips(board, x, y, me).length) return true; return false; };
const moves = (s) => { const p = placements(s); return p.length ? p : (result(s) ? [] : [{ pass: true }]); };
const apply = (s, m) => {
  if (m.pass) return { board: s.board, turn: 1 - s.turn, last: s.last };
  const me = s.turn + 1; const board = s.board.map((r) => r.slice());
  for (const [x, y] of flips(board, m.t[0], m.t[1], me)) board[y][x] = me;
  board[m.t[1]][m.t[0]] = me;
  return { board, turn: 1 - s.turn, last: m.t };
};
function result(s) {
  if (canMove(s.board, 1) || canMove(s.board, 2)) return null;
  let a = 0; let b = 0; for (const r of s.board) for (const c of r) { if (c === 1) a++; else if (c === 2) b++; }
  return { winner: a === b ? null : a > b ? 0 : 1, reason: 'end', score: [a, b] };
}
const W = [[100, -20, 10, 5, 5, 10, -20, 100], [-20, -50, -2, -2, -2, -2, -50, -20], [10, -2, 1, 1, 1, 1, -2, 10], [5, -2, 1, 0, 0, 1, -2, 5]];
const weight = (x, y) => { const yy = y < 4 ? y : 7 - y; const xx = x < 4 ? x : 7 - x; return W[yy][xx]; };
const evalFor = (s, side) => {
  let v = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const c = s.board[y][x]; if (c) v += (c === side + 1 ? 1 : -1) * weight(x, y); }
  return v;
};
function cpu(s, level) {
  const ms = placements(s);
  if (!ms.length) return { pass: true };
  if (level <= 1) return ms[Math.floor(Math.random() * ms.length)];
  const me = s.turn;
  const search = (st, depth, alpha, beta) => {
    const r = result(st); if (r) return r.winner == null ? 0 : (r.winner === me ? 100000 : -100000);
    if (depth === 0) return evalFor(st, me);
    const list = moves(st); const maxing = st.turn === me;
    let best = maxing ? -Infinity : Infinity;
    for (const m of list) {
      const v = search(apply(st, m), depth - 1, alpha, beta);
      if (maxing) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
      if (beta <= alpha) break;
    }
    return best;
  };
  const depth = level === 2 ? 1 : 4;
  let best = ms[0]; let bv = -Infinity;
  for (const m of ms) { const v = search(apply(s, m), depth - 1, -Infinity, Infinity) + Math.random(); if (v > bv) { bv = v; best = m; } }
  return best;
}
module.exports = { id: 'reversi', name: 'リバーシ', desc: '石を挟んでひっくり返す。多いほうが勝ち。', cols: 8, rows: 8, init, moves, apply, result, cpu };
