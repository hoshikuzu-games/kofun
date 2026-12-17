// 将棋: 盤をタップして指す。局面はサーバーから流れてくる。終局後は棋譜を見返せる。
(() => {
  const root = document.querySelector('[data-shogi]');
  if (!root) return;
  const GID = root.dataset.shogi;
  const $ = (s) => root.querySelector(s);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KANJI = { P: '歩', L: '香', N: '桂', S: '銀', G: '金', B: '角', R: '飛', '+P': 'と', '+L': '杏', '+N': '圭', '+S': '全', '+B': '馬', '+R': '龍' };
  const ORDER = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];
  // 中将棋の駒の名前 (2文字は縦に2段で表示)
  const CHU = { K: '王', PR: '太子', Q: '奔王', LN: '獅子', R: '飛車', B: '角行', DK: '龍王', DH: '龍馬', HF: '角鷹', SE: '飛鷲', L: '香車', WH: '白駒', RC: '反車', WL: '鯨鯢', SM: '横行', FB: '奔猪', VM: '竪行', FO: '飛牛', S: '銀将', C: '銅将', G: '金将', P: '歩兵', GB: '仲人', DE: '酔象', BT: '盲虎', FS: '飛鹿', FL: '猛豹', KR: '麒麟', PH: '鳳凰' };
  const FILE = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９', '１０', '１１', '１２']; const RANK = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
  const SIZE = () => (st && st.size) || 9;
  const isChu = () => !!st && st.variant === 'chu';
  const kanji = (p) => {
    if (isChu()) { const n = p.t === 'K' ? (p.o === 0 ? '玉' : '王') : CHU[p.t]; return n.length > 1 ? `<span class="sg-two"><i>${n[0]}</i><i>${n[1]}</i></span>` : n; }
    return p.t === 'K' ? (p.o === 0 ? '玉' : '王') : KANJI[p.t];
  };

  let st = null; let recvAt = 0; let sel = null; let pending = null;
  let hist = null; let step = null; // 見返し中の手数(null は最新)
  let fx = null; // 直前の手の演出 { cap, pro }
  let muted = localStorage.getItem('kofun:sg:mute') === '1';

  // ---- 効果音(音源ファイルは使わず、その場で作る) ----
  let ac = null;
  // 駒音の音声ファイルは、最初に触ったときに読み込んでおく
  const bufs = {};
  const play = (name, vol) => {
    const b = bufs[name]; if (!b) return;
    const s = ac.createBufferSource(); s.buffer = b; const g = ac.createGain(); g.gain.value = vol;
    s.connect(g).connect(ac.destination); s.start();
  };
  const loadSounds = () => {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    for (const n of ['move', 'promote']) {
      if (bufs[n] !== undefined) continue; bufs[n] = null;
      fetch(`/sounds/${n}.mp3`).then((r) => r.arrayBuffer()).then((d) => ac.decodeAudioData(d)).then((b) => { bufs[n] = b; }).catch(() => { delete bufs[n]; });
    }
  };
  root.addEventListener('pointerdown', () => { try { loadSounds(); if (ac.state === 'suspended') ac.resume(); } catch { /* 音が出せない環境 */ } }, { once: true });
  const sound = (kind) => {
    if (muted) return;
    try {
      loadSounds();
      if (ac.state === 'suspended') ac.resume();
      const t = ac.currentTime;
      const tone = (freq, dur, vol, type = 'sine', slide = 0.5) => {
        const o = ac.createOscillator(); const g = ac.createGain();
        o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur);
      };
      if (kind === 'move' || kind === 'cap' || kind === 'pro') {
        play(kind === 'pro' ? 'promote' : 'move', kind === 'cap' ? 1.3 : 1);
      } else if (kind === 'check') { tone(660, 0.12, 0.3, 'triangle', 1); setTimeout(() => tone(880, 0.18, 0.3, 'triangle', 1), 110); }
      else if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.28, 0.3, 'triangle', 1), i * 130));
      else if (kind === 'lose') [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, 0.35, 0.25, 'sine', 0.95), i * 180));
    } catch { /* 音が出せない環境 */ }
  };
  const buzz = (ms) => { if (!muted && navigator.vibrate) navigator.vibrate(ms); };

  // ---- 演出 ----
  const banner = (text, cls) => {
    const el = document.createElement('div'); el.className = `sg-banner ${cls || ''}`; el.textContent = text;
    root.appendChild(el); setTimeout(() => el.remove(), 1500);
  };
  const confetti = () => {
    const wrap = document.createElement('div'); wrap.className = 'sg-confetti';
    const colors = ['#ffd43b', '#f03e3e', '#228be6', '#40c057', '#be4bdb', '#fff'];
    for (let i = 0; i < 48; i++) {
      const s = document.createElement('i');
      s.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.8}s;animation-duration:${1.8 + Math.random() * 1.4}s;--dx:${(Math.random() - 0.5) * 120}px`;
      wrap.appendChild(s);
    }
    root.appendChild(wrap); setTimeout(() => wrap.remove(), 4200);
  };

  const api = (path, body) => fetch(`/shogi/${GID}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const msg = (t, bad) => { const m = $('[data-msg]'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); };

  const fmt = (ms) => {
    if (ms == null) return '';
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const clockText = (o) => {
    if (!st.timed) return '';
    let left = st.clock[o];
    if (st.status === 'play' && st.turn === o) left -= Date.now() - recvAt;
    if (left > 0) return fmt(left);
    return st.byo ? `秒読み ${Math.max(0, Math.ceil((left + st.byo * 1000) / 1000))}` : '0:00';
  };

  const view = () => {
    const top = st.you === 1 ? 0 : 1; // 画面の上に座る側
    return { top, bottom: 1 - top, flip: st.you === 1 };
  };

  function renderPlayers() {
    const { top, bottom } = view();
    for (const [pos, o] of [['top', top], ['bottom', bottom]]) {
      const p = st.players[o];
      const el = $(`[data-pl=${pos}]`);
      const turn = st.status === 'play' && st.turn === o;
      el.className = `sg-player sg-${pos}${turn ? ' turn' : ''}`;
      el.innerHTML = `<span class="sg-side">${o === 0 ? '▲' : '△'}</span><b>${esc(p ? p.name : '(募集中)')}</b>${st.you === o ? '<span class="hint">あなた</span>' : ''}<span class="sg-clock" data-clock="${o}">${clockText(o)}</span>`;
    }
  }

  function renderHands(hands, enabled) {
    root.classList.toggle('chu', isChu());
    const { top, bottom } = view();
    if (isChu()) { for (const pos of ['top', 'bottom']) $(`[data-hand=${pos}]`).innerHTML = ''; return; }
    for (const [pos, o] of [['top', top], ['bottom', bottom]]) {
      const el = $(`[data-hand=${pos}]`);
      const h = hands[o];
      const items = ORDER.filter((k) => h[k]).map((k) => {
        const on = enabled && st.you === o && sel && sel.d === k;
        return `<button type="button" class="sg-hp${on ? ' sel' : ''}${o === top ? ' gote' : ''}" data-hp="${k}" ${enabled && st.you === o && st.turn === o ? '' : 'disabled'}><span>${KANJI[k]}</span>${h[k] > 1 ? `<i>${h[k]}</i>` : ''}</button>`;
      });
      el.innerHTML = items.length ? items.join('') : '<span class="hint">持ち駒なし</span>';
    }
  }

  function renderBoard(board, last, interactive) {
    const { flip, top } = view(); // 逆さにするのは、画面の上側に座っている人の駒
    const dests = new Map();
    if (interactive && sel && st.legal) {
      for (const m of st.legal) {
        const same = sel.d ? (!m.f && m.d === sel.d) : (m.f && m.f[0] === sel.f[0] && m.f[1] === sel.f[1]);
        if (same && !(m.f && m.t[0] === m.f[0] && m.t[1] === m.f[1])) dests.set(`${m.t[0]},${m.t[1]}`, true);
      }
    }
    let html = '';
    const Z = SIZE();
    $('[data-board]').classList.toggle('n12', Z === 12);
    for (let sy = 0; sy < Z; sy++) for (let sx = 0; sx < Z; sx++) {
      const x = flip ? Z - 1 - sx : sx; const y = flip ? Z - 1 - sy : sy;
      const p = board[y][x];
      const cls = ['sg-cell'];
      if (last && last.t[0] === x && last.t[1] === y) cls.push('last');
      if (sel && sel.f && sel.f[0] === x && sel.f[1] === y) cls.push('sel');
      if (dests.has(`${x},${y}`)) cls.push('dest');
      if (fx && last && last.t[0] === x && last.t[1] === y) cls.push('fx-drop', ...(fx.cap ? ['fx-cap'] : []), ...(fx.pro ? ['fx-pro'] : []));
      html += `<button type="button" class="${cls.join(' ')}" data-x="${x}" data-y="${y}" aria-label="${Z - x}${y + 1}">${p ? `<span class="sg-pc${p.o === top ? ' gote' : ''}${p.t.startsWith('+') || p.pr ? ' pro' : ''}">${kanji(p)}</span>` : ''}</button>`;
    }
    $('[data-board]').innerHTML = html;
    $('[data-board]').classList.toggle('in-check', !!(st.check && step == null));
    fx = null;
  }

  function renderControls() {
    const c = $('[data-controls]');
    if (st.status === 'wait') {
      c.innerHTML = st.you >= 0
        ? '<button type="button" class="secondary danger" data-cancel>募集をやめる</button>'
        : '<button type="button" data-join>この対局に参加する</button>';
    } else if (st.status === 'play' && st.you >= 0) {
      const undo = st.cpu && st.turn === st.you && st.kifu.length >= 2 ? '<button type="button" class="secondary" data-undo>待った</button>' : '';
      c.innerHTML = `${undo}<button type="button" class="secondary danger" data-resign>投了</button>`;
    } else c.innerHTML = '<a class="button secondary" href="/shogi">将棋の一覧へ</a>';
    c.insertAdjacentHTML('beforeend', `<button type="button" class="secondary" data-sound>効果音: ${muted ? 'なし' : 'あり'}</button>`);
  }

  function resultText() {
    const r = st.result; if (!r) return '';
    const w = st.players[r.winner];
    const why = { mate: isChu() ? '王を取って' : '詰み', resign: '投了', timeout: '時間切れ' }[r.reason];
    const who = st.you === r.winner ? 'あなたの勝ちです' : st.you >= 0 ? 'あなたの負けです' : `${w ? w.name : ''} さんの勝ちです`;
    return `${st.kifu.length}手で${why}。${who}。`;
  }

  function renderKifu() {
    const k = $('[data-kifu]');
    const cur = step == null ? st.kifu.length : step;
    k.innerHTML = st.kifu.map((t, i) => `<li class="${i + 1 === cur ? 'now' : ''}"><span>${i + 1}</span>${esc(t)}</li>`).join('');
    const now = k.querySelector('.now'); if (now) k.scrollTop = now.offsetTop - k.clientHeight / 2;
  }

  function render() {
    if (!st) return;
    const interactive = st.status === 'play' && step == null;
    let board = st.board; let hands = st.hands; let last = st.last;
    if (step != null && hist) {
      board = hist.snaps[step].board; hands = hist.snaps[step].hands; last = step ? hist.moves[step - 1] : null;
    }
    renderPlayers(); renderHands(hands, interactive); renderBoard(board, last, interactive); renderControls(); renderKifu();
    const replay = $('[data-replay]');
    replay.hidden = !(st.status === 'done' && hist);
    if (st.status === 'wait') msg(st.you >= 0 ? `対局相手を待っています。(${st.modeLabel})` : `${st.modeLabel}。参加すると対局が始まります。`);
    else if (st.status === 'done') msg(resultText());
    else if (st.you < 0) msg(`観戦中 ・ ${st.turn === 0 ? '先手' : '後手'}の番`);
    else if (st.turn === st.you) msg(st.check ? '王手されています。あなたの番です。' : 'あなたの番です。');
    else msg('相手の番です。');
  }

  const loadHistory = async () => {
    try {
      const r = await fetch(`/shogi/${GID}/history`); if (!r.ok) return;
      hist = await r.json();
      const s = $('[data-step]'); s.max = hist.moves.length; s.value = hist.moves.length; step = null;
      $('[data-stepno]').textContent = `${hist.moves.length}手`;
      render();
    } catch { /* 見返しは使えない */ }
  };

  // ---- サーバーから ----
  let es = null; let lastKifu = -1; let lastStatus = null;
  function connect() {
    es = new EventSource(`/shogi/${GID}/events`);
    es.addEventListener('state', (e) => {
      const prev = st; st = JSON.parse(e.data); recvAt = Date.now();
      if (st.kifu.length !== lastKifu) {
        sel = null; step = null;
        if (prev && st.kifu.length === lastKifu + 1 && st.last) { // 新しい1手: 音と演出
          const cap = !!prev.board[st.last.t[1]][st.last.t[0]] || !!(st.last.v && prev.board[st.last.v[1]][st.last.v[0]]); const pro = !!st.last.p;
          fx = { cap, pro }; sound(pro ? 'pro' : cap ? 'cap' : 'move'); buzz(cap ? 25 : 10);
          if (pro) banner('成', 'pro');
        }
      }
      if (st.check && st.status === 'play' && st.kifu.length !== lastKifu) { banner('王手！', 'check'); sound('check'); buzz([40, 40, 40]); root.classList.add('shake'); setTimeout(() => root.classList.remove('shake'), 450); }
      lastKifu = st.kifu.length;
      if (st.status === 'done' && lastStatus === 'play' && st.result) {
        const won = st.you === st.result.winner;
        if (st.you >= 0) { banner(won ? '勝ち！' : '負け', won ? 'win' : 'lose'); sound(won ? 'win' : 'lose'); if (won) confetti(); }
        else banner(st.result.reason === 'mate' ? '詰み' : '終局', 'check');
      }
      if (st.status === 'done' && lastStatus !== 'done') { lastStatus = 'done'; render(); loadHistory(); return; }
      lastStatus = st.status; render();
    });
    es.addEventListener('gone', () => { es.close(); root.innerHTML = '<p class="empty">この対局は取り消されました。</p><p><a href="/shogi">将棋の一覧へ</a></p>'; });
  }
  connect();
  setInterval(() => { // 時計だけ更新
    if (!st || st.status !== 'play') return;
    for (const o of [0, 1]) { const el = root.querySelector(`[data-clock="${o}"]`); if (el) el.textContent = clockText(o); }
  }, 250);

  // ---- 操作 ----
  const send = async (m, promote) => {
    sel = null; render();
    const r = await api('move', { f: m.f, d: m.d, t: m.t, v: m.v, p: promote ? 1 : 0 });
    if (!r.ok) msg(r.error || '指せませんでした。', true);
  };
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.join !== undefined) { const r = await api('join'); if (!r.ok) msg(r.error, true); return; }
    if (t.dataset.cancel !== undefined) { if (confirm('募集をやめますか?')) { await api('action', { type: 'cancel' }); location.href = '/shogi'; } return; }
    if (t.dataset.sound !== undefined) { muted = !muted; localStorage.setItem('kofun:sg:mute', muted ? '1' : '0'); sound('move'); render(); return; }
    if (t.dataset.undo !== undefined) { const r = await api('action', { type: 'undo' }); if (!r.ok) msg(r.error, true); return; }
    if (t.dataset.resign !== undefined) { if (confirm('投了しますか?')) await api('action', { type: 'resign' }); return; }
    if (t.dataset.prev !== undefined || t.dataset.next !== undefined) {
      const max = hist.moves.length; const cur = step == null ? max : step;
      step = Math.min(max, Math.max(0, cur + (t.dataset.next !== undefined ? 1 : -1)));
      $('[data-step]').value = step; $('[data-stepno]').textContent = `${step}手`; render(); return;
    }
    if (!st || st.status !== 'play' || st.you !== st.turn || step != null) return;
    if (t.dataset.hp) { sel = sel && sel.d === t.dataset.hp ? null : { d: t.dataset.hp }; render(); return; }
    if (t.dataset.x === undefined) return;
    const x = Number(t.dataset.x); const y = Number(t.dataset.y);
    const cands = sel ? st.legal.filter((m) => m.t[0] === x && m.t[1] === y
      && (sel.d ? !m.f && m.d === sel.d : m.f && m.f[0] === sel.f[0] && m.f[1] === sel.f[1])) : [];
    if (cands.length) {
      const choose = (m) => { if (m.p === 1) { pending = m; $('[data-promo]').hidden = false; return; } send(m, m.p === 2); };
      if (cands.length === 1) return choose(cands[0]);
      // 獅子などは、同じ行き先でも「途中で駒を取る」動きが選べる。どれにするか聞く
      const list = $('[data-pick-list]'); list.textContent = '';
      for (const m of cands) {
        const b = document.createElement('button'); b.type = 'button';
        const at = (q) => `${FILE[SIZE() - q[0]]}${RANK[q[1] + 1]}`;
        b.textContent = !m.v ? 'そのまま動く' : (m.t[0] === m.f[0] && m.t[1] === m.f[1] ? `その場で取る(${at(m.v)})` : `${at(m.v)}の駒を取って進む`);
        b.addEventListener('click', () => { $('[data-pick]').hidden = true; choose(m); });
        list.appendChild(b);
      }
      $('[data-pick]').hidden = false; return;
    }
    const p = st.board[y][x];
    sel = p && p.o === st.you && st.legal.some((m) => m.f && m.f[0] === x && m.f[1] === y) ? { f: [x, y] } : null;
    render();
  });
  $('[data-pick-cancel]').addEventListener('click', () => { $('[data-pick]').hidden = true; });
  $('[data-yes]').addEventListener('click', () => { $('[data-promo]').hidden = true; if (pending) send(pending, true); pending = null; });
  $('[data-no]').addEventListener('click', () => { $('[data-promo]').hidden = true; if (pending) send(pending, false); pending = null; });
  $('[data-step]').addEventListener('input', (e) => {
    step = Number(e.target.value); $('[data-stepno]').textContent = `${step}手`; render();
  });
  window.addEventListener('pagehide', () => es && es.close());
})();
