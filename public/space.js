// スペース: ブラウザ同士で音声をやり取りする (WebRTC)。
// 話す人 (スピーカー) は、他の全員に向けて自分の音声を1本ずつ送る。聴くだけの人は受け取るだけ。
// このファイルはどの画面でも読み込まれ、参加中の接続は、画面を移っても (タイムラインを見ていても) 切れない。
// スペースの画面があるときだけ、その画面と結びつけて表示する。それ以外の画面では、下に小さなバーを出す
(() => {
  if (window.__kofunSpace) return;
  window.__kofunSpace = true;
  let SID = null; // 参加中のスペース (いなければ null)
  let ME = 0;
  const pageRoot = () => document.querySelector('[data-space]');
  const here = () => { const r = pageRoot(); return r && r.dataset.space === SID ? r : null; }; // いま開いている画面が、参加中のスペースのものか
  const $ = (sel) => (here() || pageRoot() || document.createElement('div')).querySelector(sel) || document.createElement('div');
  const SVG = (p) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const MIC = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>';
  const ICON = {
    mic: SVG(MIC),
    micoff: SVG('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>'),
    hand: SVG('<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V11M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v6.5c0 4.2-2.4 7.5-6.2 7.5-2.8 0-4-1.4-5.8-4.4l-1.3-2.1a1.5 1.5 0 0 1 2.5-1.6L8 13"/>'),
    kofun: '<svg class="verified kofun" viewBox="0 0 24 24" role="img" aria-label="古墳"><title>古墳</title><circle cx="12" cy="12" r="11" fill="#2f9e5e"/><path fill="#fff" d="M12 5.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2zM10 12l-3.2 6.6h10.4L14 12z"/></svg>',
    ai: '<svg class="verified ai" viewBox="0 0 24 24" aria-label="AI"><rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill="#7c3aed"/><text x="12" y="16.3" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11.5" font-weight="800" fill="#fff">AI</text></svg>',
    kofunHel: '<svg class="verified hel" viewBox="0 0 24 24" aria-label="Helsinki"><circle cx="12" cy="12" r="11" fill="#003580"/><g fill="#fff" transform="translate(12 12.3) scale(.62) translate(-12 -11.5)"><path d="M12 3.2c-2 0-3.3 1.5-3.3 3.3v1.3h6.6V6.5c0-1.8-1.3-3.3-3.3-3.3zM11.4 1.4h1.2V3h-1.2zM4.6 8.6a1.4 1.4 0 0 1 2.8 0v.6H4.6zM16.6 8.6a1.4 1.4 0 0 1 2.8 0v.6h-2.8zM3.4 10h17.2v1H3.4zM4.6 11.6h14.8V19H4.6zM2.6 19.6h18.8v1.6H2.6z"/></g></svg>',
    blue: '<svg class="verified blue" viewBox="0 0 24 24" aria-label="認証済み"><path fill="#1d9bf0" d="M12 1.5l2.4 1.9 3-.3 1.1 2.8 2.8 1.1-.3 3 1.9 2.4-1.9 2.4.3 3-2.8 1.1-1.1 2.8-3-.3L12 22.5l-2.4-1.9-3 .3-1.1-2.8-2.8-1.1.3-3L1.1 12 3 9.6l-.3-3 2.8-1.1 1.1-2.8 3 .3z"/><path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M7.5 12.3l3 3 6-6.3"/></svg>',
    check: '<svg class="verified" viewBox="0 0 24 24" aria-label="認証済み"><path fill="#E2A700" d="M12 1.5l2.4 1.9 3-.3 1.1 2.8 2.8 1.1-.3 3 1.9 2.4-1.9 2.4.3 3-2.8 1.1-1.1 2.8-3-.3L12 22.5l-2.4-1.9-3 .3-1.1-2.8-2.8-1.1.3-3L1.1 12 3 9.6l-.3-3 2.8-1.1 1.1-2.8 3 .3z"/><path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M7.5 12.3l3 3 6-6.3"/></svg>',
  };
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const audioBox = document.createElement('div'); // 画面を入れ替えても消えないように、body の外に置く
  audioBox.hidden = true;
  document.documentElement.appendChild(audioBox);
  const mini = document.createElement('div');
  mini.className = 'space-mini'; mini.hidden = true;
  mini.innerHTML = `<a class="space-mini-title" href="#"><span class="live">LIVE</span><span class="space-mini-name"></span></a>
    <button type="button" class="space-mini-mic" data-mini="mic" hidden></button>
    <button type="button" class="space-mini-leave" data-mini="leave">退出</button>`;
  document.documentElement.appendChild(mini);

  let notice = ''; // 状態が更新されても残しておく知らせ (リクエストが断られた、など)
  let es = null;
  let ice = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  let state = null;
  let localStream = null;
  let micAsked = false;
  const out = new Map(); // 相手の id → 自分の音声を送る接続
  const inc = new Map(); // 相手の id → { pc, audio } 相手の音声を受ける接続
  const meters = new Map(); // id → 話している強さを測るもの

  const api = (path, body, sid = SID) => fetch(`/spaces/${sid}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then((r) => r.json()).catch(() => ({ ok: false }));
  const sig = (to, data) => api('signal', { to, data });
  const status = (t) => { $('[data-status]').textContent = t || ''; };

  // ---- 話している人の見た目 (音量を測って枠を光らせる) ----
  let audioCtx = null;
  const watch = (id, stream) => {
    try {
      audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      meters.set(id, analyser);
    } catch { /* 測れなくても音は聞こえる */ }
  };
  const loop = () => {
    const buf = new Uint8Array(128);
    for (const [id, an] of meters) {
      an.getByteFrequencyData(buf);
      const level = buf.reduce((a, b) => a + b, 0) / buf.length;
      const el = document.querySelector(`[data-uid="${id}"]`);
      if (el) el.classList.toggle('speaking', level > 12);
    }
    requestAnimationFrame(loop);
  };

  // ---- 画面 ----
  const person = (m, me, host) => {
    const mine = m.id === me.id;
    const isSpk = m.role === 'host' || m.role === 'speaker';
    const buttons = host && !mine ? [
      m.role === 'listener' && !m.hand ? (m.invited ? '<span class="hint">招待中</span>' : `<button type="button" class="secondary" data-act="invite" data-target="${m.id}">スピーカーに招待</button>`) : '',
      m.role === 'speaker' ? `<button type="button" class="secondary" data-act="demote" data-target="${m.id}">リスナーに戻す</button>` : '',
      `<button type="button" class="secondary danger" data-act="kick" data-target="${m.id}">退出させる</button>`,
    ].join('') : '';
    return `<div class="person" data-uid="${m.id}">
      <a href="/u/${esc(m.username)}"><img class="avatar ${isSpk ? 'big' : 'small'}" src="${m.avatar ? `/m/${Number(m.avatar)}` : haniwaAvatar(m.username)}" alt=""></a>
      <div class="pname">${esc(m.name)}${[m.verified % 10, Math.floor(m.verified / 10) % 10].filter(Boolean).map((b) => (b === 4 ? ICON.ai : b === 2 ? ICON.kofun + ICON.kofunHel : b === 3 ? ICON.blue : ICON.check)).join('')}${m.role === 'host' ? ' <span class="badge">ホスト</span>' : ''}
        ${isSpk ? (m.muted ? `<span class="mic off" title="ミュート">${ICON.micoff}</span>` : `<span class="mic" title="話し中">${ICON.mic}</span>`) : ''}${m.hand ? `<span class="mic hand" title="手を挙げています">${ICON.hand}</span>` : ''}</div>
      ${buttons ? `<div class="pbtn">${buttons}</div>` : ''}</div>`;
  };

  // 画面の外 (他のページを見ているとき) に出す小さなバーと、ロック画面の表示
  function renderMini() {
    const me = state && state.members.find((m) => m.id === ME);
    mini.hidden = !SID || !me || !!here();
    document.documentElement.classList.toggle('has-space-mini', !mini.hidden);
    if (mini.hidden) return;
    mini.querySelector('.space-mini-title').href = `/spaces/${SID}`;
    const nreq = me.role === 'host' ? state.members.filter((m) => m.role === 'listener' && m.hand).length : 0;
    mini.querySelector('.space-mini-name').textContent = state.title + (nreq ? ` (リクエスト ${nreq})` : '');
    const isSpk = me.role === 'host' || me.role === 'speaker';
    const mic = mini.querySelector('[data-mini=mic]');
    mic.hidden = !isSpk;
    mic.innerHTML = me.muted ? ICON.micoff : ICON.mic;
    mic.setAttribute('aria-label', me.muted ? 'ミュート中 (タップで話す)' : '話し中 (タップでミュート)');
    mic.classList.toggle('muted', !!me.muted);
  }
  function mediaSession(on) {
    if (!('mediaSession' in navigator)) return;
    try {
      if (!on) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; return; }
      navigator.mediaSession.metadata = new MediaMetadata({ title: state.title, artist: 'kofun スペース' });
      navigator.mediaSession.playbackState = 'playing';
    } catch { /* 対応していなくても聴ける */ }
  }

  function render() {
    renderMini();
    const root = here();
    if (!root) return;
    const me = state.members.find((m) => m.id === ME);
    if (!me) return;
    const host = me.role === 'host';
    const isSpk = host || me.role === 'speaker';
    $('[data-speakers]').innerHTML = state.members.filter((m) => m.role !== 'listener').map((m) => person(m, me, host)).join('');
    const ls = state.members.filter((m) => m.role === 'listener').sort((a, b) => b.hand - a.hand);
    $('[data-listeners]').innerHTML = ls.map((m) => person(m, me, host)).join('') || '<p class="hint">まだいません。</p>';
    const mic = $('[data-mic]');
    mic.hidden = !isSpk;
    mic.innerHTML = me.muted ? `${ICON.micoff}ミュート中 (タップで話す)` : `${ICON.mic}話し中 (タップでミュート)`;
    mic.classList.toggle('secondary', me.muted);
    const hand = $('[data-hand]');
    hand.hidden = isSpk;
    hand.innerHTML = `${ICON.hand}${me.hand ? 'リクエストを取り消す' : 'スピーカーをリクエスト'}`;
    hand.classList.toggle('on', !!me.hand);
    if (me.hand) notice = '';
    if (!isSpk) status(me.hand ? 'リクエスト中です。ホストが許可すると、話せるようになります。' : notice);
    else if (notice) { status(notice); notice = ''; }
    // 画面上部: 参加人数・ホストへのスピーカーリクエスト一覧・招待
    $('[data-meta]').textContent = `${state.members.length}人が参加中`;
    $('[data-invite]').hidden = !(me.invited && me.role === 'listener');
    const reqs = state.members.filter((m) => m.role === 'listener' && m.hand).sort((a, b) => a.reqAt - b.reqAt);
    const box = $('[data-requests]');
    box.hidden = !(host && reqs.length);
    box.innerHTML = host && reqs.length ? `<h2>スピーカーリクエスト (${reqs.length})</h2>${reqs.map((m) => `<div class="req" data-uid="${m.id}">
      <img class="avatar small" src="${m.avatar ? `/m/${Number(m.avatar)}` : haniwaAvatar(m.username)}" alt=""><span class="grow">${esc(m.name)}</span>
      <button type="button" data-act="promote" data-target="${m.id}">許可</button><button type="button" class="secondary" data-act="deny" data-target="${m.id}">断る</button></div>`).join('')}` : '';
    $('[data-selfdemote]').hidden = !(me.role === 'speaker');
    $('[data-end]').hidden = !host;
  }

  // ---- 音声接続 ----
  const addIce = (pc, c) => {
    if (pc.remoteDescription) pc.addIceCandidate(c).catch(() => {});
    else (pc._q ||= []).push(c);
  };
  const flushIce = (pc) => { for (const c of pc._q || []) pc.addIceCandidate(c).catch(() => {}); pc._q = []; };

  const closeOut = (id) => { const pc = out.get(id); if (pc) { out.delete(id); pc.close(); } };
  const closeIn = (id) => {
    const x = inc.get(id);
    if (!x) return;
    inc.delete(id); meters.delete(id);
    x.pc.close(); x.audio.srcObject = null; x.audio.remove();
  };

  async function ensureMic() {
    if (localStream || micAsked) return localStream;
    micAsked = true;
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      watch(ME, localStream);
    } catch {
      status('マイクが使えません。ブラウザの設定でマイクを許可してください。');
      micAsked = false;
      await api('action', { type: 'selfdemote' });
    }
    return localStream;
  }

  function stopMic() {
    if (!localStream) return;
    for (const t of localStream.getTracks()) t.stop();
    localStream = null; micAsked = false; meters.delete(ME);
  }

  async function startOut(id) {
    const pc = new RTCPeerConnection(ice);
    out.set(id, pc);
    for (const t of localStream.getTracks()) pc.addTrack(t, localStream);
    pc.onicecandidate = (e) => { if (e.candidate) sig(id, { s: ME, t: 'ice', c: e.candidate }); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (out.get(id) === pc) { out.delete(id); pc.close(); setTimeout(() => state && reconcile(), 3000); }
      }
    };
    await pc.setLocalDescription(await pc.createOffer());
    sig(id, { s: ME, t: 'offer', sdp: pc.localDescription.sdp });
  }

  async function handleSignal(from, d) {
    if (d.s === from) { // 相手が音声を送ってくる (自分は受ける側)
      if (d.t === 'offer') {
        closeIn(from);
        const pc = new RTCPeerConnection(ice);
        const audio = new Audio();
        audio.autoplay = true;
        audio.playsInline = true;
        audioBox.appendChild(audio);
        inc.set(from, { pc, audio });
        pc.ontrack = (ev) => {
          audio.srcObject = ev.streams[0];
          watch(from, ev.streams[0]);
          audio.play().catch(() => { $('[data-unmute-audio]').hidden = false; });
          mediaSession(true);
        };
        pc.onicecandidate = (e) => { if (e.candidate) sig(from, { s: from, t: 'ice', c: e.candidate }); };
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') closeIn(from); };
        await pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
        flushIce(pc);
        await pc.setLocalDescription(await pc.createAnswer());
        sig(from, { s: from, t: 'answer', sdp: pc.localDescription.sdp });
      } else if (d.t === 'ice') {
        const x = inc.get(from);
        if (x) addIce(x.pc, d.c);
      }
    } else if (d.s === ME) { // 自分が送っている相手からの返事
      const pc = out.get(from);
      if (!pc) return;
      if (d.t === 'answer') { await pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }); flushIce(pc); }
      else if (d.t === 'ice') addIce(pc, d.c);
    }
  }

  // 参加者の状態に合わせて、接続をつなぎ直す
  async function reconcile() {
    const me = state.members.find((m) => m.id === ME);
    if (!me) return;
    const ids = new Set(state.members.map((m) => m.id));
    const isSpk = me.role === 'host' || me.role === 'speaker';
    for (const id of [...out.keys()]) if (!ids.has(id) || !isSpk) closeOut(id);
    for (const id of [...inc.keys()]) {
      const p = state.members.find((m) => m.id === id);
      if (!p || p.role === 'listener') closeIn(id);
    }
    if (!isSpk) { stopMic(); return; }
    if (!(await ensureMic())) return;
    for (const t of localStream.getAudioTracks()) t.enabled = !me.muted; // ミュートの状態は、サーバーの状態に合わせる
    for (const m of state.members) if (m.id !== ME && !out.has(m.id)) startOut(m.id).catch(() => closeOut(m.id));
  }

  function finish(message) {
    for (const id of [...out.keys()]) closeOut(id);
    for (const id of [...inc.keys()]) closeIn(id);
    stopMic();
    if (es) es.close();
    es = null; mediaSession(false);
    const wasHere = !!here();
    if (wasHere) {
      $('[data-room]').hidden = true;
      $('[data-join]').hidden = true;
      const ended = $('[data-ended]');
      ended.hidden = false;
      if (message) ended.querySelector('p').textContent = message;
    }
    SID = null; state = null; mini.hidden = true; document.documentElement.classList.remove('has-space-mini');
    if (!wasHere && message && !message.startsWith('退出')) alert(message); // 別の画面を見ているときも、終了や退出させられたことは知らせる
  }

  async function join() {
    const root = pageRoot();
    if (!root) return;
    if (SID && SID !== root.dataset.space) { // 別のスペースに参加中なら、先に抜ける
      await api('action', { type: 'leave' });
      finish('退出しました。');
    }
    SID = root.dataset.space; ME = Number(root.dataset.me);
    $('[data-join-btn]').disabled = true;
    try { ice = await (await fetch('/spaces/ice')).json(); } catch { /* 初期値のまま */ }
    // 参加ボタンを押した操作の中で音声を使えるようにしておく (iPhone では必要)
    try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); await audioCtx.resume(); } catch { /* 無くても動く */ }
    es = new EventSource(`/spaces/${SID}/events`);
    es.addEventListener('state', (e) => {
      state = JSON.parse(e.data);
      if (here()) { $('[data-join]').hidden = true; $('[data-room]').hidden = false; }
      render();
      reconcile();
    });
    es.addEventListener('signal', (e) => { const { from, data } = JSON.parse(e.data); handleSignal(from, data).catch(() => {}); });
    es.addEventListener('denied', () => { notice = '今回は、スピーカーのリクエストは受け入れられませんでした。'; status(notice); });
    es.addEventListener('ended', () => finish('このスペースは終了しました。'));
    es.addEventListener('kicked', () => finish('ホストにより退出しました。'));
    es.addEventListener('replaced', () => finish('別のタブでこのスペースを開いています。'));
    es.addEventListener('full', () => finish('満員のため参加できませんでした。'));
    requestAnimationFrame(loop);
  }

  // 画面が入れ替わるので、ボタンは document でまとめて受ける
  const meState = () => state && state.members.find((m) => m.id === ME);
  document.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-join-btn]')) return join();
    if (t.closest('[data-unmute-audio]')) {
      for (const { audio } of inc.values()) audio.play().catch(() => {});
      $('[data-unmute-audio]').hidden = true; return;
    }
    const mini1 = t.closest('[data-mini]');
    if (mini1) {
      if (mini1.dataset.mini === 'leave') { await api('action', { type: 'leave' }); finish('退出しました。'); }
      else if (meState()) api('action', { type: 'mute', muted: !meState().muted });
      return;
    }
    if (!t.closest('[data-space]') || !SID) return;
    if (t.closest('[data-mic]') && meState()) return api('action', { type: 'mute', muted: !meState().muted });
    if (t.closest('[data-hand]') && meState()) return api('action', { type: meState().hand ? 'lower' : 'raise' });
    if (t.closest('[data-invite-yes]')) { const r = await api('action', { type: 'accept_invite' }); if (!r.ok) status('スピーカーが満員です。'); return; }
    if (t.closest('[data-invite-no]')) return api('action', { type: 'decline_invite' });
    if (t.closest('[data-selfdemote]')) return api('action', { type: 'selfdemote' });
    if (t.closest('[data-leave]')) { await api('action', { type: 'leave' }); finish('退出しました。'); return; }
    if (t.closest('[data-end]')) { if (confirm('スペースを終了しますか？')) api('action', { type: 'end' }); return; }
    const b = t.closest('[data-act]');
    if (b) api('action', { type: b.dataset.act, target: Number(b.dataset.target) });
  });

  // 画面が入れ替わったとき: 参加中のスペースの画面なら、そのまま続きを表示する
  const bind = () => {
    const root = pageRoot();
    if (root && SID && root.dataset.space === SID && state) { root.querySelector('[data-join]').hidden = true; root.querySelector('[data-room]').hidden = false; }
    if (state) render(); else renderMini();
  };
  document.addEventListener('kofun:pagechange', bind);
  bind();
})();
