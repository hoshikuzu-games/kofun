// ダイヤモンドゲーム (2人用・星形の盤)。10個の駒を、反対側の角まで先に運んだ人の勝ち。1つ隣へ進むか、駒を飛び越えて(連続して)進める。
// 盤は 25×17 の格子の上に121点。セル: -1=点なし 0=空 1=先手(下の角から) 2=後手(上の角から)
const ROWS = [1, 2, 3, 4, 13, 12, 11, 10, 9, 10, 11, 12, 13, 4, 3, 2, 1];
const W = 25; const H = 17;
const pts = []; for (let y = 0; y < H; y++) for (let i = 0; i < ROWS[y]; i++) pts.push([12 - (ROWS[y] - 1) + 2 * i, y]);
const valid = new Set(pts.map(([x, y]) => y * W + x));
const top = pts.filter(([, y]) => y <= 3); const bottom = pts.filter(([, y]) => y >= 13);
const init = () => {
  const board = Array.from({ length: H }, () => Array(W).fill(-1));
  for (const [x, y] of pts) board[y][x] = 0;
  for (const [x, y] of bottom) board[y][x] = 1;
  for (const [x, y] of top) board[y][x] = 2;
  return { board, turn: 0, last: null, count: 0 };
};
const STEP = [[2, 0], [-2, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const ok = (x, y) => valid.has(y * W + x);
function dests(board, x, y) {
  const out = new Map();
  for (const [dx, dy] of STEP) { const a = x + dx; const b = y + dy; if (ok(a, b) && !board[b][a]) out.set(b * W + a, [a, b]); }
  const seen = new Set([y * W + x]); const st = [[x, y]];
  while (st.length) {
    const [p, q] = st.pop();
    for (const [dx, dy] of STEP) {
      const m1x = p + dx; const m1y = q + dy; const a = p + dx * 2; const b = q + dy * 2;
      if (!ok(a, b) || !ok(m1x, m1y) || !board[m1y][m1x] || board[b][a] || seen.has(b * W + a)) continue;
      seen.add(b * W + a); out.set(b * W + a, [a, b]); st.push([a, b]);
    }
  }
  return [...out.values()];
}
function result(s) {
  for (const o of [0, 1]) {
    const tg = o === 0 ? top : bottom;
    if (tg.every(([x, y]) => s.board[y][x] > 0) && tg.some(([x, y]) => s.board[y][x] === o + 1)) return { winner: o, reason: 'goal' };
  }
  if (s.count >= 400) return { winner: null, reason: 'draw' };
  return null;
}
const gen = (s) => {
  const out = []; const me = s.turn + 1;
  for (const [x, y] of pts) if (s.board[y][x] === me) for (const t of dests(s.board, x, y)) out.push({ f: [x, y], t });
  return out;
};
const moves = (s) => (result(s) ? [] : gen(s));
function apply(s, m) {
  const board = s.board.map((r) => r.slice());
  board[m.t[1]][m.t[0]] = board[m.f[1]][m.f[0]]; board[m.f[1]][m.f[0]] = 0;
  return { board, turn: 1 - s.turn, last: { f: m.f, t: m.t }, count: s.count + 1 };
}
const progress = (board, o) => { let sum = 0; let worst = Infinity; for (const [x, y] of pts) if (board[y][x] === o + 1) { const p = (o === 0 ? H - 1 - y : y) - Math.abs(x - 12) * 0.25; sum += p; worst = Math.min(worst, p); } return sum + worst * 2; };
function cpu(s, level) {
  const list = gen(s);
  if (level <= 1) return list[Math.floor(Math.random() * list.length)];
  const me = s.turn;
  const ev = (st) => progress(st.board, me) - progress(st.board, 1 - me);
  const search = (st, depth, alpha, beta) => {
    const r = result(st);
    if (r) return r.winner == null ? 0 : r.winner === me ? 10000 : -10000;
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
  for (const m of list) { const v = search(apply(s, m), depth - 1, -Infinity, Infinity) + Math.random() * 0.8; if (v > bv) { bv = v; best = m; } }
  return best;
}
module.exports = { id: 'diamond', name: 'ダイヤモンドゲーム', desc: '星形の盤で、駒を飛び越えながら反対側の角へ。先に10個運んだ人の勝ち(2人用)。', cols: W, rows: H, init, moves, apply, result, cpu };
