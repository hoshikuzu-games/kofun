// 五目並べ (15×15)。5つ以上並べたら勝ち (禁じ手なし)。セル: 0=空 1=黒(先手) 2=白(後手)
const N = 15;
const init = () => ({ board: Array.from({ length: N }, () => Array(N).fill(0)), turn: 0, last: null, count: 0 });
const moves = (s) => { const out = []; if (result(s)) return out; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!s.board[y][x]) out.push({ t: [x, y] }); return out; };
const apply = (s, m) => { const board = s.board.map((r) => r.slice()); board[m.t[1]][m.t[0]] = s.turn + 1; return { board, turn: 1 - s.turn, last: m.t, count: s.count + 1 }; };
const run = (board, x, y, dx, dy, c) => { let n = 1; for (const sg of [1, -1]) { let nx = x + dx * sg; let ny = y + dy * sg; while (nx >= 0 && nx < N && ny >= 0 && ny < N && board[ny][nx] === c) { n++; nx += dx * sg; ny += dy * sg; } } return n; };
function result(s) {
  if (!s.last) return null;
  const [x, y] = s.last; const c = s.board[y][x];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) if (run(s.board, x, y, dx, dy, c) >= 5) return { winner: c - 1, reason: 'five' };
  return s.count >= N * N ? { winner: null, reason: 'full' } : null;
}
// CPU: 打つとどれだけ並びが伸びるか(自分)と、相手に打たれるとどうなるか(守り)で点数をつける
const score = (board, x, y, c) => {
  let s = 0;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let n = 1; let open = 0;
    for (const sg of [1, -1]) {
      let nx = x + dx * sg; let ny = y + dy * sg;
      while (nx >= 0 && nx < N && ny >= 0 && ny < N && board[ny][nx] === c) { n++; nx += dx * sg; ny += dy * sg; }
      if (nx >= 0 && nx < N && ny >= 0 && ny < N && board[ny][nx] === 0) open++;
    }
    s += n >= 5 ? 100000 : n === 4 ? (open === 2 ? 10000 : open === 1 ? 1000 : 0) : n === 3 ? (open === 2 ? 1000 : open === 1 ? 100 : 0) : n === 2 ? (open === 2 ? 100 : 10) : 1;
  }
  return s;
};
function cpu(s, level) {
  const list = moves(s); const me = s.turn + 1;
  if (s.count === 0) return { t: [7, 7] };
  if (level <= 1) { // 近くにランダムに打つ
    const near = list.filter(({ t }) => { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = t[0] + dx; const y = t[1] + dy; if (x >= 0 && x < N && y >= 0 && y < N && s.board[y][x]) return true; } return false; });
    return (near.length ? near : list)[Math.floor(Math.random() * (near.length || list.length))];
  }
  const att = level === 2 ? 1 : 1.2;
  let best = list[0]; let bv = -1;
  for (const m of list) {
    const [x, y] = m.t;
    // 周りに石がない場所は後回し
    let near = false; for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = x + dx; const ny = y + dy; if (nx >= 0 && nx < N && ny >= 0 && ny < N && s.board[ny][nx]) { near = true; break; } }
    if (!near) continue;
    const v = score(s.board, x, y, me) * att + score(s.board, x, y, 3 - me) * (level === 2 ? 0.7 : 1) + Math.random();
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}
module.exports = { id: 'gomoku', name: '五目並べ', desc: '先に5つ並べたら勝ち。たて・よこ・ななめ。', cols: 15, rows: 15, init, moves, apply, result, cpu };
