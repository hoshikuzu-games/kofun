// ヨット: 木の机の上の赤いトレイで、3Dのサイコロを振る。局面はサーバーから流れてくる(サイコロもサーバーが振る)。
(() => {
  const root = document.querySelector('[data-yacht]'); if (!root) return;
  const RID = root.dataset.room; const $ = (s) => root.querySelector(s);
  const NAMES = JSON.parse(root.dataset.names); const CATS = JSON.parse(root.dataset.cats); const HELP = JSON.parse(root.dataset.help);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FACE = { 1: [0, 0], 6: [0, 180], 2: [-90, 0], 5: [90, 0], 3: [0, -90], 4: [0, 90] };
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = $('[data-stage]'); const cupEl = $('[data-cup]');
  const SLOT = (i) => ({ l: 10.5 + i * 16.2, t: 10.4 });
  const CUP = { cx: 74, cy: 73 };
  let ready = false; let readyKey = '';
  let off = { l: 0, t: 0, a: 0, amp: 0 }; let lastPt = null;
  let strength = 0;
  let shaking = false; let shakeTimer = 0; let lockUntil = 0;
  let st = null; let prev = null; let busy = false; let dice = null; let sel = null;
  const spins = [0, 0, 0, 0, 0]; const felt = [null, null, null, null, null]; let cupPos = null;

  const api = (path, body) => fetch(`/games/yacht/r/${RID}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const act = async (body) => { if (busy) return; busy = true; const r = await api('action', body); busy = false; if (!r.ok) hint(r.error || '操作できません。', true); };
  const hint = (t, bad) => { const h = $('[data-hint]'); h.textContent = t || ''; h.classList.toggle('bad', !!bad); };
  const canAct = () => st && st.status === 'play' && st.you >= 0 && st.turn === st.you;

  // ---- サイコロの位置 ----
  // 着地点をシャッフル。振り直すときはキープ済みの戻り先も予約しておく。
  const spots = [[11,33],[36,31],[63,34],[15,62],[39,64]];
  function newFelt(i) {
    const [l,t] = spots[i];
    return {l:l+Math.random()*4-2,t:t+Math.random()*6-3,z:Math.random()*40-20};
  }
  const newCup = () => Array.from({length:5},(_,i)=>{
    const a=2*Math.PI*i/5;
    return {l:CUP.cx-7+8*Math.cos(a),t:CUP.cy-7+8*Math.sin(a),z:i*27};
  });

  const cube = () => `<div class="die"><div class="cube">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="face f${n}">${Array.from({ length: 9 }, (_, i) => `<i${PIPS[n].includes(i) ? ' class="p"' : ''}></i>`).join('')}</div>`).join('')}</div></div>`;
  function buildDice() {
    for (let i = 0; i < 5; i++) { const sl = document.createElement('i'); sl.className = 'y-slot'; sl.style.left = `${SLOT(i).l}%`; sl.style.top = `${SLOT(i).t}%`; stage.appendChild(sl); }
    dice = [0, 1, 2, 3, 4].map((i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'die-btn incup'; b.dataset.die = i; b.setAttribute('aria-label', `サイコロ${i + 1}`); b.innerHTML = cube(); stage.appendChild(b); b.addEventListener('click', () => { if (moved) return; if (canAct() && st.rolled && st.rollsLeft > 0) act({ type: 'hold', i }); }); return b; });
    const half = () => { const w = dice[0].offsetWidth; stage.style.setProperty('--h', `${w / 2}px`); };
    half(); addEventListener('resize', half);
    cupPos = newCup();
    dice.forEach((d, i) => { put(i, cupPos[i]); setFace(i, 1, false); });
  }
  const put = (i, p) => { dice[i].style.left = `${p.l}%`; dice[i].style.top = `${p.t}%`; dice[i].querySelector('.die').style.setProperty('--z', `${p.z || 0}deg`); };
  function setFace(i, val, spin) {
    const cb = dice[i].querySelector('.cube'); const [rx, ry] = FACE[val];
    if (spin && !reduce) spins[i] += 2;
    const e = spins[i] * 360;
    cb.style.transition = reduce ? 'none' : `transform ${0.75 + i * 0.07}s cubic-bezier(.2,.8,.25,1)`;
    cb.style.transform = `rotateX(${rx + e}deg) rotateY(${ry + e}deg)`;
  }

  // ---- 点数表 ----
  function sheet() {
    const me = st.you; const names = st.players.map((p) => (p ? p.name : '?'));
    const cell = (s, c) => {
      const v = st.scores[s][c];
      if (v !== undefined) return `<td class="done">${v}</td>`;
      if (s === me && canAct() && st.options && c in st.options) return `<td class="pick${sel === c ? ' sel' : ''}${st.tip && st.tip.cat === c ? ' rec' : ''}"><button type="button" data-cat="${c}">${st.options[c]}</button></td>`;
      return `<td class="${st.status === 'play' && st.turn === s ? 'cur' : ''}"></td>`;
    };
    const row = (c) => `<tr><th>${NAMES[c]}<small>${esc(HELP[c])}</small></th>${cell(0, c)}${cell(1, c)}</tr>`;
    const head = `<thead><tr><th class="tn">ターン ${Math.min(st.round, 12)}/12</th>${names.map((n, s) => `<th class="who${st.turn === s && st.status === 'play' ? ' turn' : ''}">${esc(n)}${s === me ? '<br>(あなた)' : ''}</th>`).join('')}</tr></thead>`;
    const bonusCell = (s) => (st.upper[s] >= 63 ? '<td class="done">+35</td>' : `<td>あと${63 - st.upper[s]}</td>`);
    $('[data-sheet]').innerHTML = `<table>${head}<tbody>${CATS.slice(0, 6).map(row).join('')}
      <tr class="sub"><th>小計</th><td>${st.upper[0]}/63</td><td>${st.upper[1]}/63</td></tr>
      <tr class="bonus"><th>ボーナス +35<small>エース〜シックスの合計が63点以上</small></th>${bonusCell(0)}${bonusCell(1)}</tr>
      <tr class="gap"><td colspan="3"></td></tr>
      ${CATS.slice(6).map(row).join('')}
      <tr class="sum"><th>合計</th><td>${st.totals[0]}</td><td>${st.totals[1]}</td></tr></tbody></table>`;
    const quick=$('[data-quick]');
    const options=canAct() && st.rolled && st.options ? Object.entries(st.options).sort((a,b)=>b[1]-a[1]) : [];
    quick.hidden=!options.length;
    quick.innerHTML=options.slice(0,3).map(([cat,points])=>
      `<button type="button" data-cat="${cat}" aria-pressed="${sel===cat}"><span>${esc(NAMES[cat])}</span><b>${points}点</b></button>`
    ).join('');
    root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
      if (sel === b.dataset.cat) return act({ type: 'score', cat: b.dataset.cat });
      sel = b.dataset.cat; render(true);
    }));
  }

  // ---- 画面全体 ----
  // ---- 役がそろったときの演出 (ヨットは紙ふぶき) ----
  const fx = (() => { const d = document.createElement('div'); d.className = 'y-fx'; d.hidden = true; stage.append(d); return d; })();
  let fxTimer = 0;
  const celebrate = (vals) => {
    const cnt = [0, 0, 0, 0, 0, 0, 0]; vals.forEach((v) => { cnt[v] += 1; });
    const has = (a) => a.every((n) => cnt[n] > 0);
    let kind = null;
    if (cnt.some((c) => c === 5)) kind = { id: 'yacht', text: 'ヨット!', sub: '5つとも同じ目!', confetti: 56 };
    else if (has([1, 2, 3, 4, 5]) || has([2, 3, 4, 5, 6])) kind = { id: 'bstr', text: 'ビッグストレート!', sub: '5つ連続', confetti: 26 };
    else if (cnt.some((c) => c === 4)) kind = { id: 'four', text: 'フォーダイス!', sub: '同じ目が4つ', confetti: 0 };
    else if (cnt.some((c) => c === 3) && cnt.some((c) => c === 2)) kind = { id: 'full', text: 'フルハウス!', sub: '3つ + 2つ', confetti: 0 };
    else if (has([1, 2, 3, 4]) || has([2, 3, 4, 5]) || has([3, 4, 5, 6])) kind = { id: 'sstr', text: 'スモールストレート', sub: '4つ連続', confetti: 0 };
    if (!kind) return;
    clearTimeout(fxTimer);
    const colors = ['#e2a700', '#d6336c', '#2f9e5e', '#2a6bd1', '#fff'];
    const bits = reduce ? '' : Array.from({ length: kind.confetti }, () => `<i style="left:${Math.random() * 100}%;background:${colors[Math.floor(Math.random() * colors.length)]};--dx:${(Math.random() - 0.5) * 120}px;--r:${Math.floor(Math.random() * 720)}deg;animation-delay:${(Math.random() * 0.5).toFixed(2)}s;animation-duration:${(1.5 + Math.random() * 1.2).toFixed(2)}s"></i>`).join('');
    fx.className = `y-fx ${kind.id}`; fx.hidden = false;
    fx.innerHTML = `${bits}<div class="y-fx-text"><b>${kind.text}</b><small>${kind.sub}</small></div>`;
    fxTimer = setTimeout(() => { fx.hidden = true; fx.innerHTML = ''; }, kind.id === 'yacht' ? 2800 : 1900);
  };

  root._celebrate = celebrate; // 動作確認用
  function render(local) {
    if (!dice) buildDice();
    $('[data-tally]').innerHTML = st.players.map((p,i)=>
      `<span class="${st.status==='play' && st.turn===i?'active':''}"><b>${esc(p?.name || '募集中')}</b><strong>${st.totals[i]}</strong></span>`
    ).join(`<small>${Math.min(12,st.round)} / 12</small>`);

    // 振るたびに「次へ」を押すまで、次は振れない (キープしようとして、うっかり振ってしまわないように)
    const turnKey = `${st.id}:${st.round}:${st.turn}:${st.status}:${st.rollSeq}`;
    if (turnKey !== readyKey) { readyKey = turnKey; ready = !st.rolled; }
    if (!local && prev && (prev.round !== st.round || prev.turn !== st.turn || prev.rollSeq !== st.rollSeq || prev.status !== st.status)) sel = null;
    if (sel && !(st.options && sel in st.options)) sel = null;
    const rolling = !local && prev && st.rollSeq !== prev.rollSeq && st.rolled;
    if (rolling) window.kofunSE?.play('roll');
    if (!local && prev && st.status==='done' && prev.status!=='done') window.kofunSE?.play('finish');
    if (!local && prev?.rolled && st.rolled && !rolling && st.held.some((v,i)=>v!==prev.held[i])) window.kofunSE?.play('wood');
    if (rolling) { lockUntil = Date.now() + 1100; const seq = st.rollSeq; setTimeout(() => { render(true); if (st && st.rollSeq === seq) celebrate(st.dice); }, 1150); }
    stage.classList.toggle('rolling', Date.now() < lockUntil && !reduce);
    const newTurn = !local && (!prev || prev.round !== st.round || prev.turn !== st.turn);
    if (newTurn && !st.rolled) {
      for(let i=spots.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [spots[i],spots[j]]=[spots[j],spots[i]];
      }
      cupPos = newCup(); felt.fill(null); }
    for (let i = 0; i < 5; i++) {
      const wasHeld = prev && prev.rolled && prev.held[i];
      let p;
      if (!st.rolled) p = cupPos[i];
      else if (st.held[i]) p = { ...SLOT(i), z: 0 };
      else {
        if (rolling && !wasHeld || !felt[i]) { felt[i] = newFelt(i); }
        p = felt[i];
      }
      if (shaking && !st.held[i]) continue;
      dice[i].classList.toggle('incup', !st.rolled);
      if (rolling && !wasHeld && !st.held[i]) { // カップから飛び出す
        dice[i].style.transition = 'none'; put(i, { l: CUP.cx - 7, t: CUP.cy - 7, z: 0 });
        void dice[i].offsetWidth; dice[i].style.transition = '';
        if (!reduce) {
          // 指で振った強さを最初の跳ね上がりに反映。出目はサーバーの確定値。
          const arc = 32 + 36*strength + 4*i;
          const frames = Array.from({length:31},(_,j)=>{
            const t=j/30;
            const [u,h]= t<.6 ? [t/.6,arc] : t<.87 ? [(t-.6)/.27,arc*.24] : [(t-.87)/.13,arc*.055];
            return {translate:'0 '+(-4*u*(1-u)*h)+'%', offset:t};
          });
          dice[i].querySelector('.die').animate(frames,{duration:720+i*65});
          cupEl.classList.remove('shake'); void cupEl.offsetWidth; cupEl.classList.add('shake'); }
      }
      dice[i].dataset.value = st.dice[i];
      dice[i].classList.toggle('kept', !!(st.rolled && st.held[i]));
      dice[i].setAttribute('aria-pressed', String(!!(st.rolled && st.held[i])));
      dice[i].setAttribute('aria-label', st.rolled ? `サイコロ${i+1}、${st.dice[i]}の目` : 'まだ振っていません');
      setFace(i, st.rolled ? st.dice[i] : i+1, rolling && !wasHeld && !st.held[i]);
      put(i, p);
      dice[i].classList.toggle('tip', !!(st.tip && st.rolled && st.tip.hold[i] && !st.held[i] && st.rollsLeft > 0));
      dice[i].disabled = !(canAct() && st.rolled && st.rollsLeft > 0) || Date.now() < lockUntil;
    }
    if (rolling) strength=0;
    const mine = canAct();
    const roll = $('[data-roll]');
    roll.hidden = !(st.status === 'play' && st.you >= 0);
    roll.disabled = !(mine && st.rollsLeft > 0) || gated();
    cupEl.hidden = st.rolled && (!mine || !st.rollsLeft);
    cupEl.classList.toggle('standby',gated() || !mine);
    const nx = $('[data-next]'); nx.hidden = !(st.status === 'play' && gated()); nx.textContent = st.rolled ? `振り直しへ` : 'ターンを始める'; roll.hidden = roll.hidden || nx.hidden === false;
    roll.textContent = st.rolled ? `振る(あと${st.rollsLeft}回)` : '振る';
    $('[data-ok]').hidden = !(mine && sel);
    if (sel) $('[data-ok]').textContent = `「${NAMES[sel]}」に決める`;
    const tip = $('[data-tip]'); tip.hidden = !(st.status === 'play' && st.you >= 0); tip.disabled = !(mine && st.rolled);
    $('[data-left]').textContent = st.status === 'play' ? `あと${st.rollsLeft}回` : '';
    $('[data-status]').textContent = st.status === 'wait' ? '相手を待っています' : st.status === 'done' ? '終局' : '';
    if (st.status === 'wait') hint(st.you >= 0 ? 'ほかのメンバーが参加すると、はじまります。' : '参加すると、はじまります。');
    else if (st.status === 'play') {
      if (st.you < 0) hint(`${st.players[st.turn].name} の番を見ています。`);
      else if (!mine) hint(`${st.players[st.turn].name} の番です。`);
      else if (sel) hint(`「${NAMES[sel]}」に ${st.options[sel]}点 入れます。よければ「決める」を押してください。`);
      else if (gated()) hint(st.rolled ? '残す目をタップ。振り直すか、下の表で役を選べます。' : 'あなたの番です。開始後、カップを押して離すと振れます。');
      else if (!st.rolled) hint('カップを押さえて振り、離すと転がります。');
      else if (st.rollsLeft > 0) hint(st.tip ? (st.tip.hold.every(Boolean) ? 'このままで十分です。★の役を選びましょう。' : '光っているサイコロをキープして、ふり直すのがおすすめです。') : '残したいサイコロをタップすると上の枠に入ります。あとは振り直すか、表の黄色い欄をタップして役を決めます。');
      else hint(st.tip ? `おすすめは「${NAMES[st.tip.cat]}」です(★)。` : 'もう振れません。表の黄色い欄から、点を入れる役を選んでください。点が取れないときは、0点の欄に入れます。');
    } else hint('');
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
    if (!local) prev = JSON.parse(JSON.stringify(st));
  }

  // ---- 操作: ボタン・カップ・はじく・端末を振る ----
  // 自分の番がはじまったら、「次へ」を押すまでは振れない(うっかり振らないように)
  const gated = () => canAct() && st.status === 'play' && st.rollsLeft > 0 && !ready;
  const doRoll = () => { if (canAct() && st.rollsLeft > 0 && !gated()) act({ type: 'roll' }); };
  const shake = { on: false, last: 0, start() {
    if (this.on) return; this.on = true;
    addEventListener('devicemotion', (e) => {
      const a = e.accelerationIncludingGravity; if (!a) return;
      if (Math.abs(a.x || 0) + Math.abs(a.y || 0) + Math.abs(a.z || 0) > 38 && Date.now() - this.last > 1200) { this.last = Date.now(); doRoll(); }
    });
  } };
  const askMotion = () => { if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission && !shake.on) DeviceMotionEvent.requestPermission().then((r) => { if (r === 'granted') shake.start(); }).catch(() => {}); };
  if (typeof DeviceMotionEvent !== 'undefined' && !DeviceMotionEvent.requestPermission) shake.start();
  // カップを押さえている間はずっとシャカシャカ振れて(サイコロには触れない)、はなすと転がり出る
  const shakeStart = () => {
    if (Date.now() < lockUntil || shaking || !canAct() || st.rollsLeft <= 0 || busy || gated()) return;
    window.kofunSE?.play('cup');
    shaking = true; sel = null; cupEl.classList.add('shaking'); off = { l: 0, t: 0, a: 0, amp: 0 }; lastPt = null;
    dice.forEach((d, i) => { if (st.rolled && st.held[i]) return; d.classList.add('incup'); d.disabled = true; });
    if (reduce) return;
    const tick = () => {
      dice.forEach((d, i) => {
        if (st.rolled && st.held[i]) return;
        d.style.transition = 'left .09s linear, top .09s linear, transform .3s';
        // カップの中だけで動く(円の中に収める。強く振っても、はみ出さない)
        const rr = Math.sqrt(Math.random()) * Math.min(4.2, 2.6 + off.amp * 0.05); const an = Math.random() * Math.PI * 2; off.amp *= 0.6;
        put(i, { l: CUP.cx - 7 + off.l + Math.cos(an) * rr, t: CUP.cy - 7 + off.t + Math.sin(an) * rr, z: (Math.random() - 0.5) * 120 });
        const cb = d.querySelector('.cube'); const [rx, ry] = FACE[1 + Math.floor(Math.random() * 6)];
        cb.style.transition = 'transform .1s linear'; cb.style.transform = `rotateX(${rx + spins[i] * 360 + Math.random() * 40}deg) rotateY(${ry + spins[i] * 360 + Math.random() * 40}deg)`;
      });
    };
    tick(); shakeTimer = setInterval(tick, 95);
    if (navigator.vibrate) navigator.vibrate(15);
  };
  const shakeEnd = (cancel) => {
    if (!shaking) return;
    strength = Math.min(1, off.amp/22);
    shaking = false; clearInterval(shakeTimer); cupEl.classList.remove('shaking', 'follow'); cupEl.style.transform = ''; off = { l: 0, t: 0, a: 0, amp: 0 }; lastPt = null;
    dice.forEach((d) => { d.style.transition = ''; });
    if (cancel || !canAct()) { render(true); return; }
    doRoll(); setTimeout(() => { if (st && !busy) render(true); }, 1500);
  };
  const holdBtn = (el) => {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); askMotion(); shakeStart(); });
    el.addEventListener('pointermove', (e) => { // カップをぐるぐる回す指に合わせて、カップもサイコロも動く
      if (!shaking) return;
      const sr = stage.getBoundingClientRect(); const cx = sr.left + sr.width * CUP.cx / 100; const cy = sr.top + sr.height * CUP.cy / 100;
      const dx = e.clientX - cx; const dy = e.clientY - cy; const lim = sr.width * 0.07; const d = Math.hypot(dx, dy) || 1; const m = Math.min(d, lim * 3) / 3;
      const ox = (dx / d) * m; const oy = (dy / d) * m;
      if (lastPt) off.amp = Math.min(30, off.amp + Math.hypot(e.clientX - lastPt.x, e.clientY - lastPt.y) / sr.width * 140);
      lastPt = { x: e.clientX, y: e.clientY };
      off.l = ox / sr.width * 100; off.t = oy / sr.height * 100; off.a = Math.atan2(dy, dx) * 180 / Math.PI;
      cupEl.classList.add('follow'); cupEl.style.transform = `translate(${ox}px, ${oy}px) rotate(${off.a}deg)`;
    });
    el.addEventListener('pointerup', () => shakeEnd(false));
    el.addEventListener('pointercancel', () => shakeEnd(true));
    el.addEventListener('click', (e) => { if (e.detail === 0) doRoll(); }); // キーボード操作
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  holdBtn($('[data-roll]')); holdBtn(cupEl);
  $('[data-next]').addEventListener('click', () => { ready = true; render(true); });
  $('[data-ok]').addEventListener('click', () => { if (sel) act({ type: 'score', cat: sel }); });
  $('[data-tip]').addEventListener('click', () => act({ type: 'hint' }));
  let sy = null; let sx = null; let moved = false;
  stage.addEventListener('pointerdown', (e) => { sy = e.clientY; sx = e.clientX; moved = false; });
  stage.addEventListener('pointermove', (e) => { if (sy !== null && Math.hypot(e.clientX - sx, e.clientY - sy) > 40) moved = true; });
  stage.addEventListener('pointerup', () => { if (moved) { doRoll(); setTimeout(() => { moved = false; }, 50); } sy = null; });
  stage.addEventListener('pointercancel', () => { sy = null; });
  $('[data-resign]').addEventListener('click', () => { if (confirm('投了しますか？')) act({ type: 'resign' }); });
  $('[data-cancel]').addEventListener('click', async () => { const r = await api('action', { type: 'cancel' }); if (r.ok) location.href = '/games/yacht'; });

  // ---- あそびかた ----
  const PAGES = [
    '<h2>ヨットって？</h2><p>5つのサイコロを振って、<b>12種類の「役」</b>を1つずつ埋めていくゲームです。</p><ul><li>ひとり12ターン。1ターンに、サイコロを<b>最大3回</b>まで振れます。</li><li>役を埋めると、その役の点が入ります。12個埋まったら終わり。</li><li>合計点が高い人の勝ちです。</li></ul>',
    '<h2>1ターンの流れ</h2><ol><li><b>カップをふる</b>。ボタン・カップをタップ・画面をはじく・端末を振る、のどれでもOK。</li><li>残したい目の<b>サイコロをタップ</b>。上の「キープ」枠に入ります。もう一度タップで戻せます。</li><li>残りを<b>ふり直し</b>ます(合計3回まで)。</li><li>振り終わったら、表の<b>黄色い欄</b>をタップして点を入れる役を決めます(もう一度タップか「決める」で確定)。</li></ol><p>役は1ゲームに<b>1回ずつ</b>しか使えません。点が取れないときは、使いにくい役に<b>0点</b>を入れて捨てます。</p>',
    '<h2>上の段(エース〜シックス)</h2><p>その数字の目だけを、全部足した点です。</p><ul><li>エース=1の目、デュース=2、トレイ=3、フォー=4、ファイブ=5、シックス=6</li><li>例: 4の目が3つ出たら、フォーに <span class="ex">12点</span></li></ul><p><b>ボーナス</b>: この6つの合計が<b>63点以上</b>なら、<b>+35点</b>。(どの目も3つずつ集めると、ちょうど63点です)</p>',
    '<h2>下の段の役</h2><ul><li><b>チョイス</b>: 条件なし。5つの合計点。困ったときの捨て場所です。</li><li><b>フォーダイス</b>: 同じ目が4つ以上(<span class="ex">4・4・4・4・2</span>)。5つの合計点。</li><li><b>フルハウス</b>: 同じ目3つ+同じ目2つ(<span class="ex">3・3・3・5・5</span>)。5つの合計点。</li><li><b>S.ストレート</b>: 4つ連続(<span class="ex">1・2・3・4</span>など)。15点。</li><li><b>B.ストレート</b>: 5つ連続(<span class="ex">2・3・4・5・6</span>など)。30点。</li><li><b>ヨット</b>: 5つとも同じ目。50点!</li></ul>',
    '<h2>コツ</h2><ul><li>最初は、同じ目がいちばん多いものをキープして振り直すのが基本です。</li><li>迷ったら<b>「ヒント」</b>ボタン。キープするサイコロと、おすすめの役(★)を教えてくれます。</li><li>上の段は「3つずつ」を目安に。ボーナス+35は大きいです。</li><li>ヨットやB.ストレートは出にくいので、後半まで空けておいて、ダメなら0点で捨てましょう。</li><li>この説明は、いつでも右上の「あそびかた」から見られます。</li></ul>',
  ];
  let page = 0;
  const tutShow = () => {
    $('[data-tut-body]').innerHTML = PAGES[page];
    $('[data-tut-dots]').innerHTML = `<span class="y-tut-dots">${PAGES.map((_, i) => `<i class="${i === page ? 'on' : ''}"></i>`).join('')}</span>`;
    $('[data-tut-prev]').style.visibility = page ? 'visible' : 'hidden';
    $('[data-tut-next]').textContent = page === PAGES.length - 1 ? 'はじめる' : 'つぎへ';
  };
  const tutOpen = () => { page = 0; tutShow(); $('[data-tut]').hidden = false; };
  const tutClose = () => { $('[data-tut]').hidden = true; try { localStorage.setItem('kofun:yacht:tut', '1'); } catch { /* 保存できない */ } };
  $('[data-tut-open]').addEventListener('click', tutOpen);
  $('[data-tut-prev]').addEventListener('click', () => { page = Math.max(0, page - 1); tutShow(); });
  $('[data-tut-next]').addEventListener('click', () => { if (page >= PAGES.length - 1) tutClose(); else { page++; tutShow(); } });
  $('[data-tut]').addEventListener('click', (e) => { if (e.target === e.currentTarget) tutClose(); });

  const connect = () => {
    const es = new EventSource(`/games/yacht/r/${RID}/events`);
    es.addEventListener('state', (e) => { st = JSON.parse(e.data); render(); });
    es.addEventListener('gone', () => { es.close(); location.href = '/games/yacht'; });
  };
  (async () => {
    if (root.dataset.join) { const r = await api('join'); if (!r.ok) hint(r.error, true); }
    connect();
    try { if (!localStorage.getItem('kofun:yacht:tut')) tutOpen(); } catch { /* 初回表示のみ */ }
  })();
})();
