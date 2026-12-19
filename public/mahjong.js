// 麻雀: 手牌をタップして切る。局面はサーバーから流れてくる。
(() => {
  const root = document.querySelector('[data-mj]'); if (!root) return;
  const RID = root.dataset.mj; const $ = (s) => root.querySelector(s);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MAN = '一二三四五六七八九'; const HON = ['東', '南', '西', '北', '白', '發', '中']; const WIND = ['東', '南', '西', '北'];
  let st = null; let sel = null; let selectedIndex = -1; let riichiMode = false; let busy = false;

  // 牌面は34種。小さい河でも柄が潰れないよう、各図柄は一度だけ生成。
  const marks = ['','4','17','048','0268','02468','023568','0123568','01235678','012345678'];
  const patterns = Array.from({length:18},(_,index)=>{
    const n = index%9+1, bamboo = index>=9;
    const parts = [...marks[n]].map((k,i)=>{
      const x=12+k%3*18, y=16+Math.floor(k/3)*24;
      const ink = (n===5 && k==='4') || (n===9 && k>=3 && k<=5) || n===1 ? '#bb2735' :
        (bamboo ? i%3===1 : i%2===0) ? '#0d795b' : '#153960';
      const size=n===1 ? 2.6 : n<4 ? 1.23 : 1;
      const mark=bamboo
        ? '<path d="M-5 -10H5L4 -2H6V2H4L5 10H-5L-4 2H-6V-2H-4Z"/><path d="M-2 -8V8" stroke="#f9f2d4" stroke-width="1.5"/>'
        : '<circle r="8"/><circle r="4.6" fill="none" stroke="#fff6d9" stroke-width="1.8"/><circle r="1.5" fill="#fff6d9"/>';
      return `<g transform="translate(${x} ${y}) scale(${size})" fill="${ink}">${mark}</g>`;
    }).join('');
    return `<svg viewBox="0 0 60 80" aria-hidden="true">${parts}</svg>`;
  });
  const tile = (t, cls = '', extra = '') => {
    if (t >= 9 && t < 27) return `<span class="mj pattern ${cls}" title="${tn(t)}" ${extra}>${patterns[t-9]}<small>${t%9+1}</small></span>`;
    if (t < 9) return `<span class="mj s0 ${cls}" ${extra}><i>${MAN[t]}</i><b>萬</b></span>`;
    return `<span class="mj h h${t - 27} ${cls}" ${extra}><i>${HON[t - 27]}</i></span>`;
  };
  const api = (path, body) => fetch(`/games/mahjong/${RID}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const msg = (t, bad) => { const m = $('[data-msg]'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); };
  const send = async (body) => { if (busy) return; busy = true; const r = await api('action', body); busy = false; if (!r.ok) msg(r.error || '操作できません。', true); };

  const tn = (t) => (t < 27 ? `${t % 9 + 1}${['萬', '筒', '索'][Math.floor(t / 9)]}` : HON[t - 27]);
  const river = (rv, dir, isLast, drop) => `<div class="mj-river ${dir}">${rv.map((x, i) => tile(x.t, `sm face-${x.t} ${x.r ? 'rch' : ''} ${x.called ? 'called' : ''} ${isLast && i === rv.length - 1 && !x.called ? `last${drop ? ' drop' : ''}` : ''}`)).join('')}</div>`;
  // 鳴いた面子(順子・刻子・槓子)。暗槓は両端を伏せる
  const meldHtml = (m) => {
    const ts = m.k === 's' ? [m.t, m.t + 1, m.t + 2] : Array(m.k === 'k' ? 4 : 3).fill(m.t);
    return `<span class="mj-meld">${ts.map((t, i) => (m.k === 'k' && !m.open && (i === 0 || i === 3) ? '<span class="mj sm back"></span>' : tile(t, 'sm'))).join('')}</span>`;
  };
  const melds = (ms) => (ms && ms.length ? `<div class="mj-melds">${ms.map(meldHtml).join('')}</div>` : '');
  const lab = (s, pos) => {
    const p = st.players[s]; const sd = st.seats && st.seats[s];
    return `<div class="mj-lab ${pos} ${st.turn === s && st.phase === 'act' ? 'turn' : ''}"><b>${esc(p ? p.name : '空席')}</b><span class="mj-wind">${sd ? WIND[sd.wind] : ''}${sd && st.round.dealer === s ? '(親)' : ''}</span><em>${st.points ? st.points[s] : 25000}</em>${sd && sd.riichi ? '<u>リーチ</u>' : ''}</div>`;
  };
  const backs = (n) => `<div class="mj-backs">${'<span class="mj sm back"></span>'.repeat(Math.min(n, 14))}</div>`;
  // 卓の盤面(雀魂風): 卓を斜めから見たCSS 3D。席ごとに「手前向きの絵」を回して置くので、河や副露は各自の向きになる
  const ROT = [0, -90, 180, 90];
  let dropKey = ''; let lastTable = null;
  const table = (base) => {
    const sd = st.seats;
    const key = sd && st.last != null ? `${st.round.name}:${st.round.honba}:${st.last}:${sd[st.last].river.length}` : ''; const drop = key !== dropKey; dropKey = key;
    // 牌山: 残りの枚数ぶんの山(2段)を、席の順に並べる
    const stacks = Math.ceil((st.wall || 0) / 2); const walls = [0, 1, 2, 3].map((i) => Math.min(17, Math.floor((stacks + 3 - i) / 4))); const order = [base, (base + 1) % 4, (base + 2) % 4, (base + 3) % 4];
    const seat = (s, i) => sd ? `<div class="mj3d-seat" style="--r:${ROT[i]}deg;--cz:${-ROT[i]}deg">
        <div class="mj3d-wall">${'<span class="wl"><i></i><b></b></span>'.repeat(walls[i])}</div>
        ${sd[s].riichi ? '<span class="mj3d-stick"></span>' : ''}
        <div class="mj3d-river">${river(sd[s].river, 'h', st.last === s, drop).replace('class="mj-river h"', 'class="mj-river"')}</div>
        ${sd[s].melds.length ? `<div class="mj3d-melds">${sd[s].melds.map(meldHtml).join('')}</div>` : ''}
        ${i ? `<div class="mj3d-st">${'<span class="st"><i class="a"></i><i class="b"></i><i class="c"></i><i class="d"></i><i class="e"></i></span>'.repeat(Math.min(sd[s].count, 14))}</div>` : ''}
        <span class="mj3d-wind ${st.turn === s && st.phase === 'act' ? 'on' : ''}">${WIND[sd[s].wind]}</span>
      </div>` : '';
    const tags = order.map((s, i) => `<div class="mj3d-tag t${i}">${lab(s, 'h')}</div>`).join('');
    return `<div class="mj3d">
      <div class="mj3d-board">
        <div class="mj3d-center"><b>${st.round.name}</b>${st.round.honba ? `<span>${st.round.honba}本場</span>` : ''}<span>残り ${st.wall ?? 0}</span><span>供託 ${st.round.sticks}</span></div>
        ${order.map(seat).join('')}
      </div>
      ${tags}
      <div class="mj3d-dora"><small>ドラ</small><span>${(st.dora || []).map((t) => tile(t, 'sm')).join('')}</span></div>
    </div>`;
  };

  const angle = document.createElement('button');
  angle.type = 'button';
  angle.dataset.view = '';
  angle.className = 'secondary';
  angle.textContent = '真上から見る';
  angle.onclick = () => {
    angle.textContent = root.classList.toggle('overhead') ? '立体に戻す' : '真上から見る';
  };
  root.querySelector('h1').append(angle);

  function renderWait() {
    const el = $('[data-info]'); el.innerHTML = '';
    $('[data-seats]').innerHTML = '';
    $('[data-me]').innerHTML = `<div class="mj-lobby">${[0, 1, 2, 3].map((s) => `<div class="mj-who"><b>${st.players[s] ? esc(st.players[s].name) : '空席(CPUが入ります)'}</b></div>`).join('')}</div>`;
    msg(st.you >= 0 ? '参加者を待っています。開始すると、空いた席はCPUになります。' : '参加すると、席に着きます。');
    let c = '';
    if (st.you < 0) c = '<button type="button" data-act="join">参加する</button>';
    else if (st.host) c = '<button type="button" data-act="start">開始する</button> <button type="button" class="secondary" data-act="cancel">部屋をやめる</button>';
    else c = '<button type="button" class="secondary" data-act="leave">席を立つ</button>';
    $('[data-controls]').innerHTML = c; $('[data-result]').hidden = true;
  }
  function render() {
    angle.hidden = st.status === 'wait';
    if (angle.hidden) return renderWait();
    const me = st.you; const base = me >= 0 ? me : 0;
    $('[data-info]').innerHTML = '';
    if (lastTable && lastTable !== st && lastTable.seats && st.seats) {
      for (const [i,seat] of st.seats.entries()) {
        const before=lastTable.seats[i];
        const meld=seat.melds.length>before.melds.length && seat.melds.at(-1);
        const label=seat.riichi && !before.riichi ? 'リーチ' : meld ? ({s:'チー',k:'カン',p:'ポン'}[meld.k] || 'ポン') : '';
        if (seat.river.length > before.river.length) window.kofunSE?.play('tile');
        if (!label) continue;
        window.kofunSE?.play('call');
        const banner=document.createElement('strong');
        banner.className='mj-call';
        banner.textContent=WIND[seat.wind]+'　'+label;
        root.append(banner);
        setTimeout(()=>banner.remove(),950);
      }
    }
    if (lastTable !== st) { $('[data-seats]').innerHTML = table(base); lastTable = st; }
    for (const t of root.querySelectorAll('.mj3d-river .mj')) {
      t.classList.toggle('matching',sel !== null && t.classList.contains('face-'+sel));
    }
    let h = '';
    if (me >= 0 && st.hand) {
      const mine = st.turn === me && st.phase === 'act';
      const ok = (t) => !riichiMode || (st.riichiOpts || []).includes(t);
      const clickable = mine && !st.locked;
      const tl = (t, index, extra) => tile(t, `${clickable && !ok(t) ? 'dim' : ''} ${sel === t && index === selectedIndex ? 'sel' : ''} ${extra || ''}`, clickable ? `role="button" tabindex="0" aria-label="${tn(t)}" data-index="${index}" data-t="${t}"` : '');
      if (st.seats && st.seats[me].melds.length) h += melds(st.seats[me].melds);
      h += `<div class="mj-hand">${st.hand.map((t,i) => tl(t,i)).join('')}${st.drawn != null ? `<span class="mj-gap"></span>${tl(st.drawn, st.hand.length, 'drawn')}` : ''}</div>`;
    }
    $('[data-me]').innerHTML = h;
    // メッセージと操作
    let m = ''; let c = '';
    if (st.phase === 'act') {
      if (me >= 0 && st.turn === me) {
        if (st.locked) m = 'リーチ中です。自動で進みます。';
        else { m = riichiMode ? 'リーチ: 切る牌を選んでください。' : 'あなたの番です。切る牌をタップしてください。'; }
        if (sel !== null) m = tn(sel) + 'を選択中。もう一度タップで' + (riichiMode ? 'リーチします。' : '切ります。');
        if (st.canTsumo) c += '<button type="button" data-act="tsumo">ツモ</button> ';
        for (const o of st.kanOpts || []) c += `<button type="button" class="secondary" data-act="kan" data-kt="${o.tile ?? o.t}">${o.kind === 'an' ? '暗槓' : '加槓'}(${tn(o.t)})</button> `;
        if (!st.locked && (st.riichiOpts || []).length) c += `<button type="button" class="${riichiMode ? '' : 'secondary'}" data-act="riichi">${riichiMode ? 'リーチをやめる' : 'リーチ'}</button>`;
      } else m = `${esc(st.players[st.turn]?.name || '')}の番です。`;
    } else if (st.phase === 'call') {
      const cc = st.canCall;
      if (cc) {
        m = `${esc(st.players[cc.from]?.name || '')}が ${tn(cc.tile)} を切りました。鳴きますか?`;
        if (cc.pon) c += '<button type="button" data-act="pon">ポン</button> ';
        for (const u of cc.chi) c += `<button type="button" data-act="chi" data-use="${u.join(',')}">チー(${tn(u[0])}・${tn(u[1])})</button> `;
        if (cc.kan) c += '<button type="button" data-act="cankan">カン</button> ';
        c += '<button type="button" class="secondary" data-act="cpass">見送る</button>';
      } else m = '鳴きの判断を待っています。';
    } else if (st.phase === 'ron') {
      if (st.canRon) { m = 'ロンできます。'; c = '<button type="button" data-act="ron">ロン</button> <button type="button" class="secondary" data-act="pass">見送る</button>'; } else m = 'ロンの判断を待っています。';
    } else if (st.phase === 'end') m = '';
    else if (st.phase === 'over' || st.status === 'done') m = '対局が終わりました。';
    if (me >= 0 && st.status === 'play') c += ' <button type="button" class="secondary" data-act="leave">席を立つ(CPUに交代)</button>';
    msg(m); $('[data-controls]').innerHTML = c;
    // 結果
    const R = $('[data-result]');
    if (st.status === 'done') {
      R.hidden = false;
      R.innerHTML = `<h2>最終結果</h2>${st.ranking.map((s, i) => `<div class="mj-rank"><b>${i + 1}位</b> ${esc(st.players[s].name)} <span class="sg-clock">${st.points[s]}</span></div>`).join('')}<p><a class="button" href="/games/mahjong">麻雀の一覧へ</a></p>`;
    } else if (st.result) {
      const r = st.result; R.hidden = false;
      let h2 = '';
      if (r.type === 'draw') h2 = `<h2>流局</h2><p class="hint">聴牌: ${r.tenpai.length ? r.tenpai.map((s) => esc(st.players[s].name)).join('、') : 'なし'}</p>`;
      else h2 = `<h2>${esc(st.players[r.winner].name)} の${r.type === 'tsumo' ? 'ツモ' : 'ロン'}</h2><div>あがり牌 ${tile(r.winTile, 'sm')}</div><ul class="mj-yaku">${r.yaku.map((y) => `<li>${esc(y[0])}<span>${y[1] >= 13 ? '役満' : `${y[1]}翻`}</span></li>`).join('')}</ul><p><b>${r.yakuman ? '役満' : `${r.han}翻 ${r.fu}符`}</b></p>`;
      h2 += `<div class="mj-deltas">${r.deltas.map((d, s) => `<span>${esc(st.players[s].name)} <b class="${d > 0 ? 'plus' : d < 0 ? 'minus' : ''}">${d > 0 ? '+' : ''}${d}</b></span>`).join('')}</div>`;
      h2 += r.hands.map((hd, s) => !hd ? '' : `<div class="mj-rev"><span class="hint">${esc(st.players[s].name)}</span><div>${hd.map((t) => tile(t, 'sm')).join('')}${((r.melds && r.melds[s]) || []).map(meldHtml).join('')}</div></div>`).join('');
      const waiting = me >= 0 && !st.ready.includes(me);
      h2 += waiting ? '<p><button type="button" data-act="next">次の局へ</button></p>' : '<p class="hint">次の局を待っています…</p>';
      R.innerHTML = h2;
    } else R.hidden = true;
  }

  root.addEventListener('keydown', e => {
    if (e.target.matches('[data-t]') && ['Enter',' '].includes(e.key)) {
      e.preventDefault();
      const index = e.target.dataset.index;
      e.target.click();
      root.querySelector('[data-index="' + index + '"]')?.focus();
    }
  });
  root.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (a) {
      const k = a.dataset.act;
      if (k === 'join') { const r = await api('join'); if (!r.ok) msg(r.error, true); return; }
      if (k === 'pon' || k === 'cankan' || k === 'cpass' || k === 'chi') { await send({ type: 'call', kind: k === 'cankan' ? 'kan' : k === 'cpass' ? 'pass' : k, use: k === 'chi' ? a.dataset.use.split(',').map(Number) : undefined }); return; }
      if (k === 'kan') { await send({ type: 'kan', tile: Number(a.dataset.kt) }); return; }
      if (k === 'riichi') { riichiMode = !riichiMode; sel = null; render(); return; }
      if (k === 'cancel' && !confirm('部屋をやめますか?')) return;
      if (k === 'leave' && st.status === 'play' && !confirm('席を立つと、CPUが代わりに打ちます。よいですか?')) return;
      await send({ type: k }); return;
    }
    const t = e.target.closest('[data-t]'); if (!t || !st) return;
    const tt = Number(t.dataset.t);
    if (riichiMode && !(st.riichiOpts || []).includes(tt)) return;
    if (sel === tt && selectedIndex === Number(t.dataset.index)) { sel = null; const rm = riichiMode; riichiMode = false; await send({ type: 'discard', tile: tt, riichi: rm }); return; }
    window.kofunSE?.play('select');
    sel = tt; selectedIndex = Number(t.dataset.index); render();
  });
  const es = new EventSource(`/games/mahjong/${RID}/events`);
  es.addEventListener('state', (e) => {
    const prev = st; st = JSON.parse(e.data);
    if (prev && st.status==='done' && prev.status!=='done') window.kofunSE?.play('finish');
    if (!prev || prev.turn !== st.turn || prev.phase !== st.phase) { sel = null; if (st.phase !== 'act') riichiMode = false; }
    render();
  });
  es.addEventListener('gone', () => { es.close(); root.innerHTML = '<p class="empty">この部屋は取り消されました。</p><p><a href="/games/mahjong">麻雀の一覧へ</a></p>'; });
})();
