// ヨット (サイコロ5つ・12役)。サーバーがサイコロを振るので、ズルはできない。メンバーとの対戦と、CPU戦。
const crypto = require('node:crypto');

const CATS = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'choice', 'four', 'full', 'sstr', 'bstr', 'yacht'];
const NAMES = { ones: 'エース', twos: 'デュース', threes: 'トレイ', fours: 'フォー', fives: 'ファイブ', sixes: 'シックス', choice: 'チョイス', four: 'フォーダイス', full: 'フルハウス', sstr: 'S.ストレート', bstr: 'B.ストレート', yacht: 'ヨット' };
const HELP = { ones: '1の目の合計', twos: '2の目の合計', threes: '3の目の合計', fours: '4の目の合計', fives: '5の目の合計', sixes: '6の目の合計', choice: 'なんでもOK: 出目の合計', four: '同じ目が4つ以上: 出目の合計', full: '同じ目3つ+2つ: 出目の合計', sstr: '4つ連続(1234など): 15点', bstr: '5つ連続(12345など): 30点', yacht: '5つとも同じ目: 50点' };
const BONUS_AT = 63; const BONUS = 35;
const CPU_ID = -1; const BONUS_INFO = { at: BONUS_AT, bonus: BONUS }; const MAX_ROOMS = 60;
const CPU_LEVELS = { 1: 'よわい', 2: 'つよい' };

function score(cat, d) {
  const cnt = [0, 0, 0, 0, 0, 0, 0]; for (const x of d) cnt[x]++;
  const sum = d.reduce((a, b) => a + b, 0);
  const i = CATS.indexOf(cat);
  if (i >= 0 && i < 6) return (i + 1) * cnt[i + 1];
  switch (cat) {
    case 'choice': return sum;
    case 'four': return cnt.some((c) => c >= 4) ? sum : 0;
    case 'full': return cnt.includes(3) && cnt.includes(2) ? sum : 0;
    case 'sstr': return [[1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]].some((s) => s.every((n) => cnt[n] > 0)) ? 15 : 0;
    case 'bstr': return [[1, 2, 3, 4, 5], [2, 3, 4, 5, 6]].some((s) => s.every((n) => cnt[n] > 0)) ? 30 : 0;
    case 'yacht': return cnt.some((c) => c === 5) ? 50 : 0;
    default: return 0;
  }
}
const upper = (sc) => CATS.slice(0, 6).reduce((a, c) => a + (sc[c] || 0), 0);
const bonus = (sc) => (upper(sc) >= BONUS_AT ? BONUS : 0);
const total = (sc) => Object.values(sc).reduce((a, b) => a + b, 0) + bonus(sc);

// ---- CPU ----
const BASE = { ones: 2.5, twos: 5, threes: 7.5, fours: 10, fives: 12.5, sixes: 15, choice: 22, four: 10, full: 12, sstr: 8, bstr: 6, yacht: 3 };
const value = (d, avail) => { let b = -Infinity; for (const c of avail) b = Math.max(b, score(c, d) - BASE[c]); return b; };
function cpuHold(dice, avail, level, rollsLeft) {
  if (level <= 1) { // よわい: いちばん多い目だけ残す
    const cnt = [0, 0, 0, 0, 0, 0, 0]; for (const x of dice) cnt[x]++;
    const mode = cnt.indexOf(Math.max(...cnt)); return dice.map((x) => x === mode);
  }
  let best = null; let bv = -Infinity;
  for (let mask = 0; mask < 32; mask++) {
    const keep = []; for (let i = 0; i < 5; i++) if (mask & (1 << i)) keep.push(dice[i]);
    const n = 5 - keep.length; let sum = 0; const total = 6 ** n;
    for (let k = 0; k < total; k++) { const d = keep.slice(); let x = k; for (let j = 0; j < n; j++) { d.push((x % 6) + 1); x = Math.floor(x / 6); } sum += value(d, avail); }
    const ev = sum / total - (rollsLeft === 1 ? 0 : 0);
    if (ev > bv + 1e-9) { bv = ev; best = mask; }
  }
  return dice.map((_, i) => !!(best & (1 << i)));
}
function cpuCategory(dice, avail, level) {
  if (level <= 1) { let b = avail[0]; for (const c of avail) if (score(c, dice) > score(b, dice)) b = c; return b; }
  let b = avail[0]; let bv = -Infinity;
  for (const c of avail) { const v = score(c, dice) - BASE[c] + Math.random() * 0.01; if (v > bv) { bv = v; b = c; } }
  return b;
}

function createYacht({ now = () => Date.now(), delay = () => 800, store = null } = {}) {
  let endHook = null; // 対局が終わったら呼ぶ (古墳ポイント用)
  const rooms = new Map();
  const avail = (r, s) => CATS.filter((c) => r.scores[s][c] === undefined);

  const view = (r, uid) => {
    const me = r.players.findIndex((p) => p && !p.cpu && p.id === uid);
    const out = {
      id: r.id, title: r.title, status: r.status, you: me, host: r.hostId === uid, cpu: r.cpu, watchers: r.conns.size,
      players: r.players.map((p) => p && { name: p.name, cpu: !!p.cpu }), scores: r.scores, totals: r.scores.map(total), upper: r.scores.map(upper), bonus: r.scores.map(bonus),
      tip: r.tip && r.tip.uid === uid && r.tip.key === `${r.round}:${r.turn}:${r.rollSeq}` ? { hold: r.tip.hold, cat: r.tip.cat } : null,
      turn: r.turn, dice: r.dice, held: r.held, rolled: r.rolled, rollsLeft: r.rollsLeft, rollSeq: r.rollSeq, result: r.result, round: r.round,
    };
    if (r.status === 'play' && r.rolled && me === r.turn) { out.options = {}; for (const c of avail(r, me)) out.options[c] = score(c, r.dice); }
    return out;
  };
  // 部屋の控え (つながりやタイマーは入れない)。少しまとめてから保存する
  const SAVE_KEYS = ['id', 'title', 'hostId', 'cpu', 'players', 'status', 'scores', 'turn', 'round', 'dice', 'held', 'rolled', 'rollsLeft', 'rollSeq', 'result', 'endedAt', 'updatedAt'];
  const persist = (r) => {
    if (!store || r.saving) return; r.saving = true;
    const t = setTimeout(() => { r.saving = false; const snap = {}; for (const k of SAVE_KEYS) snap[k] = r[k]; store.save(r.id, JSON.stringify(snap)).catch(() => {}); }, 250); t.unref?.();
  };
  const broadcast = (r) => { if (r.status === 'done' && !r.rewarded && endHook) { r.rewarded = true; try { endHook(r); } catch { /* ポイントの失敗でゲームを止めない */ } } persist(r); for (const c of r.conns) { try { c.res.write(`event: state\ndata: ${JSON.stringify(view(r, c.uid))}\n\n`); } catch { /* 切れた接続 */ } } };
  const rollDice = (r) => {
    for (let i = 0; i < 5; i++) if (!r.rolled || !r.held[i]) r.dice[i] = crypto.randomInt(1, 7);
    r.rolled = true; r.rollsLeft--; r.rollSeq++;
  };
  const beginTurn = (r) => { r.rollsLeft = 3; r.rolled = false; r.held = [false, false, false, false, false]; r.updatedAt = now(); broadcast(r); cpuStep(r); };
  const finishGame = (r) => {
    r.status = 'done'; r.endedAt = now();
    const [a, b] = r.scores.map(total); r.result = { winner: a === b ? null : a > b ? 0 : 1, totals: [a, b] };
    broadcast(r);
  };
  const doScore = (r, cat) => {
    r.scores[r.turn][cat] = score(cat, r.dice); r.updatedAt = now();
    if (r.scores.every((s) => Object.keys(s).length === 12)) return finishGame(r);
    r.turn = 1 - r.turn; if (r.turn === 0) r.round++;
    beginTurn(r);
  };
  function cpuStep(r) {
    if (r.status !== 'play' || !r.players[r.turn]?.cpu) return;
    r.timer = setTimeout(() => {
      if (r.status !== 'play' || !r.players[r.turn]?.cpu) return;
      const lv = r.cpu;
      if (!r.rolled) { rollDice(r); broadcast(r); return cpuStep(r); }
      const av = avail(r, r.turn);
      if (r.rollsLeft > 0) {
        const hold = cpuHold(r.dice, av, lv, r.rollsLeft);
        if (hold.every(Boolean)) return doScore(r, cpuCategory(r.dice, av, lv));
        r.held = hold; broadcast(r);
        r.timer = setTimeout(() => { if (r.status !== 'play') return; rollDice(r); broadcast(r); cpuStep(r); }, delay()); r.timer.unref?.();
        return;
      }
      doScore(r, cpuCategory(r.dice, av, lv));
    }, delay());
    r.timer.unref?.();
  }
  const start = (r) => { r.status = 'play'; r.updatedAt = now(); beginTurn(r); };
  const sweep = () => { for (const [id, r] of rooms) { const idle = now() - (r.endedAt || r.updatedAt); if (!r.conns.size && (r.status === 'done' ? idle > 10 * 60_000 : idle > 6 * 3600_000)) { clearTimeout(r.timer); rooms.delete(id); store?.remove(id).catch(() => {}); } } };

  const api = {
    setOnEnd(f) { endHook = f; },
    CATS, NAMES, HELP, CPU_LEVELS, BONUS_INFO, score,
    // 起動したとき、控えていた部屋を戻す。コンピューターの番なら、続きを進める
    async restore() {
      if (!store) return;
      for (const row of await store.loadAll()) {
        if (rooms.has(row.id)) continue;
        try { const r = { ...JSON.parse(row.data), conns: new Set(), timer: null }; rooms.set(r.id, r); if (r.status === 'play') cpuStep(r); } catch { /* 読めない控えは捨てる */ }
      }
    },
    create(user, title, cpu = 0) {
      sweep(); if (rooms.size >= MAX_ROOMS) return null;
      const id = crypto.randomBytes(5).toString('hex');
      const r = { id, title, hostId: user.id, cpu: CPU_LEVELS[cpu] ? Number(cpu) : 0, players: [{ id: user.id, name: user.display_name || user.username }, null], status: 'wait', scores: [{}, {}], turn: 0, round: 1,
        dice: [1, 1, 1, 1, 1], held: [false, false, false, false, false], rolled: false, rollsLeft: 3, rollSeq: 0, conns: new Set(), result: null, updatedAt: now() };
      rooms.set(id, r); persist(r);
      if (r.cpu) { r.players[1] = { id: CPU_ID, name: `CPU(${CPU_LEVELS[r.cpu]})`, cpu: true }; start(r); }
      return r;
    },
    get: (id) => rooms.get(id),
    list: () => [...rooms.values()].filter((r) => r.status !== 'done' || now() - r.endedAt < 10 * 60_000),
    mineActive: (uid) => [...rooms.values()].find((r) => r.status !== 'done' && r.players.some((p) => p && !p.cpu && p.id === uid)),
    view,
    connect(r, user, res) {
      const c = { uid: user.id, res }; r.conns.add(c);
      res.write(`event: state\ndata: ${JSON.stringify(view(r, user.id))}\n\n`);
      res.on('close', () => { r.conns.delete(c); r.updatedAt = now(); broadcast(r); });
    },
    join(r, user) {
      if (r.status !== 'wait') return '対戦はもう始まっています。';
      if (r.players.some((p) => p && p.id === user.id)) return 'すでに参加しています。';
      r.players[1] = { id: user.id, name: user.display_name || user.username }; start(r); return null;
    },
    act(r, uid, body) {
      const s = r.players.findIndex((p) => p && !p.cpu && p.id === uid); const t = body.type;
      if (t === 'cancel') {
        if (r.status !== 'wait' || r.hostId !== uid) return '取り消せません。';
        for (const c of r.conns) { try { c.res.write('event: gone\ndata: {}\n\n'); c.res.end(); } catch { /* 切れた接続 */ } }
        rooms.delete(r.id); store?.remove(r.id).catch(() => {}); return null;
      }
      if (s < 0 || r.status !== 'play') return '対戦中ではありません。';
      if (t === 'resign') { clearTimeout(r.timer); r.status = 'done'; r.endedAt = now(); r.result = { winner: 1 - s, totals: r.scores.map(total), resigned: true }; broadcast(r); return null; }
      if (s !== r.turn) return 'あなたの番ではありません。';
      if (t === 'roll') { if (r.rollsLeft <= 0) return 'もう振れません。役を選んでください。'; rollDice(r); r.updatedAt = now(); broadcast(r); return null; }
      if (t === 'hold') {
        const i = Number(body.i); if (!r.rolled || r.rollsLeft <= 0 || !(i >= 0 && i < 5)) return null;
        r.held[i] = !r.held[i]; broadcast(r); return null;
      }
      if (t === 'hint') {
        if (!r.rolled) return null;
        const av = avail(r, s); const hold = r.rollsLeft > 0 ? cpuHold(r.dice, av, 2, r.rollsLeft) : [true, true, true, true, true];
        r.tip = { uid, key: `${r.round}:${r.turn}:${r.rollSeq}`, hold, cat: cpuCategory(r.dice, av, 2) }; broadcast(r); return null;
      }
      if (t === 'score') {
        if (!r.rolled) return '先にサイコロを振ってください。';
        if (!CATS.includes(body.cat) || r.scores[s][body.cat] !== undefined) return 'その役は選べません。';
        doScore(r, body.cat); return null;
      }
      return '不明な操作です。';
    },
  };
  return api;
}
module.exports = { createYacht, score, CATS, NAMES };
