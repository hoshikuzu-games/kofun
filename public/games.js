// ゲーム: 盤をタップして指す。局面はサーバーから流れてくる。
(() => {
  const root = document.querySelector('[data-game]');
  if (!root) return;
  const RID = root.dataset.game;
  const $ = (s) => root.querySelector(s);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 駒の輪郭を自前の SVG にし、端末のフォントに左右されないようにする。
  const shapes = {
    K: 'M12 2v5m-2-3h4M8 17C8 13 1 10 5 8Q8 6 12 10Q16 6 19 8C23 10 16 13 16 17Z',
    Q: 'M7 17 4 6l5 5 3-8 3 8 5-5-3 11Z',
    B: 'M8 17q4-5 0-7Q6 8 12 2l2 2-3 4 4-3q4 4 0 7l1 5Z',
    N: 'M6 17q0-4 5-7L5 12 3 9l6-5 5-2 1 3q5 2 3 12ZM10 7h.5',
    R: 'M7 17l1-8-2-1V3h3v2h2V3h2v2h2V3h3v5l-2 1 1 8Z',
    P: 'M8 17l2-6a4 4 0 1 1 4 0l2 6Z',
  };
  const names = { K:'キング', Q:'クイーン', B:'ビショップ', N:'ナイト', R:'ルーク', P:'ポーン' };
  const pending = { move: null };
  const confirmMove = $('[data-confirm-move]');
  try { confirmMove.checked = localStorage.getItem('kofun:confirmMove') === '1'; } catch {}
  confirmMove.onchange = () => {
    try { localStorage.setItem('kofun:confirmMove', confirmMove.checked ? '1' : '0'); } catch {}
    pending.move = null;
    if (st) render();
  };
  let st = null; let sel = null; let busy = false;

  const api = (path, body) => fetch(`/games/r/${RID}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const msg = (t, bad) => { const m = $('[data-msg]'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); };
  const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
  const flipped = () => st.you === 1 && (st.game === 'chess' || st.game === 'checkers' || st.game === 'diamond');

  const piece = (c) => {
    switch (st.game) {
      case 'reversi': return c ? `<i class="gp disc d${c}"></i>` : '';
      case 'hasami': return c ? `<i class="gp hs d${c}">歩</i>` : '';
      case 'mills': return c > 0 ? `<i class="gp stone d${c}"></i>` : '';
      case 'diamond': return `<i class="gp dm ${c > 0 ? `d${c}` : ''}"></i>`;
      case 'go':
      case 'gomoku': return c ? `<i class="gp stone d${c}"></i>` : '';
      case 'connect4': return `<i class="gp hole ${c ? `d${c}` : ''}"></i>`;
      case 'checkers': return c ? `<i class="gp chk d${c === 3 ? 1 : c === 4 ? 2 : c}">${c > 2 ? '<b>K</b>' : ''}</i>` : '';
      case 'haniwa': return c ? `<span class="clay clay-${c}"><i></i></span>` : '';
      case 'chess': return c ? `<svg viewBox="0 0 24 24" class="chess-piece ${c[0]}" aria-hidden="true"><path d="${shapes[c[1]]}M7 17h10l2 4H5Z"/></svg>` : '';
      default: return '';
    }
  };
  const bg = (x, y) => (st.game === 'checkers' || st.game === 'chess' ? ((x + y) % 2 ? 'dk' : 'lt') : '');
  const FLIP = (x, y) => (flipped() ? [st.cols - 1 - x, st.rows - 1 - y] : [x, y]);

  const targets = () => {
    if (!st.legal) return [];
    if (st.legal.some((m) => m.f)) return sel ? st.legal.filter((m) => same(m.f, sel)).map((m) => m.t) : [];
    return st.legal.filter((m) => m.t).map((m) => m.t);
  };
  const marks = { chess: ['白','黒'], hasami: ['先手','後手'], diamond: ['赤','青'], connect4: ['赤','黄'], haniwa: ['茜','翡翠'] };
  let cells = [];
  const render = () => {
    const { cols, rows, game, state } = st;
    const board = $('[data-board]');
    const diamond = game === 'diamond';
    // 盤を作るのは初回のみ。観戦者の増減や選択時にフォーカスを失わない。
    if (!cells.length) {
      board.className = `gm-board g-${game}`;
      board.style.setProperty('--cols', cols);
      board.style.setProperty('--rows', rows);
      const frag = document.createDocumentFragment();
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const [x,y] = FLIP(i,j);
        if (diamond && state.board[y][x] < 0) continue;
        if (game === 'mills' && state.board[y][x] < 0) {
          const gap = document.createElement('span'); gap.className = 'gc nul'; frag.append(gap); continue;
        }
        const el = document.createElement('button');
        el.type = 'button'; el.dataset.x = x; el.dataset.y = y;
        if (diamond) {
          el.style.left = 4.5 + i / (cols - 1) * 91 + '%';
          el.style.top = 3.5 + j / (rows - 1) * 93 + '%';
        }
        cells.push({ el, x, y }); frag.append(el);
      }
      board.replaceChildren(frag);
    }
    const to = new Set(targets().map(t => st.byColumn ? t[0] : String(t)));
    const from = new Set((st.legal || []).filter(m => m.f).map(m => String(m.f)));
    const colors = marks[game] || ['黒','白'];
    for (const cell of cells) {
      const { x,y,el } = cell;
      const xy = [x,y], c = state.board[y][x];
      const can = from.has(String(xy)), dest = to.has(st.byColumn ? x : String(xy));
      const shrine = state.shrines?.includes(y * cols + x);
      const jump = game === 'haniwa' && sel && Math.max(Math.abs(x-sel[0]), Math.abs(y-sel[1])) === 2;
      const last = state.last;
      const classes = ['gc', bg(x,y)];
      if (can && !sel) classes.push('can');
      if (dest) classes.push(st.byColumn ? 'col' : 'hint', jump ? 'jump' : 'target');
      if (same(sel,xy)) classes.push('sel');
      if (same(last,xy) || same(last?.t,xy) || same(last?.f,xy)) classes.push('last');
      if (shrine) classes.push('shrine');
      if (same(pending.move?.t, xy)) classes.push('pending');
      el.className = classes.join(' ');
      if (cell.value !== c) {
        el.innerHTML = piece(c);
        cell.value = c;
      }
      const unit = !c ? '空き' : game === 'chess' ? colors[c[0] === 'w' ? 0 : 1] + names[c[1]]
        : colors[(c-1)%2] + (game === 'checkers' && c > 2 ? 'キング' : '');
      el.setAttribute('aria-label', `${x+1}列${y+1}行 ${unit}${shrine ? ' 古墳' : ''}${dest ? ' 選択可能' : ''}`);
      el.setAttribute('aria-pressed', String(same(sel,xy)));
    }
    $('[data-stats]').textContent = [st.name, st.count + '手', game === 'haniwa' && st.status === 'play' ? '残り' + state.left + '手' : ''].filter(Boolean).join(' ・ ');
    // プレイヤー表示
    const top = st.you === 1 ? 0 : 1; const bot = 1 - top;
    const pl = (o) => {
      const p = st.players[o];
      const mark = colors[o];
      const ex = game === 'haniwa' ? `<span class="sg-clock">${state.points[o]} 点</span>` : st.game === 'go' ? `<span class="sg-clock">取った石 ${st.state.caps[o]}</span>` : st.game === 'mills' ? `<span class="sg-clock">手持ち ${st.state.hand[o]}</span>` : '';
      return `<span class="seat-mark seat-${o}">${mark}</span><b>${esc(p ? p.name : '募集中')}</b><span class="hint">${st.status === 'play' && st.turn === o ? '手番' : ''}</span>${ex}`;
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
      if (st.you < 0) m = `${st.players[st.turn]?.name || ''}の番です(観戦中)`;
      else if (st.turn === st.you) m = st.state.check ? 'あなたの番です。チェック！' : st.state.remove ? 'ミルです。取る相手の石を選んでください。' : st.game === 'go' && st.state.passes === 1 ? 'あいてがパスしました。あなたの番です。' : 'あなたの番です。';
      else m = 'あいての番です…';
    } else if (st.result) {
      const w = st.result.winner;
      m = w == null ? `引き分け(${st.result.text})` : `${st.players[w]?.name || ''} の勝ち(${st.result.text})`;
      if (st.result.score) m += ` 黒${st.result.score[0]} 対 白${st.result.score[1]}(コミ6.5)`;
      if (st.you >= 0 && w != null) bad = st.you !== w;
    }
    if (st.legal && !st.state.check && !st.state.remove && !st.state.passes) {
      if (st.byColumn) m = '落としたい列を選んでください';
      else if (sel && game === 'haniwa') m = '丸は仲間を増やす手、ひし形は移動です';
      else if (from.size) m = sel ? '行き先を選んでください' : '動かす駒を選んでください';
    }
    if (pending.move) m = pending.move.pass ? 'パスしますか？' : 'この手でよろしいですか？';
    msg(m, bad);
    root.classList.toggle('finished', st.status === 'done');
    const ctl = $('[data-controls]'); let c = '';
    if (st.status === 'wait') c = st.you >= 0 ? '<button type="button" class="secondary" data-act="cancel">募集をやめる</button>' : '<button type="button" data-act="join">参加する</button>';
    else if (st.status === 'play' && st.you >= 0) {
      if (st.legal && st.legal.some((x) => x.pass)) c += '<button type="button" data-act="pass">パス</button>';
      c += '<button type="button" class="secondary" data-act="resign">投了</button>';
    } else if (st.status === 'done') c = '<a class="button" href="/games">ゲーム一覧へ</a>';
    if (st.status === 'done' && st.you >= 0) {
      c += `<a class="button secondary" href="/games?select=${st.game}#setup">もう一度</a>`;
    }
    if (pending.move) c = '<button data-act="confirm">確定</button><button class="secondary" data-act="clear">選び直す</button>';
    ctl.innerHTML = c;
  };

  async function send(path, body) {
    if (busy) return;
    busy = true;
    const res = await api(path, body);
    busy = false;
    if (!res.ok) {
      pending.move = sel = null;
      if (st) render();
      msg(res.error || '操作できませんでした。', true);
    }
  }
  const propose = move => {
    if (!confirmMove.checked) return send('move', move);
    pending.move = move;
    render();
  };
  const promotion = $('[data-promote]');
  root.addEventListener('click', e => {
    if (busy || !st) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'confirm' && pending.move) return send('move', pending.move);
    if (act === 'clear') { pending.move = sel = null; render(); return; }
    if (act === 'join') return send('join');
    if (act === 'cancel' || act === 'resign') {
      if (confirm(act === 'resign' ? '投了しますか？' : '募集をやめますか？')) send('action', { type: act });
      return;
    }
    if (act === 'pass') return propose({ pass: true });
    const cell = e.target.closest('button.gc');
    if (!cell || !st.legal || pending.move) return;
    const t = [+cell.dataset.x, +cell.dataset.y];
    const move = st.legal.find(m => m.t && (st.byColumn ? m.t[0] === t[0] : same(m.t,t)) && (!m.f || same(m.f,sel)));
    if (move) {
      if (st.game === 'chess' && st.state.board[sel[1]][sel[0]][1] === 'P' && [0,7].includes(t[1])) {
        promotion.returnValue = '';
        const count = st.count;
        promotion.onclose = () => {
          if (promotion.returnValue && count === st.count && st.legal) propose({ ...move, p: promotion.returnValue });
        };
        promotion.showModal();
      } else propose(move);
    } else {
      window.kofunSE?.play('select');
      sel = !same(sel,t) && st.legal.some(m => same(m.f,t)) ? t : null;
      render();
    }
  });
  $('[data-share-room]').onclick = async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) await navigator.share({ title: 'kofunで対戦', url });
      else { await navigator.clipboard.writeText(url); msg('部屋のリンクをコピーしました'); }
    } catch (err) { if (err.name !== 'AbortError') prompt('メンバー用の部屋リンク',url); }
  };
  const es = new EventSource(`/games/r/${RID}/events`);
  es.addEventListener('error', () => {
    $('[data-network]').textContent = es.readyState === 2 ? '接続が切れました。ページを再読み込みしてください。' : '再接続しています…';
  });
  es.addEventListener('state', e => {
    const prev = st;
    st = JSON.parse(e.data);
    if (prev && prev.status !== 'done' && st.status === 'done') {
      window.kofunSE?.play(st.you >= 0 && st.result?.winner != null && st.you !== st.result.winner ? 'fail' : 'finish');
    } else if (prev && st.count > prev.count) {
      window.kofunSE?.play(st.game === 'haniwa' ? 'drop' : ['chess','checkers','hasami'].includes(st.game) ? 'wood' : 'stone');
    }
    $('[data-network]').textContent = '';
    if (!prev || prev.count !== st.count || prev.status !== st.status) {
      sel = pending.move = null;
      if (promotion.open) promotion.close('');
    }
    if (prev && prev.you !== st.you) cells = [];
    render();
  });
  es.addEventListener('gone', () => { es.close(); location.replace('/games'); });
  window.addEventListener('pagehide', () => es.close());
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
})();
