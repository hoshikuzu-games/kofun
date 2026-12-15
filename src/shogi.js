// 将棋のルール。盤は board[y][x]、y=0 が上(後手側)。先手(o=0)は上へ、後手(o=1)は下へ進む。
// 駒: { t: 'P'|'L'|'N'|'S'|'G'|'B'|'R'|'K' または '+P' など(成り), o: 0|1 }
const HAND_ORDER = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];
const BACK = ['L', 'N', 'S', 'G', 'K', 'G', 'S', 'N', 'L'];
const GOLDLIKE = [[0, -1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1]]; // 先手向き(前=-1)
const DIAG = [[1, -1], [-1, -1], [1, 1], [-1, 1]];
const ORTHO = [[0, -1], [0, 1], [1, 0], [-1, 0]];

const inside = (x, y) => x >= 0 && x < 9 && y >= 0 && y < 9;
const flip = (o, [dx, dy]) => (o === 0 ? [dx, dy] : [dx, -dy]);

function initialBoard() {
  const b = Array.from({ length: 9 }, () => Array(9).fill(null));
  BACK.forEach((t, x) => { b[0][x] = { t, o: 1 }; b[8][x] = { t, o: 0 }; });
  b[1][1] = { t: 'R', o: 1 }; b[1][7] = { t: 'B', o: 1 };
  b[7][1] = { t: 'B', o: 0 }; b[7][7] = { t: 'R', o: 0 };
  for (let x = 0; x < 9; x++) { b[2][x] = { t: 'P', o: 1 }; b[6][x] = { t: 'P', o: 0 }; }
  return b;
}
const newGame = () => ({ board: initialBoard(), hands: [{}, {}], turn: 0, moves: [] });
const clone = (g) => ({ board: g.board.map((r) => r.slice()), hands: g.hands.map((h) => ({ ...h })), turn: g.turn, moves: g.moves });

// 駒の動き: steps(1マス)と slides(飛び道具)
function motion(t, o) {
  const f = (list) => list.map((d) => flip(o, d));
  switch (t) {
    case 'P': return { steps: f([[0, -1]]), slides: [] };
    case 'L': return { steps: [], slides: f([[0, -1]]) };
    case 'N': return { steps: f([[1, -2], [-1, -2]]), slides: [] };
    case 'S': return { steps: f([[0, -1], [1, -1], [-1, -1], [1, 1], [-1, 1]]), slides: [] };
    case 'G': case '+P': case '+L': case '+N': case '+S': return { steps: f(GOLDLIKE), slides: [] };
    case 'B': return { steps: [], slides: DIAG };
    case 'R': return { steps: [], slides: ORTHO };
    case '+B': return { steps: ORTHO, slides: DIAG };
    case '+R': return { steps: DIAG, slides: ORTHO };
    default: return { steps: [...DIAG, ...ORTHO], slides: [] }; // K
  }
}

function targets(board, x, y) {
  const p = board[y][x];
  const { steps, slides } = motion(p.t, p.o);
  const out = [];
  for (const [dx, dy] of steps) {
    const nx = x + dx; const ny = y + dy;
    if (inside(nx, ny) && board[ny][nx]?.o !== p.o) out.push([nx, ny]);
  }
  for (const [dx, dy] of slides) {
    let nx = x + dx; let ny = y + dy;
    while (inside(nx, ny)) {
      const q = board[ny][nx];
      if (q) { if (q.o !== p.o) out.push([nx, ny]); break; }
      out.push([nx, ny]); nx += dx; ny += dy;
    }
  }
  return out;
}

function findKing(board, o) {
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) { const p = board[y][x]; if (p && p.o === o && p.t === 'K') return [x, y]; }
  return null;
}
// o の玉が王手されているか
function inCheck(board, o) {
  const k = findKing(board, o);
  if (!k) return false;
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const p = board[y][x];
    if (p && p.o !== o && targets(board, x, y).some(([tx, ty]) => tx === k[0] && ty === k[1])) return true;
  }
  return false;
}

const far = (o, y) => (o === 0 ? y : 8 - y); // 自陣から見て何段目か(0=敵の最奥)
const canPromote = (p, fy, ty) => !!({ P: 1, L: 1, N: 1, S: 1, B: 1, R: 1 }[p.t]) && (far(p.o, fy) <= 2 || far(p.o, ty) <= 2);
const mustPromote = (p, ty) => (p.t === 'P' || p.t === 'L' ? far(p.o, ty) === 0 : p.t === 'N' ? far(p.o, ty) <= 1 : false);

// 手を指した後の局面(合法性は見ない)
function play(g, m) {
  const n = clone(g); const o = g.turn;
  if (m.d) {
    n.board[m.t[1]][m.t[0]] = { t: m.d, o };
    n.hands[o][m.d] = (n.hands[o][m.d] || 1) - 1;
    if (!n.hands[o][m.d]) delete n.hands[o][m.d];
  } else {
    const p = n.board[m.f[1]][m.f[0]];
    const cap = n.board[m.t[1]][m.t[0]];
    if (cap) { const base = cap.t.replace('+', ''); n.hands[o][base] = (n.hands[o][base] || 0) + 1; }
    n.board[m.f[1]][m.f[0]] = null;
    n.board[m.t[1]][m.t[0]] = { t: m.p ? `+${p.t}` : p.t, o };
  }
  n.turn = 1 - o;
  return n;
}

function hasPawnInFile(board, x, o) {
  for (let y = 0; y < 9; y++) { const p = board[y][x]; if (p && p.o === o && p.t === 'P') return true; }
  return false;
}

// 手番側の合法手: { f:[x,y]|null, d:駒|undefined, t:[x,y], p:0|1|2 } (p: 0=成れない 1=成/不成 2=必ず成)
function legalMoves(g, { skipPawnMate = false } = {}) {
  const o = g.turn; const out = [];
  const safe = (m) => !inCheck(play(g, m).board, o);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const p = g.board[y][x];
    if (!p || p.o !== o) continue;
    for (const [tx, ty] of targets(g.board, x, y)) {
      const must = mustPromote(p, ty);
      const can = canPromote(p, y, ty);
      const base = { f: [x, y], t: [tx, ty] };
      if (can && safe({ ...base, p: 1 })) out.push({ ...base, p: must ? 2 : 1 });
      else if (!must && safe({ ...base, p: 0 })) out.push({ ...base, p: 0 });
    }
  }
  for (const d of Object.keys(g.hands[o])) {
    for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
      if (g.board[y][x]) continue;
      if ((d === 'P' || d === 'L') && far(o, y) === 0) continue;
      if (d === 'N' && far(o, y) <= 1) continue;
      if (d === 'P' && hasPawnInFile(g.board, x, o)) continue; // 二歩
      const m = { f: null, d, t: [x, y], p: 0 };
      if (!safe(m)) continue;
      if (d === 'P' && !skipPawnMate) { // 打ち歩詰め
        const n = play(g, m);
        if (inCheck(n.board, 1 - o) && legalMoves(n, { skipPawnMate: true }).length === 0) continue;
      }
      out.push(m);
    }
  }
  return out;
}

// 入力 {f,d,t,p} が合法手なら適用した局面を返す。違えば null
function tryMove(g, input) {
  const { f, d, t, p } = input || {};
  const okPt = (q) => Array.isArray(q) && q.length === 2 && q.every((n) => Number.isInteger(n) && n >= 0 && n < 9);
  if (!okPt(t) || (f && !okPt(f)) || (!f && !HAND_ORDER.includes(d))) return null;
  const m = legalMoves(g).find((c) => c.t[0] === t[0] && c.t[1] === t[1]
    && (f ? c.f && c.f[0] === f[0] && c.f[1] === f[1] : !c.f && c.d === d));
  if (!m) return null;
  const promote = m.p === 2 ? 1 : (m.p === 1 && p ? 1 : 0);
  const mv = { f: m.f, d: m.d, t: m.t, p: promote };
  return { game: play(g, mv), move: mv };
}

// 局面の判定: 王手か、詰みか
function status(g) {
  const check = inCheck(g.board, g.turn);
  const mate = legalMoves(g).length === 0;
  return { check, mate };
}

module.exports = { newGame, legalMoves, tryMove, status, inCheck, play, HAND_ORDER };
