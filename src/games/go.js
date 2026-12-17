// 囲碁 (9路盤)。取った石・コウ・自殺手を判定。終局は両者のパスで、陣地+石の数(コミ6.5)で決着。セル: 0=空 1=黒(先手) 2=白
const N = 9; const KOMI = 6.5;
const nb = (x, y) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N);
const key = (b) => b.map((r) => r.join('')).join('/');
const init = () => ({ board: Array.from({ length: N }, () => Array(N).fill(0)), turn: 0, last: null, prev: null, passes: 0, caps: [0, 0], count: 0 });
function group(board, x, y) {
  const c = board[y][x]; const seen = new Set([y * N + x]); const st = [[x, y]]; const stones = []; const libs = new Set();
  while (st.length) {
    const [a, b] = st.pop(); stones.push([a, b]);
    for (const [p, q] of nb(a, b)) { const v = board[q][p]; if (v === 0) libs.add(q * N + p); else if (v === c && !seen.has(q * N + p)) { seen.add(q * N + p); st.push([p, q]); } }
  }
  return { stones, libs: libs.size };
}
function play(s, x, y) {
  if (s.board[y][x]) return null;
  const me = s.turn + 1; const op = 3 - me; const board = s.board.map((r) => r.slice()); board[y][x] = me; let caps = 0;
  for (const [p, q] of nb(x, y)) if (board[q][p] === op) { const g = group(board, p, q); if (!g.libs) { for (const [a, b] of g.stones) board[b][a] = 0; caps += g.stones.length; } }
  if (!group(board, x, y).libs) return null;
  if (s.prev && key(board) === s.prev) return null; // コウ
  return { board, caps };
}
function area(board) {
  let a = 0; let b = 0; const seen = new Set();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = board[y][x];
    if (v === 1) a++; else if (v === 2) b++;
    else if (!seen.has(y * N + x)) {
      const st = [[x, y]]; seen.add(y * N + x); let size = 0; const bd = new Set();
      while (st.length) { const [p, q] = st.pop(); size++; for (const [i, j] of nb(p, q)) { const w = board[j][i]; if (w === 0) { if (!seen.has(j * N + i)) { seen.add(j * N + i); st.push([i, j]); } } else bd.add(w); } }
      if (bd.size === 1) { if (bd.has(1)) a += size; else b += size; }
    }
  }
  return [a, b];
}
function result(s) {
  if (s.passes < 2 && s.count < 250) return null;
  const [a, b] = area(s.board);
  return { winner: a > b + KOMI ? 0 : 1, reason: 'score', score: [a, b + KOMI] };
}
function moves(s) {
  if (result(s)) return [];
  const out = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (play(s, x, y)) out.push({ t: [x, y] });
  out.push({ pass: true });
  return out;
}
function apply(s, m) {
  if (m.pass) return { board: s.board, turn: 1 - s.turn, last: null, prev: key(s.board), passes: s.passes + 1, caps: s.caps, count: s.count + 1 };
  const r = play(s, m.t[0], m.t[1]);
  const caps = s.caps.slice(); caps[s.turn] += r.caps;
  return { board: r.board, turn: 1 - s.turn, last: m.t, prev: key(s.board), passes: 0, caps, count: s.count + 1 };
}
function cpu(s, level) {
  const me = s.turn + 1; const list = moves(s); const pass = list.find((m) => m.pass);
  const cand = [];
  for (const m of list) {
    if (m.pass) continue;
    const [x, y] = m.t; const r = play(s, x, y);
    const eye = nb(x, y).every(([p, q]) => s.board[q][p] === me) && r.caps === 0; // 自分の目は埋めない
    if (eye) continue;
    cand.push({ m, r });
  }
  if (!cand.length) return pass;
  if (level <= 1) return cand[Math.floor(Math.random() * cand.length)].m;
  const mid = (N - 1) / 2;
  let best = pass; let bv = -Infinity;
  for (const { m, r } of cand) {
    const [x, y] = m.t;
    let v = r.caps * 10 + Math.min(group(r.board, x, y).libs, 4) + Math.random() * 2 - (Math.abs(x - mid) + Math.abs(y - mid)) * 0.2;
    if (level >= 3) { // 打ったあと、相手にたくさん取られる手は避ける
      const st = { board: r.board, turn: 1 - s.turn, prev: key(s.board) }; let worst = 0;
      for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { const q = play(st, a, b); if (q && q.caps > worst) worst = q.caps; }
      v -= worst * 8;
    }
    if (v > bv) { bv = v; best = m; }
  }
  if (s.passes >= 1) { const [a, b] = area(s.board); if ((me === 1 ? a - b - KOMI : b + KOMI - a) > 0) return pass; }
  if (s.count > 140 && bv < 1) return pass;
  return best;
}
module.exports = { id: 'go', name: '囲碁(9路盤)', desc: '石で囲んで陣地を取り合う。両者がパスしたら、陣地の広いほうの勝ち。', cols: N, rows: N, init, moves, apply, result, cpu };
