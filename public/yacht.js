// ヨット: CSSの3Dで作ったサイコロ。局面はサーバーから流れてくる(サイコロもサーバーが振る)。
(() => {
  const root = document.querySelector('[data-yacht]'); if (!root) return;
  const RID = root.dataset.room; const $ = (s) => root.querySelector(s);
  const NAMES = JSON.parse(root.dataset.names); const CATS = JSON.parse(root.dataset.cats); const HELP = JSON.parse(root.dataset.help);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 出したい目を正面に向けるための回転(度)
  const FACE = { 1: [0, 0], 6: [0, 180], 2: [-90, 0], 5: [90, 0], 3: [0, -90], 4: [0, 90] };
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const POS = { 1: 'f1', 2: 'f2', 3: 'f3', 4: 'f4', 5: 'f5', 6: 'f6' };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let st = null; let prev = null; let busy = false; let dice = null; const spins = [0, 0, 0, 0, 0];

  const api = (path, body) => fetch(`/games/yacht/r/${RID}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const act = async (body) => { if (busy) return; busy = true; const r = await api('action', body); busy = false; if (!r.ok) hint(r.error || '操作できません。', true); };
  const hint = (t, bad) => { const h = $('[data-hint]'); h.textContent = t || ''; h.classList.toggle('bad', !!bad); };

  const cube = () => `<div class="die"><div class="cube">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="face ${POS[n]}">${Array.from({ length: 9 }, (_, i) => `<i${PIPS[n].includes(i) ? ' class="p"' : ''}></i>`).join('')}</div>`).join('')}</div></div>`;
  function buildDice() {
    const stage = $('[data-stage]'); stage.innerHTML = [0, 1, 2, 3, 4].map((i) => `<button type="button" class="die-btn" data-die="${i}" aria-label="サイコロ${i + 1}">${cube()}<span class="die-tag">キープ</span></button>`).join('');
    dice = [...stage.querySelectorAll('.die-btn')];
    dice.forEach((b, i) => b.addEventListener('click', () => { if (canAct() && st.rolled && st.rollsLeft > 0) act({ type: 'hold', i }); }));
    const half = () => { const w = dice[0].getBoundingClientRect().width; root.style.setProperty('--h', `${w / 2}px`); };
    half(); addEventListener('resize', half);
    dice.forEach((b, i) => setDie(i, 1, false));
  }
  function setDie(i, val, spin) {
    const cube = dice[i].querySelector('.cube'); const [rx, ry] = FACE[val];
    if (spin && !reduce) spins[i] += 2;
    const ex = spins[i] * 360; const ey = spins[i] * 360;
    cube.style.transition = reduce ? 'none' : `transform ${0.8 + i * 0.06}s cubic-bezier(.2,.8,.25,1)`;
    cube.style.transform = `rotateX(${rx + ex}deg) rotateY(${ry + ey}deg)`;
  }
  const canAct = () => st && st.status === 'play' && st.you >= 0 && st.turn === st.you;

  function sheet() {
    const me = st.you; const names = st.players.map((p) => (p ? p.name : '?'));
    const cell = (s, c) => {
      const v = st.scores[s][c];
      if (v !== undefined) return `<td class="done">${v}</td>`;
      if (s === me && canAct() && st.options && c in st.options) return `<td class="pick"><button type="button" data-cat="${c}">${st.options[c]}</button></td>`;
      return '<td></td>';
    };
    const head = `<tr><th></th>${names.map((n, s) => `<th class="${st.turn === s && st.status === 'play' ? 'turn' : ''}${s === me ? ' me' : ''}">${esc(n)}</th>`).join('')}</tr>`;
    const rows = CATS.map((c) => `<tr><th title="${esc(HELP[c] || '')}">${NAMES[c]}${HELP[c] ? `<small>${esc(HELP[c])}</small>` : ''}</th>${cell(0, c)}${cell(1, c)}</tr>`).join('');
    $('[data-sheet]').innerHTML = `<table>${head}${rows}<tr class="sum"><th>合計</th><td>${st.totals[0]}</td><td>${st.totals[1]}</td></tr></table>`;
    root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => act({ type: 'score', cat: b.dataset.cat })));
  }

  function render() {
    if (!dice) buildDice();
    const rolling = prev && st.rollSeq !== prev.rollSeq;
    for (let i = 0; i < 5; i++) {
      const was = prev && prev.rolled && prev.held[i] && prev.rollSeq === st.rollSeq - 1;
      const changed = !prev || prev.dice[i] !== st.dice[i];
      setDie(i, st.dice[i], rolling && !was && st.rolled);
      if (rolling && !was && st.rolled) { dice[i].classList.remove('rolling'); void dice[i].offsetWidth; dice[i].classList.add('rolling'); }
      if (!rolling && !changed) { /* 同じ目のまま */ }
      dice[i].classList.toggle('held', !!st.held[i] && st.rolled);
      dice[i].classList.toggle('idle', !st.rolled);
      dice[i].disabled = !(canAct() && st.rolled && st.rollsLeft > 0);
    }
    const roll = $('[data-roll]');
    const mine = canAct();
    roll.disabled = !(mine && st.rollsLeft > 0);
    roll.hidden = st.status !== 'play' || st.you < 0;
    roll.textContent = st.rolled ? `もう一度振る(あと${st.rollsLeft}回)` : '振る';
    $('[data-status]').textContent = st.status === 'wait' ? 'ほかのメンバーを待っています' : st.status === 'done' ? '終局' : `${st.round}ラウンド目 / 12`;
    if (st.status === 'play') {
      if (st.you < 0) hint(`${st.players[st.turn].name} の番を見ています`);
      else if (mine) hint(!st.rolled ? 'サイコロをはじく、端末を振る、またはボタンで振ってください' : st.rollsLeft > 0 ? 'キープしたい目をタップして、振り直す(はじく・端末を振る・ボタン)か、下の表で役を選びます' : '表から、点を入れる役を選んでください');
      else hint(`${st.players[st.turn].name} の番です`);
    } else if (st.status === 'wait') hint(st.you >= 0 ? '' : '参加すると始まります');
    else hint('');
    $('[data-resign]').hidden = !(st.status === 'play' && st.you >= 0);
    $('[data-cancel]').hidden = !(st.status === 'wait' && st.host);
    sheet();
    const res = $('[data-result]');
    if (st.status === 'done' && st.result) {
      const w = st.result.winner; const t = st.result.totals;
      const title = w === null ? '引き分け' : st.you < 0 ? `${st.players[w].name} の勝ち` : w === st.you ? '勝ち！' : '負け…';
      res.hidden = false;
      res.innerHTML = `<h2>${title}</h2><p>${esc(st.players[0].name)} ${t[0]}点 ・ ${esc(st.players[1].name)} ${t[1]}点${st.result.resigned ? '(投了)' : ''}</p>`;
    } else res.hidden = true;
    prev = JSON.parse(JSON.stringify(st));
  }

  const doRoll = () => { if (canAct() && st.rollsLeft > 0) act({ type: 'roll' }); };
  $('[data-roll]').addEventListener('click', () => {
    doRoll();
    // iPhoneは、最初にタップして許可すると、端末を振って転がせる
    if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission && !shake.on) DeviceMotionEvent.requestPermission().then((r) => { if (r === 'granted') shake.start(); }).catch(() => {});
  });
  // 指ではじく(上下にスワイプ)と転がる
  const stage = $('[data-stage]'); let sy = null; let sx = null; let moved = false;
  stage.addEventListener('pointerdown', (e) => { sy = e.clientY; sx = e.clientX; moved = false; });
  stage.addEventListener('pointermove', (e) => { if (sy !== null && Math.hypot(e.clientX - sx, e.clientY - sy) > 36) moved = true; });
  const end = () => { if (moved) { doRoll(); } sy = null; };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', () => { sy = null; });
  stage.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  stage.style.touchAction = 'pan-y';
  // 端末を振る
  const shake = { on: false, last: 0, start() {
    if (this.on) return; this.on = true;
    addEventListener('devicemotion', (e) => {
      const a = e.accelerationIncludingGravity; if (!a) return;
      const m = Math.abs(a.x || 0) + Math.abs(a.y || 0) + Math.abs(a.z || 0);
      if (m > 38 && Date.now() - this.last > 1200) { this.last = Date.now(); doRoll(); }
    });
  } };
  if (typeof DeviceMotionEvent !== 'undefined' && !DeviceMotionEvent.requestPermission) shake.start();
  $('[data-resign]').addEventListener('click', () => { if (confirm('投了しますか？')) act({ type: 'resign' }); });
  $('[data-cancel]').addEventListener('click', async () => { const r = await api('action', { type: 'cancel' }); if (r.ok) location.href = '/games/yacht'; });

  const connect = () => {
    const es = new EventSource(`/games/yacht/r/${RID}/events`);
    es.addEventListener('state', (e) => { st = JSON.parse(e.data); render(); });
    es.addEventListener('gone', () => { es.close(); location.href = '/games/yacht'; });
  };
  (async () => {
    if (root.dataset.join) { const r = await api('join'); if (!r.ok) hint(r.error, true); }
    connect();
  })();
})();
