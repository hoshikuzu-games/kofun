// チェス (chess.js でルールを判定)。先手(0)=白、後手(1)=黒。セル: 'wK' 'bp' など / null
const { Chess } = require('chess.js');
const toXY = (sq) => [sq.charCodeAt(0) - 97, 8 - Number(sq[1])];
const toSq = ([x, y]) => String.fromCharCode(97 + x) + (8 - y);
const boardOf = (chess) => chess.board().map((row) => row.map((c) => (c ? c.color + c.type.toUpperCase() : null)));
const make = (fen) => { const c = new Chess(); if (fen) c.load(fen); return c; };
const init = () => { const c = make(); return { fen: c.fen(), board: boardOf(c), turn: 0, check: false, last: null, hist: [] }; };
const wrap = (c, last, hist) => ({ fen: c.fen(), board: boardOf(c), turn: c.turn() === 'w' ? 0 : 1, check: c.inCheck(), last, hist });
const moves = (s) => make(s.fen).moves({ verbose: true }).map((m) => ({ f: toXY(m.from), t: toXY(m.to), ...(m.promotion ? { p: m.promotion } : {}) }));
const apply = (s, m) => {
  const c = make(s.fen);
  c.move({ from: toSq(m.f), to: toSq(m.t), ...(m.p ? { promotion: m.p } : {}) });
  const key = c.fen().split(' ').slice(0, 4).join(' ');
  return wrap(c, { f: m.f, t: m.t }, [...(s.hist || []), key]);
};
function result(s) {
  const c = make(s.fen);
  if (c.isCheckmate()) return { winner: c.turn() === 'w' ? 1 : 0, reason: 'checkmate' };
  if (c.isStalemate()) return { winner: null, reason: 'stalemate' };
  if (c.isInsufficientMaterial()) return { winner: null, reason: 'insufficient' };
  if (c.isDrawByFiftyMoves?.() || c.isDraw()) return { winner: null, reason: 'draw' };
  const key = s.fen.split(' ').slice(0, 4).join(' ');
  if ((s.hist || []).filter((k) => k === key).length >= 3) return { winner: null, reason: 'repetition' };
  return null;
}
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const evalFor = (c, me) => { let v = 0; for (const row of c.board()) for (const p of row) if (p) v += (p.color === (me === 0 ? 'w' : 'b') ? 1 : -1) * VAL[p.type]; return v; };
function cpu(s, level) {
  const c = make(s.fen); const list = c.moves({ verbose: true });
  const pick = (m) => ({ f: toXY(m.from), t: toXY(m.to), ...(m.promotion ? { p: m.promotion } : {}) });
  if (level <= 1) return pick(list[Math.floor(Math.random() * list.length)]);
  const me = s.turn; const deadline = Date.now() + (level === 2 ? 500 : 1200);
  const order = (ms) => ms.sort((a, b) => (b.captured ? VAL[b.captured] * 10 - VAL[b.piece] : 0) - (a.captured ? VAL[a.captured] * 10 - VAL[a.piece] : 0));
  const search = (depth, alpha, beta) => {
    if (c.isCheckmate()) return c.turn() === (me === 0 ? 'w' : 'b') ? -100000 - depth : 100000 + depth;
    if (c.isDraw()) return 0;
    if (depth === 0 || Date.now() > deadline) return evalFor(c, me);
    const maxing = c.turn() === (me === 0 ? 'w' : 'b'); let best = maxing ? -Infinity : Infinity;
    for (const m of order(c.moves({ verbose: true }))) {
      c.move(m); const v = search(depth - 1, alpha, beta); c.undo();
      if (maxing) { best = Math.max(best, v); alpha = Math.max(alpha, v); } else { best = Math.min(best, v); beta = Math.min(beta, v); }
      if (beta <= alpha) break;
    }
    return best;
  };
  const depth = level === 2 ? 1 : 3;
  let best = list[0]; let bv = -Infinity;
  for (const m of order(list)) {
    c.move(m); const v = search(depth - 1, -Infinity, Infinity) + Math.random() * 3; c.undo();
    if (v > bv) { bv = v; best = m; }
  }
  return pick(best);
}
module.exports = { id: 'chess', name: 'チェス', desc: '世界で一番有名なボードゲーム。相手のキングを詰ませたら勝ち。', cols: 8, rows: 8, init, moves, apply, result, cpu };
