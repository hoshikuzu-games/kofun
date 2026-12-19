// はにわ陣取り。隣に増やすか、2マス跳んで周囲を味方にする。
const SIZE = 6;
const LIMIT = 40;
const shrines = [7, 10, 25, 28];
const distance = ([x, y], [a, b]) => Math.max(Math.abs(x - a), Math.abs(y - b));
function score(board) {
  const points = [0, 0];
  board.flat().forEach((owner, i) => {
    if (owner) points[owner - 1] += shrines.includes(i) ? 3 : 1;
  });
  return points;
}
function init() {
  const board = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
  board[0][0] = board[5][5] = 1;
  board[0][5] = board[5][0] = 2;
  return { board, turn: 0, left: LIMIT, shrines, points: score(board), last: null };
}
function moves(s) {
  const list = [];
  if (!s.left || s.points.includes(0)) return list;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (s.board[y][x] !== s.turn + 1) continue;
    for (let b = y - 2; b <= y + 2; b++) for (let a = x - 2; a <= x + 2; a++) {
      if (s.board[b]?.[a] === 0) list.push({ f: [x, y], t: [a, b] });
    }
  }
  return list;
}
function apply(s, { f, t }) {
  const board = s.board.map(row => row.slice());
  const [x, y] = t;
  if (distance(f, t) === 2) board[f[1]][f[0]] = 0;
  board[y][x] = s.turn + 1;
  for (let b = y - 1; b <= y + 1; b++) for (let a = x - 1; a <= x + 1; a++) {
    if (board[b]?.[a]) board[b][a] = s.turn + 1;
  }
  const next = { ...s, board, turn: 1 - s.turn, left: s.left - 1, points: score(board), last: { f, t } };
  if (!moves(next).length) next.turn = s.turn;
  return next;
}
function result(s) {
  if (moves(s).length) return null;
  const diff = s.points[0] - s.points[1];
  return { winner: diff === 0 ? null : diff > 0 ? 0 : 1, reason: 'territory' };
}
function cpu(s, level) {
  const list = moves(s);
  const random = arr => arr[Math.floor(Math.random() * arr.length)];
  if (level === 1) return random(list);
  const value = pos => pos.points[s.turn] - pos.points[1 - s.turn];
  const ranked = list.map(move => {
    const pos = apply(s, move);
    return { move, pos, n: value(pos) };
  }).sort((a, b) => b.n - a.n);
  if (level === 3) {
    // 無料サーバーの負荷を抑えるため、上位8手のみ相手の応手を読む。
    ranked.length = Math.min(8, ranked.length);
    for (const item of ranked) {
      if (item.pos.turn === s.turn) continue;
      const replies = moves(item.pos);
      if (replies.length) item.n = Math.min(...replies.map(m => value(apply(item.pos, m))));
    }
    ranked.sort((a, b) => b.n - a.n);
  }
  return random(ranked.filter(item => item.n === ranked[0].n))?.move;
}
module.exports = { id: 'haniwa', name: 'はにわ陣取り', desc: '隣に置くと仲間が増え、2マス先なら移動。斜めもOK。着地した周囲8マスの相手を味方にします。古墳の上は3点、ほかは1点。動けない時は自動でパス。合計40手か両者が動けなくなった時点で高得点の人が勝ちです。', cols: SIZE, rows: SIZE, init, moves, apply, result, cpu };
