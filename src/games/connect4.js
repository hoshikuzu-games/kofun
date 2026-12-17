// 四目並べ (7列×6段)。コマは下に落ちる。セル: 0=空 1=先手 2=後手
const C = 7; const R = 6;
const init = () => ({ board: Array.from({ length: R }, () => Array(C).fill(0)), turn: 0, last: null, count: 0 });
const landing = (board, x) => { for (let y = R - 1; y >= 0; y--) if (!board[y][x]) return y; return -1; };
const moves = (s) => { const out = []; if (result(s)) return out; for (let x = 0; x < C; x++) { const y = landing(s.board, x); if (y >= 0) out.push({ t: [x, y] }); } return out; };
const apply = (s, m) => { const board = s.board.map((r) => r.slice()); board[m.t[1]][m.t[0]] = s.turn + 1; return { board, turn: 1 - s.turn, last: m.t, count: s.count + 1 }; };
const run = (board, x, y, dx, dy, c) => { let n = 1; for (const sg of [1, -1]) { let nx = x + dx * sg; let ny = y + dy * sg; while (nx >= 0 && nx < C && ny >= 0 && ny < R && board[ny][nx] === c) { n++; nx += dx * sg; ny += dy * sg; } } return n; };
function result(s) {
  if (!s.last) return null;
  const [x, y] = s.last; const c = s.board[y][x];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) if (run(s.board, x, y, dx, dy, c) >= 4) return { winner: c - 1, reason: 'four' };
  return s.count >= C * R ? { winner: null, reason: 'full' } : null;
}
const heur = (s, me) => {
  let v = 0;
  const windows = [];
  for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const ex = x + 3 * dx; const ey = y + 3 * dy; if (ex < 0 || ex >= C || ey < 0 || ey >= R) continue;
    let a = 0; let b = 0; for (let k = 0; k < 4; k++) { const c = s.board[y + k * dy][x + k * dx]; if (c === me + 1) a++; else if (c) b++; }
    windows.push([a, b]);
  }
  for (const [a, b] of windows) { if (a && b) continue; v += a === 3 ? 50 : a === 2 ? 8 : a === 1 ? 1 : 0; v -= b === 3 ? 60 : b === 2 ? 8 : b === 1 ? 1 : 0; }
  for (let y = 0; y < R; y++) if (s.board[y][3] === me + 1) v += 3; else if (s.board[y][3]) v -= 3;
  return v;
};
function cpu(s, level) {
  const list = moves(s); const me = s.turn;
  if (level <= 1) return list[Math.floor(Math.random() * list.length)];
  const order = [3, 2, 4, 1, 5, 0, 6];
  const search = (st, depth, alpha, beta) => {
    const r = result(st); if (r) return r.winner == null ? 0 : (r.winner === me ? 100000 + depth : -100000 - depth);
    if (depth === 0) return heur(st, me);
    const ml = moves(st).sort((a, b) => order.indexOf(a.t[0]) - order.indexOf(b.t[0])); const maxing = st.turn === me;
    let best = maxing ? -Infinity : Infinity;
    for (const m of ml) {
      const v = search(apply(st, m), depth - 1, alpha, beta);
      if (maxing) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
      if (beta <= alpha) break;
    }
    return best;
  };
  const depth = level === 2 ? 2 : 7;
  let best = list[0]; let bv = -Infinity;
  for (const m of list.sort((a, b) => order.indexOf(a.t[0]) - order.indexOf(b.t[0]))) { const v = search(apply(s, m), depth - 1, -Infinity, Infinity) + Math.random() * 0.5; if (v > bv) { bv = v; best = m; } }
  return best;
}
module.exports = { id: 'connect4', name: '四目並べ', desc: 'コマを落として、4つ並べたら勝ち。', cols: 7, rows: 6, byColumn: true, init, moves, apply, result, cpu };
