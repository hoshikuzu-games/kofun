// ゲーム: 盤をタップして指す。局面はサーバーから流れてくる。
(() => {
  const root = document.querySelector('[data-game]');
  if (!root) return;
  const RID = root.dataset.game;
  const $ = (s) => root.querySelector(s);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LETTER = { K: 'K', Q: 'Q', R: 'R', B: 'B', N: 'N', P: 'P' };
  let st = null; let sel = null; let busy = false;

  const api = (path, body) => fetch(`/games/r/${RID}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const msg = (t, bad) => { const m = $('[data-msg]'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); };
  const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
  const flipped = () => st.you === 1 && (st.game === 'chess' || st.game === 'checkers');

  const piece = (c) => {
    switch (st.game) {
      case 'reversi': return c ? `<i class="gp disc d${c}"></i>` : '';
      case 'gomoku': return c ? `<i class="gp stone d${c}"></i>` : '';
      case 'connect4': return `<i class="gp hole ${c ? `d${c}` : ''}"></i>`;
      case 'checkers': return c ? `<i class="gp chk d${c === 3 ? 1 : c === 4 ? 2 : c}">${c > 2 ? '<b>K</b>' : ''}</i>` : '';
      case 'chess': return c ? `<i class="gp chs ${c[0]}"><b>${LETTER[c[1]] || c[1]}</b></i>` : '';
      default: return '';
    }
  };
  const bg = (x, y) => (st.game === 'checkers' || st.game === 'chess' ? ((x + y) % 2 ? 'dk' : 'lt') : '');

  const targets = () => {
    if (!st.legal) return [];
    if (st.legal.some((m) => m.f)) return sel ? st.legal.filter((m) => same(m.f, sel)).map((m) => m.t) : [];
    return st.legal.filter((m) => m.t).map((m) => m.t);
  };
  const render = () => {
    const { cols, rows } = st; const b = $('[data-board]');
    b.className = `gm-board g-${st.game}`; b.style.setProperty('--cols', cols); b.style.setProperty('--rows', rows);
    const tg = targets(); const froms = st.legal && st.legal.some((m) => m.f) ? st.legal.map((m) => m.f) : [];
    const last = st.state.last;
    let h = '';
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = flipped() ? cols - 1 - i : i; const y = flipped() ? rows - 1 - j : j;
      const c = st.state.board[y][x];
      const cls = ['gc', bg(x, y)];
      const isT = st.byColumn ? tg.some((t) => t[0] === x) : tg.some((t) => t[0] === x && t[1] === y);
      if (isT && !st.byColumn) cls.push('hint');
      if (st.byColumn && isT) cls.push('col');
      if (sel && same(sel, [x, y])) cls.push('sel');
      if (froms.some((f) => same(f, [x, y])) && !sel) cls.push('can');
      if (last && (same(last, [x, y]) || same(last.t, [x, y]) || same(last.f, [x, y]))) cls.push('last');
      h += `<button type="button" class="${cls.join(' ')}" data-x="${x}" data-y="${y}" aria-label="${x + 1}-${y + 1}">${piece(c)}</button>`;
    }
    b.innerHTML = h;
    // プレイヤー表示
    const top = st.you === 1 ? 0 : 1; const bot = 1 - top;
    const pl = (o) => {
      const p = st.players[o];
      const mark = st.game === 'chess' ? (o ? '黒' : '白') : st.game === 'checkers' ? (o ? '白' : '黒') : (st.game === 'reversi' || st.game === 'gomoku') ? (o ? '白' : '黒') : (o ? '黄' : '赤');
      return `<b>${esc(p ? p.name : '募集中')}</b><span class="hint">${mark}${st.status === 'play' && st.turn === o ? ' ・ 手番' : ''}</span>`;
    };
    const t = $('[data-pl=top]'); const bt = $('[data-pl=bottom]');
    t.innerHTML = pl(top); bt.innerHTML = pl(bot);
    t.classList.toggle('turn', st.status === 'play' && st.turn === top); bt.classList.toggle('turn', st.status === 'play' && st.turn === bot);
    if (st.game === 'reversi') { // 石の数
      let a = 0; let w = 0; for (const r of st.state.board) for (const c of r) { if (c === 1) a++; else if (c === 2) w++; }
      (top === 0 ? t : bt).insertAdjacentHTML('beforeend', `<span class="sg-clock">${a}</span>`); (top === 1 ? t : bt).insertAdjacentHTML('beforeend', `<span class="sg-clock">${w}</span>`);
    }
    // 状態メッセージと操作
    let m = ''; let bad = false;
    if (st.status === 'wait') m = st.you >= 0 ? 'あいてを待っています…' : '参加すると、対局がはじまります。';
    else if (st.status === 'play') {
      if (st.you < 0) m = `${esc(st.players[st.turn]?.name || '')}の番です(観戦中)`;
      else if (st.turn === st.you) m = st.state.check ? 'あなたの番です。チェック！' : 'あなたの番です。';
      else m = 'あいての番です…';
    } else if (st.result) {
      const w = st.result.winner;
      m = w == null ? `引き分け(${st.result.text})` : `${st.players[w]?.name || ''} の勝ち(${st.result.text})`;
      if (st.you >= 0 && w != null) bad = st.you !== w;
    }
    msg(m.replace(/&amp;/g, '&'), bad);
    const ctl = $('[data-controls]'); let c = '';
    if (st.status === 'wait') c = st.you >= 0 ? '<button type="button" class="secondary" data-act="cancel">募集をやめる</button>' : '<button type="button" data-act="join">参加する</button>';
    else if (st.status === 'play' && st.you >= 0) {
      if (st.legal && st.legal.some((x) => x.pass)) c += '<button type="button" data-act="pass">パス</button>';
      c += '<button type="button" class="secondary" data-act="resign">投了</button>';
    } else if (st.status === 'done') c = '<a class="button" href="/games">ゲーム一覧へ</a>';
    ctl.innerHTML = c;
  };

  const send = async (body) => {
    if (busy) return; busy = true;
    const r = await api('move', body); busy = false;
    if (!r.ok) { msg(r.error || '指せません。', true); sel = null; }
  };
  root.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (a) {
      const k = a.dataset.act;
      if (k === 'join') { const r = await api('join'); if (!r.ok) msg(r.error, true); }
      else if (k === 'cancel') { if (confirm('募集をやめますか?')) await api('action', { type: 'cancel' }); }
      else if (k === 'resign') { if (confirm('投了しますか?')) await api('action', { type: 'resign' }); }
      else if (k === 'pass') await send({ pass: true });
      return;
    }
    const cell = e.target.closest('.gc');
    if (!cell || !st || !st.legal) return;
    const x = Number(cell.dataset.x); const y = Number(cell.dataset.y);
    if (st.byColumn) { if (st.legal.some((m) => m.t && m.t[0] === x)) send({ t: [x, 0] }); return; }
    if (st.legal.some((m) => m.f)) {
      if (sel && st.legal.some((m) => same(m.f, sel) && same(m.t, [x, y]))) { const f = sel; sel = null; render(); send({ f, t: [x, y] }); return; }
      sel = st.legal.some((m) => same(m.f, [x, y])) ? [x, y] : null; render(); return;
    }
    if (st.legal.some((m) => same(m.t, [x, y]))) send({ t: [x, y] });
  });

  const es = new EventSource(`/games/r/${RID}/events`);
  es.addEventListener('state', (e) => {
    const prev = st; st = JSON.parse(e.data);
    if (!prev || prev.count !== st.count || prev.status !== st.status) sel = null;
    render();
  });
  es.addEventListener('gone', () => { es.close(); root.innerHTML = '<p class="empty">この対局は取り消されました。</p><p><a href="/games">ゲームの一覧へ</a></p>'; });
})();
