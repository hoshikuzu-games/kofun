// チェッカー (アメリカ式 8×8)。暗いマスだけを使う。取れるときは必ず取る。セル: 0=空 1=先手(下から上へ) 2=後手 3=先手の王 4=後手の王
const N = 8;
const init = () => {
  const board = Array.from({ length: N }, () => Array(N).fill(0));
  for (let y = 0; y < 3; y++) for (let x = 0; x < N; x++) if ((x + y) % 2 === 1) board[y][x] = 2;
  for (let y = 5; y < N; y++) for (let x = 0; x < N; x++) if ((x + y) % 2 === 1) board[y][x] = 1;
  return { board, turn: 0 };
};
const owner = (c) => (c === 1 || c === 3 ? 0 : c === 2 || c === 4 ? 1 : -1);
const isKing = (c) => c === 3 || c === 4;
const dirsOf = (c) => (isKing(c) ? [[1, 1], [-1, 1], [1, -1], [-1, -1]] : owner(c) === 0 ? [[1, -1], [-1, -1]] : [[1, 1], [-1, 1]]);
const inb = (x, y) => x >= 0 && x < N && y >= 0 && y < N;
function jumpsFrom(board, x, y, c, path, taken) {
  const out = [];
  for (const [dx, dy] of dirsOf(c)) {
    const mx = x + dx; const my = y + dy; const lx = x + 2 * dx; const ly = y + 2 * dy;
    if (!inb(lx, ly) || taken.some((q) => q[0] === mx && q[1] === my)) continue;
    const m = board[my][mx];
    if (owner(m) === 1 - owner(c) && owner(m) >= 0 && !board[ly][lx]) {
      const t2 = [...taken, [mx, my]]; const p2 = [...path, [lx, ly]];
      const crowned = !isKing(c) && ((owner(c) === 0 && ly === 0) || (owner(c) === 1 && ly === N - 1));
      const more = crowned ? [] : jumpsFrom(board, lx, ly, c, p2, t2); // 成った瞬間に、連続ジャンプは終わる
      if (more.length) out.push(...more); else out.push({ path: p2, taken: t2 });
    }
  }
  return out;
}
function moves(s) {
  const me = s.turn; const jumps = []; const steps = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = s.board[y][x]; if (owner(c) !== me) continue;
    // 動かす駒が空きマスを使うので、元のマスは空として数える
    const b2 = s.board.map((r) => r.slice()); b2[y][x] = 0;
    for (const j of jumpsFrom(b2, x, y, c, [[x, y]], [])) jumps.push({ f: [x, y], t: j.path[j.path.length - 1], path: j.path.slice(1), cap: j.taken });
    for (const [dx, dy] of dirsOf(c)) if (inb(x + dx, y + dy) && !s.board[y + dy][x + dx]) steps.push({ f: [x, y], t: [x + dx, y + dy] });
  }
  return jumps.length ? jumps : steps;
}
function apply(s, m) {
  const board = s.board.map((r) => r.slice());
  let c = board[m.f[1]][m.f[0]]; board[m.f[1]][m.f[0]] = 0;
  for (const [x, y] of m.cap || []) board[y][x] = 0;
  if ((owner(c) === 0 && m.t[1] === 0) || (owner(c) === 1 && m.t[1] === N - 1)) c = owner(c) === 0 ? 3 : 4;
  board[m.t[1]][m.t[0]] = c;
  return { board, turn: 1 - s.turn, last: { f: m.f, t: m.t } };
}
function result(s) {
  if (!moves(s).length) return { winner: 1 - s.turn, reason: 'nomove' };
  return null;
}
const evalFor = (s, me) => { let v = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const c = s.board[y][x]; if (!c) continue; const o = owner(c); const base = isKing(c) ? 160 : 100 + (o === 0 ? N - 1 - y : y) * 4; v += (o === me ? 1 : -1) * base; } return v; };
function cpu(s, level) {
  const list = moves(s); const me = s.turn;
  if (level <= 1) return list[Math.floor(Math.random() * list.length)];
  const search = (st, depth, alpha, beta) => {
    const ml = moves(st);
    if (!ml.length) return st.turn === me ? -100000 - depth : 100000 + depth;
    if (depth === 0) return evalFor(st, me);
    const maxing = st.turn === me; let best = maxing ? -Infinity : Infinity;
    for (const m of ml) {
      const v = search(apply(st, m), depth - 1, alpha, beta);
      if (maxing) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
      if (beta <= alpha) break;
    }
    return best;
  };
  const depth = level === 2 ? 2 : 5;
  let best = list[0]; let bv = -Infinity;
  for (const m of list) { const v = search(apply(s, m), depth - 1, -Infinity, Infinity) + Math.random(); if (v > bv) { bv = v; best = m; } }
  return best;
}
module.exports = { id: 'checkers', name: 'チェッカー', desc: '斜めに進んで、相手のコマを飛び越えて取る。取れるときは必ず取る。', cols: 8, rows: 8, init, moves, apply, result, cpu };
