// 毎日のパズル: 日付から盤面が決まる (みんな同じ問題)。遺跡発掘(マインスイーパ)と数独
const hashStr = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = (a, r) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---- 遺跡発掘 (9x9, 罠10個。最初に掘った場所は必ず安全) ----
const W = 9; const H = 9; const M = 10;
const near = (i) => { const x = i % W; const y = Math.floor(i / W); const o = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = x + dx; const ny = y + dy; if (nx >= 0 && nx < W && ny >= 0 && ny < H) o.push(ny * W + nx); } return o; };
function minePlan(day) { return shuffle([...Array(W * H).keys()], rng(hashStr(`mine:${day}`))); }
function mineStart(day, first) { const order = minePlan(day); const safe = new Set([first, ...near(first)]); return order.filter((i) => !safe.has(i)).slice(0, M); }
// 掘る: state = {mines:[], opened:[]}。戻り: {hit, cells:{index: number}, won}
function mineOpen(day, state, i) {
  if (!Number.isInteger(i) || i < 0 || i >= W * H) return { error: 'bad' };
  if (!state.mines.length) state.mines = mineStart(day, i);
  const opened = new Set(state.opened); if (opened.has(i)) return { cells: {}, hit: false, won: false };
  if (state.mines.includes(i)) return { hit: true, mines: state.mines };
  const mines = new Set(state.mines); const cells = {}; const q = [i];
  while (q.length) { const c = q.pop(); if (opened.has(c) || mines.has(c)) continue; opened.add(c); const n = near(c).filter((k) => mines.has(k)).length; cells[c] = n; if (!n) q.push(...near(c)); }
  state.opened = [...opened];
  return { hit: false, cells, won: opened.size === W * H - M };
}
function mineView(state) { const mines = new Set(state.mines); const cells = {}; for (const i of state.opened) cells[i] = near(i).filter((k) => mines.has(k)).length; return cells; }

// ---- 数独 ----
function sudoku(day) {
  const r = rng(hashStr(`sudoku:${day}`)); const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], r);
  const band = () => shuffle([0, 1, 2], r); const rows = band().flatMap((b) => band().map((k) => b * 3 + k)); const cols = band().flatMap((b) => band().map((k) => b * 3 + k));
  const grid = rows.flatMap((y) => cols.map((x) => digits[(Math.floor(y / 3) + (y % 3) * 3 + x) % 9]));
  const puzzle = grid.slice(); shuffle([...Array(81).keys()], r).slice(0, 44).forEach((i) => { puzzle[i] = 0; });
  return { puzzle, solution: grid };
}
function sudokuOk(puzzle, grid) {
  if (!Array.isArray(grid) || grid.length !== 81) return false;
  if (grid.some((n, i) => !Number.isInteger(n) || n < 1 || n > 9 || (puzzle[i] && puzzle[i] !== n))) return false;
  const ok = (idxs) => new Set(idxs.map((i) => grid[i])).size === 9;
  for (let k = 0; k < 9; k++) {
    if (!ok([...Array(9).keys()].map((j) => k * 9 + j)) || !ok([...Array(9).keys()].map((j) => j * 9 + k))) return false;
    const bx = (k % 3) * 3; const by = Math.floor(k / 3) * 3; if (!ok([...Array(9).keys()].map((j) => (by + Math.floor(j / 3)) * 9 + bx + (j % 3)))) return false;
  }
  return true;
}
module.exports = { W, H, M, mineOpen, mineView, mineStart, sudoku, sudokuOk, PUZZLES: { mine: '遺跡発掘', sudoku: '数独' } };
