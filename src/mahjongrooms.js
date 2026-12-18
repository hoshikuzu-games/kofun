// 麻雀の部屋(メモリ上)。4人打ちの東風戦。足りない席はCPUが入る。リーチ・ツモ・ロン・鳴き(チー/ポン/カン)。
const crypto = require('node:crypto');
const core = require('./mahjongcore');
const { toCounts, evaluate, waits, shanten, settle, isWin } = core;

const WINDS = ['東', '南', '西', '北'];
const MAX_ROOMS = 60;

function createMahjong({ now = () => Date.now(), delay = () => 450 + Math.random() * 550, humanTimeout = 45_000, ronTimeout = 15_000, nextTimeout = 14_000, callTimeout = 12_000, store = null } = {}) {
  let endHook = null; // 対局が終わったら呼ぶ (古墳ポイント用)
  const keep = require('./roomstore').persister(store);
  const rooms = new Map();

  const sorted = (a) => a.slice().sort((x, y) => x - y);
  const seatWind = (g, s) => 27 + ((s - g.dealer + 4) % 4);
  const ctxFor = (r, s, tsumo, rinshan) => ({ tsumo, rinshan: !!rinshan, riichi: r.g.h.riichi[s], seat: seatWind(r.g, s), round: 27, dora: r.g.h.dora.map(core.doraOf), melds: r.g.h.melds[s] });
  const nmOf = (r, s) => r.g.h.melds[s].length;
  const isCpu = (r, s) => !!r.players[s]?.cpu;

  const view = (r, uid) => {
    const me = r.players.findIndex((p) => p && !p.cpu && p.id === uid);
    const g = r.g; const out = {
      id: r.id, title: r.title, status: r.status, you: me, host: r.hostId === uid, watchers: r.conns.size,
      players: r.players.map((p, s) => p && { name: p.name, cpu: !!p.cpu, points: g ? g.points[s] : 25000 }),
    };
    if (!g) return out;
    const h = g.h;
    out.round = { name: `東${g.handNo + 1}局`, dealer: g.dealer, honba: g.honba, sticks: g.sticks };
    out.points = g.points;
    if (r.status === 'done') out.ranking = g.ranking;
    if (!h) return out;
    out.last = h.lastDiscard && h.phase !== 'end' ? h.lastDiscard.s : null; out.wall = h.wall.length; out.dora = h.dora; out.turn = h.turn; out.phase = h.phase;
    out.seats = [0, 1, 2, 3].map((s) => ({ wind: seatWind(g, s) - 27, riichi: h.riichi[s], river: h.rivers[s], count: h.hands[s].length, melds: h.melds[s] }));
    if (me >= 0) {
      const own = h.hands[me].slice();
      let drawn = null;
      if (h.phase === 'act' && h.turn === me && h.drawn != null) { const i = own.indexOf(h.drawn); if (i >= 0) { own.splice(i, 1); drawn = h.drawn; } }
      out.hand = sorted(own); out.drawn = drawn;
      if (h.phase === 'act' && h.turn === me) { out.canTsumo = !!h.tsumoRes; out.riichiOpts = h.riichiOpts || []; out.locked = h.riichi[me]; out.kanOpts = h.riichi[me] ? [] : (h.kanOpts || []); }
      if (h.phase === 'call' && h.calls && h.calls[me] && h.calls[me].decision == null) { const o = h.calls[me].opts; out.canCall = { tile: h.lastDiscard.t, from: h.lastDiscard.s, pon: o.pon, kan: o.kan, chi: o.chi }; }
      if (h.phase === 'ron' && h.ron && h.ron[me] && h.ron[me].decision == null) { out.canRon = true; out.ronTile = h.lastDiscard.t; out.ronYaku = h.ron[me].res.yaku; out.ronHan = h.ron[me].res.han; }
      out.waits = h.riichi[me] ? waits(toCounts(h.drawn != null && h.turn === me ? own : h.hands[me]), h.melds[me].length) : [];
    }
    if (h.phase === 'end') { out.result = h.result; out.ready = [...h.ready]; }
    return out;
  };
  const broadcast = (r) => { if (r.status === 'done' && !r.rewarded && endHook) { r.rewarded = true; try { endHook(r); } catch { /* ポイントの失敗でゲームを止めない */ } } keep.persist(r); for (const c of r.conns) { try { c.res.write(`event: state\ndata: ${JSON.stringify(view(r, c.uid))}\n\n`); } catch { /* 切れた接続 */ } } };
  const later = (r, ms, fn) => { clearTimeout(r.timer); r.timer = setTimeout(() => { try { fn(); } catch (e) { console.error('mahjong', e); } }, ms); r.timer.unref?.(); };

  // ---- 局の進行 ----
  function startHand(r) {
    const g = r.g; const wall = [];
    for (let t = 0; t < 34; t++) for (let k = 0; k < 4; k++) wall.push(t);
    for (let i = wall.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [wall[i], wall[j]] = [wall[j], wall[i]]; }
    const dead = wall.splice(0, 14);
    const hands = [0, 1, 2, 3].map(() => wall.splice(wall.length - 13, 13));
    g.h = { wall, dead, dora: [dead[4]], melds: [[], [], [], []], kanCount: 0, rin: 0, kanOpts: [], hands, rivers: [[], [], [], []], riichi: [false, false, false, false], turn: g.dealer, phase: 'act', drawn: null, ready: new Set(), result: null, pendingRiichi: null };
    draw(r, true);
  }
  function draw(r, first, rinshan) {
    const g = r.g; const h = g.h; const s = h.turn; const nm = nmOf(r, s);
    if (!rinshan && !h.wall.length) return exhaust(r);
    const t = rinshan ? h.dead[h.rin++] : h.wall.pop(); h.hands[s].push(t); h.drawn = t; h.phase = 'act';
    const c13 = toCounts(h.hands[s]); c13[t]--;
    h.tsumoRes = isWin(toCounts(h.hands[s]), nm) ? evaluate(c13, t, ctxFor(r, s, true, rinshan)) : null;
    h.riichiOpts = []; h.kanOpts = [];
    const closed = h.melds[s].every((m) => !m.open);
    if (!h.riichi[s] && closed && g.points[s] >= 1000 && h.wall.length >= 4) {
      for (const u of new Set(h.hands[s])) { const c = toCounts(h.hands[s]); c[u]--; if (waits(c, nm).length) h.riichiOpts.push(u); }
    }
    if (!h.riichi[s] && h.wall.length > 0 && h.kanCount < 4) {
      const cc = toCounts(h.hands[s]);
      for (let u = 0; u < 34; u++) if (cc[u] === 4) h.kanOpts.push({ t: u, kind: 'an' });
      for (const m of h.melds[s]) if (m.k === 't' && m.open && cc[m.t] >= 1) h.kanOpts.push({ t: m.t, kind: 'add' });
    }
    r.updatedAt = now(); broadcast(r); scheduleTurn(r);
  }
  function scheduleTurn(r) {
    const h = r.g.h; const s = h.turn;
    if (isCpu(r, s) || h.riichi[s]) later(r, delay(), () => auto(r, s));
    else later(r, humanTimeout, () => { const hh = r.g.h; if (hh.phase === 'act' && hh.turn === s) discard(r, s, hh.drawn ?? hh.hands[s][hh.hands[s].length - 1], false); });
  }
  function auto(r, s) {
    const h = r.g.h; if (h.phase !== 'act' || h.turn !== s) return;
    if (h.tsumoRes) return win(r, { winner: s, loser: null, tsumo: true, res: h.tsumoRes });
    if (h.riichi[s]) return discard(r, s, h.drawn, false);
    const pick = cpuChoose(r, s);
    discard(r, s, pick.t, pick.riichi);
  }
  function cpuChoose(r, s) {
    const h = r.g.h; const c = toCounts(h.hands[s]); const vis = Array(34).fill(0); const nm = h.melds[s].length;
    for (const rv of h.rivers) for (const x of rv) vis[x.t]++;
    for (const ms of h.melds) for (const m of ms) { if (m.k === 's') { vis[m.t]++; vis[m.t + 1]++; vis[m.t + 2]++; } else vis[m.t] += m.k === 'k' ? 4 : 3; }
    for (const d of h.dora) vis[d]++;
    for (let t = 0; t < 34; t++) vis[t] += c[t];
    const threats = [0, 1, 2, 3].filter((q) => q !== s && h.riichi[q]);
    let best = null; let bv = -Infinity;
    for (const u of new Set(h.hands[s])) {
      c[u]--; const sh = shanten(c, nm); let uk = 0;
      for (let t = 0; t < 34; t++) if (c[t] < 4) { c[t]++; if (shanten(c, nm) < sh) uk += Math.max(0, 4 - vis[t]); c[t]--; }
      c[u]++;
      let v = -sh * 1000 + uk * 3 + Math.random() * 4;
      if (core.isHonor(u)) v += 2; else if (core.isTerm(u)) v += 1;
      if (threats.length) { const safe = threats.every((q) => h.rivers[q].some((x) => x.t === u)); if (!safe && sh > 0) v -= 700 * threats.length; }
      if (v > bv) { bv = v; best = { t: u, sh }; }
    }
    best.riichi = best.sh === 0 && h.riichiOpts.includes(best.t);
    return best;
  }
  function discard(r, s, t, riichi) {
    const g = r.g; const h = g.h;
    if (h.phase !== 'act' || h.turn !== s) return 'いまは切れません。';
    const i = h.hands[s].indexOf(t); if (i < 0) return 'その牌はありません。';
    if (h.riichi[s] && t !== h.drawn) return 'リーチ後は、引いた牌を切ります。';
    if (riichi && !h.riichiOpts.includes(t)) return 'その牌では、リーチできません。';
    h.hands[s].splice(i, 1); h.rivers[s].push({ t, r: !!riichi }); h.lastDiscard = { s, t }; h.drawn = null; h.tsumoRes = null; h.riichiOpts = [];
    if (riichi) { h.riichi[s] = true; h.pendingRiichi = s; }
    r.updatedAt = now();
    // ロンできる人
    const cands = {}; let any = false;
    for (let k = 1; k < 4; k++) {
      const p = (s + k) % 4; const c13 = toCounts(h.hands[p]); const w = waits(c13, nmOf(r, p));
      if (!w.includes(t) || h.rivers[p].some((x) => w.includes(x.t))) continue; // フリテンはロンできない
      const res = evaluate(c13, t, ctxFor(r, p, false)); if (!res) continue;
      cands[p] = { res, decision: isCpu(r, p) ? 'ron' : null }; any = true;
    }
    if (!any) { noRon(r); return null; }
    h.phase = 'ron'; h.ron = cands; broadcast(r);
    if (Object.values(cands).every((x) => x.decision)) resolveRon(r); else later(r, ronTimeout, () => { for (const x of Object.values(r.g.h.ron || {})) if (x.decision == null) x.decision = 'pass'; resolveRon(r); });
    return null;
  }
  function resolveRon(r) {
    const h = r.g.h; if (h.phase !== 'ron') return;
    const s = h.lastDiscard.s;
    for (let k = 1; k < 4; k++) { const p = (s + k) % 4; if (h.ron[p]?.decision === 'ron') return win(r, { winner: p, loser: s, tsumo: false, res: h.ron[p].res }); }
    h.ron = null; noRon(r);
  }
  function noRon(r) {
    const g = r.g; const h = g.h;
    if (h.pendingRiichi != null) { g.points[h.pendingRiichi] -= 1000; g.sticks++; h.pendingRiichi = null; }
    startCall(r);
  }
  // ---- 鳴き(ポン・チー・大明槓) ----
  function callOpts(r, p, s, t) {
    const h = r.g.h; const c = toCounts(h.hands[p]);
    const o = { pon: c[t] >= 2, kan: c[t] >= 3 && h.kanCount < 4, chi: [] };
    if (p === (s + 1) % 4 && t < 27) {
      const n = t % 9;
      if (n >= 2 && c[t - 2] && c[t - 1]) o.chi.push([t - 2, t - 1]);
      if (n >= 1 && n <= 7 && c[t - 1] && c[t + 1]) o.chi.push([t - 1, t + 1]);
      if (n <= 6 && c[t + 1] && c[t + 2]) o.chi.push([t + 1, t + 2]);
    }
    return o;
  }
  function cpuCall(r, p, o, t) {
    const h = r.g.h; const c = toCounts(h.hands[p]); const nm = h.melds[p].length;
    const yaku = t >= 31 || t === seatWind(r.g, p) || t === 27;
    const sh0 = shanten(c, nm);
    const tanyaoOk = (cc) => { for (let u = 0; u < 34; u++) if (cc[u] && core.isTerm(u)) return false; return !h.melds[p].some((m) => core.isTerm(m.t) || (m.k === 's' && core.isTerm(m.t + 2))); };
    const trial = (use, k) => { const cc = c.slice(); for (const u of use) cc[u]--; return { cc, sh: shanten(cc, nm + 1), k, use }; };
    if (o.pon && yaku) { const x = trial([t, t], 'pon'); if (x.sh <= sh0) return { kind: 'pon' }; }
    if (core.isTerm(t) || !tanyaoOk(c)) return null;
    if (o.pon) { const x = trial([t, t], 'pon'); if (x.sh < sh0 && tanyaoOk(x.cc)) return { kind: 'pon' }; }
    for (const u of o.chi) { if (u.some(core.isTerm) || Math.min(t, ...u) % 9 === 0 || Math.max(t, ...u) % 9 === 8) continue; const x = trial(u, 'chi'); if (x.sh < sh0 && tanyaoOk(x.cc)) return { kind: 'chi', use: u }; }
    return null;
  }
  function startCall(r) {
    const h = r.g.h; const s = h.lastDiscard.s; const t = h.lastDiscard.t;
    if (!h.wall.length) return afterDiscard(r);
    const calls = {}; let any = false;
    for (let k = 1; k < 4; k++) {
      const p = (s + k) % 4; if (h.riichi[p]) continue;
      const o = callOpts(r, p, s, t); if (!o.pon && !o.kan && !o.chi.length) continue;
      calls[p] = { opts: o, decision: null }; any = true;
      if (isCpu(r, p)) calls[p].decision = cpuCall(r, p, o, t) || { kind: 'pass' };
    }
    if (!any) return afterDiscard(r);
    h.phase = 'call'; h.calls = calls; broadcast(r);
    if (Object.values(calls).every((x) => x.decision)) return resolveCall(r);
    later(r, callTimeout, () => { for (const x of Object.values(r.g.h.calls || {})) if (!x.decision) x.decision = { kind: 'pass' }; resolveCall(r); });
  }
  function resolveCallIfDone(r) { const h = r.g.h; if (h.phase === 'call' && h.calls && Object.values(h.calls).every((x) => x.decision)) resolveCall(r); }
  function resolveCall(r) {
    const g = r.g; const h = g.h; if (h.phase !== 'call') return;
    const s = h.lastDiscard.s; const t = h.lastDiscard.t; let pick = null;
    for (const [p, x] of Object.entries(h.calls)) { const k = x.decision.kind; if ((k === 'pon' || k === 'kan') && !pick) pick = { p: Number(p), ...x.decision }; }
    if (!pick) for (const [p, x] of Object.entries(h.calls)) if (x.decision.kind === 'chi' && !pick) pick = { p: Number(p), ...x.decision };
    h.calls = null;
    if (!pick) return afterDiscard(r);
    const p = pick.p; const rv = h.rivers[s]; rv[rv.length - 1].called = true;
    const take = (use) => { for (const u of use) { const i = h.hands[p].indexOf(u); h.hands[p].splice(i, 1); } };
    if (pick.kind === 'chi') { take(pick.use); h.melds[p].push({ k: 's', t: Math.min(t, ...pick.use), open: true }); }
    else if (pick.kind === 'pon') { take([t, t]); h.melds[p].push({ k: 't', t, open: true }); }
    else { take([t, t, t]); h.melds[p].push({ k: 'k', t, open: true }); newKan(r); }
    h.turn = p; h.drawn = null; h.tsumoRes = null; h.riichiOpts = []; h.kanOpts = []; h.phase = 'act';
    // 一発・河の整理: リーチの一発は考慮しない。鳴いた人は切るだけ
    r.updatedAt = now();
    if (pick.kind === 'kan') return draw(r, false, true);
    broadcast(r); scheduleTurn(r);
  }
  function newKan(r) { const h = r.g.h; h.kanCount++; h.dora.push(h.dead[4 + 2 * h.kanCount]); if (h.wall.length) h.dead.push(h.wall.shift()); }
  function selfKan(r, s, t) {
    const h = r.g.h;
    if (h.phase !== 'act' || h.turn !== s) return 'いまはカンできません。';
    const o = (h.kanOpts || []).find((x) => x.t === t); if (!o) return 'その牌ではカンできません。';
    const rm = (n) => { for (let i = 0; i < n; i++) h.hands[s].splice(h.hands[s].indexOf(t), 1); };
    if (o.kind === 'an') { rm(4); h.melds[s].push({ k: 'k', t, open: false }); }
    else { rm(1); h.melds[s].find((m) => m.k === 't' && m.t === t).k = 'k'; }
    newKan(r); h.drawn = null; draw(r, false, true); return null;
  }
  function afterDiscard(r) {
    const g = r.g; const h = g.h; const s = h.lastDiscard.s;
    if (h.pendingRiichi != null) { g.points[h.pendingRiichi] -= 1000; g.sticks++; h.pendingRiichi = null; }
    if (!h.wall.length) return exhaust(r);
    h.turn = (s + 1) % 4; draw(r);
  }
  function endHand(r, result, renchan) {
    const h = r.g.h; h.phase = 'end'; h.result = result; h.renchan = renchan; h.ready = new Set(); h.ron = null; h.tsumoRes = null;
    // 見せるのは、あがった人(流局なら聴牌の人)の手牌だけ。ほかの人の牌は伏せたまま
    const show = result.type === 'draw' ? result.tenpai : [result.winner];
    result.hands = h.hands.map((x, s) => (show.includes(s) ? sorted(x) : null)); result.points = r.g.points.slice(); result.melds = h.melds.map((m, s) => (show.includes(s) ? m : []));
    r.updatedAt = now(); broadcast(r);
    if (r.players.every((p, s) => !p || p.cpu)) later(r, 1500, () => nextHand(r)); else later(r, nextTimeout, () => nextHand(r));
  }
  function win(r, { winner, loser, tsumo, res }) {
    const g = r.g; const deltas = settle({ winner, loser, tsumo, dealer: g.dealer, basic: res.basic, honba: g.honba, sticks: g.sticks });
    for (let s = 0; s < 4; s++) g.points[s] += deltas[s];
    g.sticks = 0;
    const h = g.h; const wt = tsumo ? h.drawn ?? h.hands[winner][h.hands[winner].length - 1] : h.lastDiscard.t;
    endHand(r, { type: tsumo ? 'tsumo' : 'ron', winner, loser, yaku: res.yaku, han: res.han, fu: res.fu, yakuman: res.yakuman, basic: res.basic, deltas, winTile: wt, dora: h.dora }, winner === g.dealer);
  }
  function exhaust(r) {
    const g = r.g; const h = g.h;
    const ten = [0, 1, 2, 3].filter((s) => { const c = toCounts(h.hands[s].length % 3 === 2 ? h.hands[s].slice(0, -1) : h.hands[s]); return waits(c, h.melds[s].length).length > 0; });
    const deltas = [0, 0, 0, 0];
    if (ten.length && ten.length < 4) for (let s = 0; s < 4; s++) deltas[s] = ten.includes(s) ? 3000 / ten.length : -3000 / (4 - ten.length);
    for (let s = 0; s < 4; s++) g.points[s] += deltas[s];
    endHand(r, { type: 'draw', tenpai: ten, deltas, dora: h.dora }, ten.includes(g.dealer));
  }
  function nextHand(r) {
    const g = r.g; const h = g.h; if (!h || h.phase !== 'end' || r.status !== 'play') return;
    if (h.result.type === 'draw') { g.honba++; if (!h.renchan) { g.dealer = (g.dealer + 1) % 4; g.handNo++; } } else if (h.renchan) g.honba++; else { g.honba = 0; g.dealer = (g.dealer + 1) % 4; g.handNo++; }
    if (g.handNo >= 4 || g.points.some((p) => p < 0)) {
      r.status = 'done'; r.endedAt = now();
      g.ranking = [0, 1, 2, 3].sort((a, b) => g.points[b] - g.points[a] || a - b);
      g.h.phase = 'over'; broadcast(r); return;
    }
    startHand(r);
  }

  const api = {
    setOnEnd(f) { endHook = f; },
    // 再起動のまえの部屋を戻す。止まっていた局面に合わせて、続きのタイマーを掛け直す
    async restore() {
      for (const r of await keep.load()) {
        if (rooms.has(r.id)) continue;
        rooms.set(r.id, r);
        if (r.status !== 'play' || !r.g?.h) continue;
        const h = r.g.h;
        if (h.phase === 'act') scheduleTurn(r);
        else if (h.phase === 'ron') later(r, ronTimeout, () => { for (const x of Object.values(r.g.h.ron || {})) if (x.decision == null) x.decision = 'pass'; resolveRon(r); });
        else if (h.phase === 'call') later(r, callTimeout, () => { for (const x of Object.values(r.g.h.calls || {})) if (!x.decision) x.decision = { kind: 'pass' }; resolveCall(r); });
        else if (h.phase === 'end') later(r, 1500, () => nextHand(r));
      }
    },
    WINDS,
    create(user, title) {
      if (rooms.size >= MAX_ROOMS) return null;
      const id = crypto.randomBytes(5).toString('hex');
      const r = { id, title, status: 'wait', players: [{ id: user.id, name: user.display_name || user.username }, null, null, null], conns: new Set(), hostId: user.id, g: null, updatedAt: now() };
      rooms.set(id, r); return r;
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
      if (r.status !== 'wait') return '対局はもう始まっています。';
      if (r.players.some((p) => p && p.id === user.id)) return 'すでに参加しています。';
      const i = r.players.findIndex((p) => !p); if (i < 0) return '席がいっぱいです。';
      r.players[i] = { id: user.id, name: user.display_name || user.username }; broadcast(r); return null;
    },
    act(r, uid, body) {
      const s = r.players.findIndex((p) => p && !p.cpu && p.id === uid);
      const t = body.type;
      if (t === 'start') {
        if (r.status !== 'wait' || r.hostId !== uid) return '開始できません。';
        let n = 0; for (let i = 0; i < 4; i++) if (!r.players[i]) { n++; r.players[i] = { id: -1 - i, name: `CPU${n}`, cpu: true }; }
        r.status = 'play'; r.g = { handNo: 0, dealer: 0, honba: 0, sticks: 0, points: [25000, 25000, 25000, 25000], h: null };
        startHand(r); return null;
      }
      if (t === 'cancel') {
        if (r.status !== 'wait' || r.hostId !== uid) return '取り消せません。';
        for (const c of r.conns) { try { c.res.write('event: gone\ndata: {}\n\n'); c.res.end(); } catch { /* 切れた接続 */ } }
        rooms.delete(r.id); keep.forget(r.id); return null;
      }
      if (t === 'leave') {
        if (r.status === 'wait' && s > 0) { r.players[s] = null; broadcast(r); return null; }
        if (r.status === 'play' && s >= 0) { r.players[s] = { id: -1 - s, name: `${r.players[s].name}(CPU)`, cpu: true }; const h = r.g.h; if (h.phase === 'ron' && h.ron?.[s]) { h.ron[s].decision = 'ron'; } if (h.phase === 'call' && h.calls?.[s] && !h.calls[s].decision) { h.calls[s].decision = { kind: 'pass' }; resolveCallIfDone(r); } else if (h.phase === 'ron') resolveRonIfDone(r); else if (h.phase === 'act' && h.turn === s) scheduleTurn(r); broadcast(r); if (r.players.every((p) => p.cpu)) { rooms.delete(r.id); keep.forget(r.id); } return null; }
        return '抜けられません。';
      }
      if (s < 0 || r.status !== 'play') return '対局中ではありません。';
      const h = r.g.h;
      if (t === 'discard') { return discard(r, s, Number(body.tile), !!body.riichi); }
      if (t === 'tsumo') { if (h.phase !== 'act' || h.turn !== s || !h.tsumoRes) return 'ツモあがりできません。'; win(r, { winner: s, loser: null, tsumo: true, res: h.tsumoRes }); return null; }
      if (t === 'ron' || t === 'pass') {
        if (h.phase !== 'ron' || !h.ron?.[s] || h.ron[s].decision) return '操作できません。';
        h.ron[s].decision = t === 'ron' ? 'ron' : 'pass'; broadcast(r); resolveRonIfDone(r); return null;
      }
      if (t === 'kan') return selfKan(r, s, Number(body.tile));
      if (t === 'call') {
        const x = h.phase === 'call' && h.calls?.[s]; if (!x || x.decision) return '操作できません。';
        const k = body.kind; const o = x.opts;
        if (k === 'pass') x.decision = { kind: 'pass' };
        else if (k === 'pon' && o.pon) x.decision = { kind: 'pon' };
        else if (k === 'kan' && o.kan) x.decision = { kind: 'kan' };
        else if (k === 'chi') { const use = (body.use || []).map(Number); const okc = o.chi.find((c) => c[0] === Math.min(...use) && c[1] === Math.max(...use)); if (!okc) return 'その形ではチーできません。'; x.decision = { kind: 'chi', use: okc }; }
        else return 'その鳴きはできません。';
        broadcast(r); resolveCallIfDone(r); return null;
      }
      if (t === 'next') {
        if (h.phase !== 'end') return null; h.ready.add(s);
        const humans = r.players.map((p, i) => (p && !p.cpu ? i : -1)).filter((i) => i >= 0);
        if (humans.every((i) => h.ready.has(i))) nextHand(r); else broadcast(r);
        return null;
      }
      return '不明な操作です。';
    },
  };
  function resolveRonIfDone(r) { const h = r.g.h; if (h.ron && Object.values(h.ron).every((x) => x.decision)) resolveRon(r); }
  return api;
}
module.exports = { createMahjong };
