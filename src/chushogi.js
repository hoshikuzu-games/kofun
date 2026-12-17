// 中将棋のルール (12×12)。盤は board[y][x]、y=0 が上(後手側)。先手(o=0)は上へ、後手(o=1)は下へ進む。
// 駒: { t: 駒の種類, o: 0|1, pr?: 1 (成った駒。成った駒は、もう成れない) }
// 持ち駒はない。取った駒は使えない。王(と太子)を取れば勝ち。
const N = 12;
const D = { F: [0, 1], B: [0, -1], L: [-1, 0], R: [1, 0], FL: [-1, 1], FR: [1, 1], BL: [-1, -1], BR: [1, -1] }; // [横, 前]
const dirs = (...names) => names.map((n) => D[n]);
const ORTHO = dirs('F', 'B', 'L', 'R'); const DIAG = dirs('FL', 'FR', 'BL', 'BR'); const ALL = [...ORTHO, ...DIAG];
const without = (list, ...names) => list.filter((d) => !names.some((n) => D[n][0] === d[0] && D[n][1] === d[1]));

// 動き: step=1マス、slide=飛び、jump=ちょうどそのマスへ跳ぶ。lion=獅子、fwd=前方だけ獅子のように動く向き
const MOVES = {
  K: { step: ALL }, PR: { step: ALL },
  Q: { slide: ALL },
  LN: { lion: true },
  R: { slide: ORTHO }, B: { slide: DIAG },
  DK: { slide: ORTHO, step: DIAG }, DH: { slide: DIAG, step: ORTHO },
  HF: { slide: without(ALL, 'F'), fwd: dirs('F') },
  SE: { slide: [...ORTHO, ...dirs('BL', 'BR')], fwd: dirs('FL', 'FR') },
  L: { slide: dirs('F') }, WH: { slide: dirs('F', 'FL', 'FR', 'B') },
  RC: { slide: dirs('F', 'B') }, WL: { slide: dirs('F', 'B', 'BL', 'BR') },
  SM: { slide: dirs('L', 'R'), step: dirs('F', 'B') }, FB: { slide: [...dirs('L', 'R'), ...DIAG] },
  VM: { slide: dirs('F', 'B'), step: dirs('L', 'R') }, FO: { slide: [...dirs('F', 'B'), ...DIAG] },
  S: { step: dirs('F', 'FL', 'FR', 'BL', 'BR') }, C: { step: dirs('F', 'FL', 'FR', 'B') },
  G: { step: dirs('F', 'L', 'R', 'B', 'FL', 'FR') }, P: { step: dirs('F') }, GB: { step: dirs('F', 'B') },
  DE: { step: without(ALL, 'B') }, BT: { step: without(ALL, 'F') },
  FS: { slide: dirs('F', 'B'), step: ALL },
  FL: { step: dirs('F', 'FL', 'FR', 'B', 'BL', 'BR') },
  KR: { step: DIAG, jump: [[2, 0], [-2, 0], [0, 2], [0, -2]] },
  PH: { step: ORTHO, jump: [[2, 2], [-2, 2], [2, -2], [-2, -2]] },
};
const PROMO = { R: 'DK', B: 'DH', DK: 'SE', DH: 'HF', L: 'WH', RC: 'WL', SM: 'FB', VM: 'FO', S: 'VM', C: 'SM', G: 'R', P: 'G', GB: 'DE', DE: 'PR', BT: 'FS', FL: 'B', KR: 'LN', PH: 'Q' };
const NAME = { K: '王', PR: '太子', Q: '奔王', LN: '獅子', R: '飛車', B: '角行', DK: '龍王', DH: '龍馬', HF: '角鷹', SE: '飛鷲', L: '香車', WH: '白駒', RC: '反車', WL: '鯨鯢', SM: '横行', FB: '奔猪', VM: '竪行', FO: '飛牛', S: '銀将', C: '銅将', G: '金将', P: '歩兵', GB: '仲人', DE: '酔象', BT: '盲虎', FS: '飛鹿', FL: '猛豹', KR: '麒麟', PH: '鳳凰' };
const VALUE = { K: 100000, PR: 3000, Q: 1400, LN: 1600, R: 700, B: 600, DK: 1000, DH: 900, HF: 1100, SE: 1200, L: 400, WH: 800, RC: 500, WL: 900, SM: 650, FB: 800, VM: 650, FO: 900, S: 350, C: 300, G: 400, P: 100, GB: 100, DE: 500, BT: 500, FS: 1000, FL: 450, KR: 700, PH: 700 };

const inside = (x, y) => x >= 0 && x < N && y >= 0 && y < N;
const at = (d, o) => [d[0], o === 0 ? -d[1] : d[1]]; // 向きを盤の座標に直す
const zone = (o, y) => (o === 0 ? y <= 3 : y >= 8);
const lastRank = (o) => (o === 0 ? 0 : N - 1);
const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

function initialBoard() {
  const b = Array.from({ length: N }, () => Array(N).fill(null));
  // 先手側 (下)。左から右へ (筋12 → 筋1)
  const rows = [
    ['L', 'FL', 'C', 'S', 'G', 'K', 'DE', 'G', 'S', 'C', 'FL', 'L'], // 一段目 (自陣の一番奥)
    ['RC', null, 'B', null, 'BT', 'KR', 'PH', 'BT', null, 'B', null, 'RC'],
    ['SM', 'VM', 'R', 'DH', 'DK', 'LN', 'Q', 'DK', 'DH', 'R', 'VM', 'SM'],
    Array(12).fill('P'),
    [null, null, 'GB', null, null, null, null, null, null, 'GB', null, null].map((t, i) => (i === 2 || i === 9 ? 'GB' : null)),
  ];
  rows.forEach((row, r) => row.forEach((t, x) => {
    if (!t) return;
    b[N - 1 - r][x] = { t, o: 0 };
    b[r][N - 1 - x] = { t: t === 'K' ? 'K' : t, o: 1 }; // 後手は、180度回した配置
  }));
  return b;
}
const newGame = () => ({ board: initialBoard(), hands: [{}, {}], turn: 0, moves: [], lnl: false });
const clone = (g) => ({ board: g.board.map((r) => r.slice()), hands: [{}, {}], turn: g.turn, moves: g.moves, lnl: g.lnl });

// 駒の動き先 (ルールの細かい制限は見ない)。{ t:[x,y], v?:[x,y] } v は、獅子などが途中で取る駒のマス
function pieceMoves(board, x, y) {
  const p = board[y][x]; const o = p.o; const mv = MOVES[p.t]; const out = [];
  const free = (nx, ny) => inside(nx, ny) && board[ny][nx]?.o !== o;
  const enemy = (nx, ny) => inside(nx, ny) && board[ny][nx] && board[ny][nx].o !== o;
  if (mv.lion) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (!dx && !dy) continue;
      if (free(x + dx, y + dy)) out.push({ t: [x + dx, y + dy] }); // 1マス・2マス (間の駒は飛び越える)
    }
    for (const [ax, ay] of ALL) { // 隣の敵を取って、続けて動く (居食いを含む)
      const vx = x + ax; const vy = y + ay;
      if (!enemy(vx, vy)) continue;
      for (const [bx, by] of ALL) {
        const wx = vx + bx; const wy = vy + by;
        if (!inside(wx, wy) || (wx === vx && wy === vy)) continue;
        const own = board[wy][wx] && board[wy][wx].o === o && !(wx === x && wy === y);
        if (!own) out.push({ t: [wx, wy], v: [vx, vy] });
      }
    }
    return out;
  }
  for (const d of mv.step || []) { const [dx, dy] = at(d, o); if (free(x + dx, y + dy)) out.push({ t: [x + dx, y + dy] }); }
  for (const d of mv.jump || []) { const [dx, dy] = at(d, o); if (free(x + dx, y + dy)) out.push({ t: [x + dx, y + dy] }); }
  for (const d of mv.slide || []) {
    const [dx, dy] = at(d, o); let nx = x + dx; let ny = y + dy;
    while (inside(nx, ny)) {
      const q = board[ny][nx];
      if (q) { if (q.o !== o) out.push({ t: [nx, ny] }); break; }
      out.push({ t: [nx, ny] }); nx += dx; ny += dy;
    }
  }
  for (const d of mv.fwd || []) { // 角鷹・飛鷲の、前方だけ獅子のような動き
    const [dx, dy] = at(d, o);
    const v = [x + dx, y + dy]; const w = [x + 2 * dx, y + 2 * dy];
    if (free(...v)) out.push({ t: v });
    if (free(...w)) out.push({ t: w });
    if (enemy(...v)) {
      if (free(...w)) out.push({ t: w, v });
      out.push({ t: [x, y], v });
    }
  }
  return out;
}

// (x,y) のマスを、o の側が取れるか
function attacked(board, x, y, o) {
  for (let yy = 0; yy < N; yy++) for (let xx = 0; xx < N; xx++) {
    const p = board[yy][xx];
    if (!p || p.o !== o) continue;
    if (pieceMoves(board, xx, yy).some((m) => (m.t[0] === x && m.t[1] === y) || (m.v && m.v[0] === x && m.v[1] === y))) return true;
  }
  return false;
}
const isRoyal = (p) => p && (p.t === 'K' || p.t === 'PR');
const royals = (board, o) => { const r = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (isRoyal(board[y][x]) && board[y][x].o === o) r.push([x, y]); return r; };
const inCheck = (board, o) => royals(board, o).some(([x, y]) => attacked(board, x, y, 1 - o));

// 手を指した後の局面 (合法かどうかは見ない)
function play(g, m) {
  const n = clone(g); const o = g.turn;
  const p = n.board[m.f[1]][m.f[0]];
  let lionTaken = false;
  const take = (q) => { if (q && q.t === 'LN') lionTaken = true; };
  n.board[m.f[1]][m.f[0]] = null;
  if (m.v) { take(n.board[m.v[1]][m.v[0]]); n.board[m.v[1]][m.v[0]] = null; }
  take(n.board[m.t[1]][m.t[0]]);
  n.board[m.t[1]][m.t[0]] = m.p ? { t: PROMO[p.t], o, pr: 1 } : p;
  n.lnl = lionTaken && p.t !== 'LN'; // 獅子以外の駒で獅子を取った直後か
  n.turn = 1 - o;
  return n;
}

// 手番側の合法手: { f:[x,y], t:[x,y], v?:[x,y], p:0|1 } (p: 1=成れる)
function legalMoves(g) {
  const o = g.turn; const out = [];
  const mine = royals(g.board, o).length;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const p = g.board[y][x];
    if (!p || p.o !== o) continue;
    for (const mv of pieceMoves(g.board, x, y)) {
      const cap1 = mv.v ? g.board[mv.v[1]][mv.v[0]] : null;
      const cap2 = g.board[mv.t[1]][mv.t[0]];
      const caps = [cap1, cap2].filter(Boolean);
      const lionCap = caps.some((q) => q.t === 'LN');
      if (lionCap && p.t !== 'LN' && g.lnl) continue; // 獅子を取り返されたすぐあとに、獅子以外で獅子は取れない
      const base = { f: [x, y], t: mv.t, ...(mv.v ? { v: mv.v } : {}) };
      if (lionCap && p.t === 'LN' && cheb([x, y], mv.t) >= 2 && !(cap1 && cap1.t !== 'P' && cap1.t !== 'GB' && cap1.t !== 'LN')) {
        // 離れた獅子を獅子で取るのは、取った獅子が取り返されるなら禁止 (別の大きな駒を同時に取るときは除く)
        if (attacked(play(g, { ...base, p: 0 }).board, mv.t[0], mv.t[1], 1 - o)) continue;
      }
      const promo = !p.pr && PROMO[p.t];
      const cap = caps.length > 0;
      const can = promo && ((!zone(o, y) && zone(o, mv.t[1])) || (cap && (zone(o, y) || zone(o, mv.t[1]) || (mv.v && zone(o, mv.v[1]))))
        || (p.t === 'P' && !cap && mv.t[1] === lastRank(o)));
      for (const pr of can ? [0, 1] : [0]) {
        const m = { ...base, p: can ? 1 : 0 };
        if (mine === 1 && inCheck(play(g, { ...base, p: pr }).board, o)) continue; // 王が1つだけのときは、取られる形にしない
        if (pr === 0) out.push(m);
      }
    }
  }
  return out;
}

function tryMove(g, input) {
  const { f, t, v, p } = input || {};
  const okPt = (q) => Array.isArray(q) && q.length === 2 && q.every((n) => Number.isInteger(n) && n >= 0 && n < N);
  if (!okPt(f) || !okPt(t) || (v != null && !okPt(v))) return null;
  const m = legalMoves(g).find((c) => c.f[0] === f[0] && c.f[1] === f[1] && c.t[0] === t[0] && c.t[1] === t[1]
    && ((!c.v && !v) || (c.v && v && c.v[0] === v[0] && c.v[1] === v[1])));
  if (!m) return null;
  const mv = { f: m.f, t: m.t, ...(m.v ? { v: m.v } : {}), p: m.p === 1 && p ? 1 : 0 };
  // 成る手は、合法手の検査が済んだものとして適用する (成っても王の安全は変わらない)
  return { game: play(g, mv), move: mv };
}

// 局面の判定: 王手か、負けか (王がいない・動かせる手がない)
function status(g) {
  const o = g.turn;
  const check = inCheck(g.board, o);
  const mate = royals(g.board, o).length === 0 || legalMoves(g).length === 0;
  return { check, mate };
}

const ZEN = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９', '１０', '１１', '１２'];
const KAN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const sq = (p) => `${ZEN[N - p[0]]}${KAN[p[1] + 1]}`;
const nameOf = (p) => (p.t === 'K' ? (p.o === 0 ? '玉' : '王') : NAME[p.t]);
function notate(before, mv, last) {
  const o = before.turn; const p = before.board[mv.f[1]][mv.f[0]];
  const same = last && last.t[0] === mv.t[0] && last.t[1] === mv.t[1] ? '同' : sq(mv.t);
  const via = mv.v ? (mv.t[0] === mv.f[0] && mv.t[1] === mv.f[1] ? `(${sq(mv.v)}を取る)` : `(${sq(mv.v)}を取って)`) : '';
  return `${o ? '△' : '▲'}${same}${nameOf(p)}${mv.p ? '成' : ''}${via}`;
}

module.exports = { N, newGame, legalMoves, tryMove, status, play, notate, pieceMoves, VALUE, PROMO, NAME, royals };
