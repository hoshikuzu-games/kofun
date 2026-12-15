// スペース: ブラウザ同士で音声をやり取りする (WebRTC)。
// 話す人 (スピーカー) は、他の全員に向けて自分の音声を1本ずつ送る。聴くだけの人は受け取るだけ。
(() => {
  const root = document.querySelector('[data-space]');
  if (!root) return;
  const SID = root.dataset.space;
  const ME = Number(root.dataset.me);
  const $ = (s) => root.querySelector(s);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let es = null;
  let ice = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  let state = null;
  let localStream = null;
  let micAsked = false;
  const out = new Map(); // 相手の id → 自分の音声を送る接続
  const inc = new Map(); // 相手の id → { pc, audio } 相手の音声を受ける接続
  const meters = new Map(); // id → 話している強さを測るもの

  const api = (path, body) => fetch(`/spaces/${SID}/${path}`, {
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
      const el = root.querySelector(`[data-uid="${id}"]`);
      if (el) el.classList.toggle('speaking', level > 12);
    }
    requestAnimationFrame(loop);
  };

  // ---- 画面 ----
  const person = (m, me, host) => {
    const mine = m.id === me.id;
    const isSpk = m.role === 'host' || m.role === 'speaker';
    const buttons = host && !mine ? [
      m.role === 'listener' ? `<button type="button" data-act="promote" data-target="${m.id}">スピーカーにする</button>` : '',
      m.role === 'speaker' ? `<button type="button" class="secondary" data-act="demote" data-target="${m.id}">リスナーに戻す</button>` : '',
      `<button type="button" class="secondary danger" data-act="kick" data-target="${m.id}">退出させる</button>`,
    ].join('') : '';
    return `<div class="person" data-uid="${m.id}">
      <a href="/u/${esc(m.username)}"><img class="avatar ${isSpk ? 'big' : 'small'}" src="${m.avatar ? `/media/${Number(m.avatar)}` : '/default-avatar.jpg'}" alt=""></a>
      <div class="pname">${esc(m.name)}${m.verified ? ' <span class="vmark">✔</span>' : ''}${m.role === 'host' ? ' <span class="badge">ホスト</span>' : ''}
        ${isSpk ? (m.muted ? '<span class="mic off" title="ミュート">🔇</span>' : '<span class="mic">🎙</span>') : ''}${m.hand ? ' ✋' : ''}</div>
      ${buttons ? `<div class="pbtn">${buttons}</div>` : ''}</div>`;
  };

  function render() {
    const me = state.members.find((m) => m.id === ME);
    if (!me) return;
    const host = me.role === 'host';
    const isSpk = host || me.role === 'speaker';
    $('[data-speakers]').innerHTML = state.members.filter((m) => m.role !== 'listener').map((m) => person(m, me, host)).join('');
    const ls = state.members.filter((m) => m.role === 'listener').sort((a, b) => b.hand - a.hand);
    $('[data-listeners]').innerHTML = ls.map((m) => person(m, me, host)).join('') || '<p class="hint">まだいません。</p>';
    const mic = $('[data-mic]');
    mic.hidden = !isSpk;
    mic.textContent = me.muted ? '🔇 ミュート中 (タップで話す)' : '🎙 話し中 (タップでミュート)';
    mic.classList.toggle('secondary', me.muted);
    const hand = $('[data-hand]');
    hand.hidden = isSpk;
    hand.textContent = me.hand ? '✋ 手を下ろす' : '✋ 手を挙げる';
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
        $('[data-audio]').appendChild(audio);
        inc.set(from, { pc, audio });
        pc.ontrack = (ev) => {
          audio.srcObject = ev.streams[0];
          watch(from, ev.streams[0]);
          audio.play().catch(() => { $('[data-unmute-audio]').hidden = false; });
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
    $('[data-room]').hidden = true;
    $('[data-join]').hidden = true;
    const ended = $('[data-ended]');
    ended.hidden = false;
    if (message) ended.querySelector('p').textContent = message;
  }

  async function join() {
    $('[data-join-btn]').disabled = true;
    try { ice = await (await fetch('/spaces/ice')).json(); } catch { /* 初期値のまま */ }
    // 参加ボタンを押した操作の中で音声を使えるようにしておく (iPhone では必要)
    try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); await audioCtx.resume(); } catch { /* 無くても動く */ }
    es = new EventSource(`/spaces/${SID}/events`);
    es.addEventListener('state', (e) => {
      state = JSON.parse(e.data);
      $('[data-join]').hidden = true;
      $('[data-room]').hidden = false;
      render();
      reconcile();
    });
    es.addEventListener('signal', (e) => { const { from, data } = JSON.parse(e.data); handleSignal(from, data).catch(() => {}); });
    es.addEventListener('ended', () => finish('このスペースは終了しました。'));
    es.addEventListener('kicked', () => finish('ホストにより退出しました。'));
    es.addEventListener('replaced', () => finish('別のタブでこのスペースを開いています。'));
    es.addEventListener('full', () => finish('満員のため参加できませんでした。'));
    requestAnimationFrame(loop);
  }

  $('[data-join-btn]').addEventListener('click', join);
  $('[data-unmute-audio]').addEventListener('click', () => {
    for (const { audio } of inc.values()) audio.play().catch(() => {});
    $('[data-unmute-audio]').hidden = true;
  });
  $('[data-mic]').addEventListener('click', () => {
    const me = state.members.find((m) => m.id === ME);
    api('action', { type: 'mute', muted: !me.muted });
  });
  $('[data-hand]').addEventListener('click', () => {
    const me = state.members.find((m) => m.id === ME);
    api('action', { type: me.hand ? 'lower' : 'raise' });
  });
  $('[data-selfdemote]').addEventListener('click', () => api('action', { type: 'selfdemote' }));
  $('[data-leave]').addEventListener('click', async () => { await api('action', { type: 'leave' }); finish('退出しました。'); });
  $('[data-end]').addEventListener('click', () => { if (confirm('スペースを終了しますか？')) api('action', { type: 'end' }); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) api('action', { type: b.dataset.act, target: Number(b.dataset.target) });
  });
})();
