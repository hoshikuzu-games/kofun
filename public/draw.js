// 絵チャ: 同じキャンバスにみんなで描く。線は少しずつ送り合い、チャットも流れる。
(() => {
  const root = document.querySelector('[data-draw]');
  if (!root) return;
  const RID = root.dataset.draw;
  const ME = Number(root.dataset.me);
  const W = Number(root.dataset.w);
  const H = Number(root.dataset.h);
  const $ = (s) => root.querySelector(s);
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let strokes = []; // { uid, sid, color, size, pts:[x,y,...] }
  const byKey = new Map();
  let hostId = null;
  let people = [];
  let es = null;
  let ended = false;
  let color = '#111111';
  let size = 4;
  let tool = 'pen';
  const key = (uid, sid) => `${uid}:${sid}`;
  const status = (t) => { $('[data-status]').textContent = t || ''; };

  const api = (path, body) => fetch(`/draw/${RID}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then((r) => r.json()).catch(() => ({ ok: false }));

  // ---- 描く ----
  const line = (c, w, a, b) => {
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  };
  // 線 s に点 pts を足して、足した分だけ描く
  const extend = (s, pts) => {
    let last = s.pts.length ? [s.pts[s.pts.length - 2], s.pts[s.pts.length - 1]] : null;
    for (let i = 0; i < pts.length; i += 2) {
      const p = [pts[i], pts[i + 1]];
      line(s.color, s.size, last || p, p); // 最初の1点だけなら点を打つ
      last = p;
    }
    s.pts.push(...pts);
  };
  const redraw = () => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    for (const s of strokes) { const pts = s.pts; s.pts = []; extend(s, pts); }
  };
  const addStroke = (s) => { strokes.push(s); byKey.set(key(s.uid, s.sid), s); return s; };

  // ---- 自分の描き込み ----
  let cur = null;
  let buf = [];
  let chain = Promise.resolve();
  let timer = null;
  const flush = () => {
    if (!cur || !buf.length) return;
    const body = { sid: cur.sid, color: cur.color, size: cur.size, pts: buf.splice(0, 300) };
    chain = chain.then(() => api('stroke', body)).then((r) => { if (r?.error === 'full') status('キャンバスがいっぱいです。ホストが全部消すと、また描けます。'); });
  };
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) * W) / r.width * 10) / 10, Math.round(((e.clientY - r.top) * H) / r.height * 10) / 10];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (ended || cur) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    cur = addStroke({ uid: ME, sid, color: tool === 'eraser' ? '#ffffff' : color, size: tool === 'eraser' ? Math.max(size, 8) : size, pts: [] });
    const p = pos(e);
    extend(cur, p); buf.push(...p);
    timer = setInterval(flush, 70);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!cur) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const pts = [];
    for (const ev of events.length ? events : [e]) pts.push(...pos(ev));
    extend(cur, pts); buf.push(...pts);
    if (buf.length >= 280) flush();
  });
  const finish = () => { if (!cur) return; clearInterval(timer); flush(); cur = null; };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

  // ---- 受信 ----
  const members = () => {
    const el = $('[data-people]');
    el.innerHTML = people.map((m) => `<span class="chip${m.id === hostId ? ' host' : ''}" data-uid="${m.id}">
      <img class="avatar tiny" src="${m.avatar ? `/m/${m.avatar}` : haniwaAvatar(m.username || m.name)}" alt="">${esc(m.name)}${m.id === hostId ? ' <small>ホスト</small>' : ''}
      ${ME === hostId && m.id !== ME ? `<button type="button" class="link danger" data-kick="${m.id}" title="退出させる">×</button>` : ''}</span>`).join('');
    const host = ME === hostId;
    $('[data-clear]').hidden = !host;
    $('[data-end]').hidden = !host;
  };
  const chatLine = (m) => {
    const log = $('[data-chat]');
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    const div = document.createElement('div');
    div.className = `msg${m.uid === ME ? ' me' : ''}`;
    div.innerHTML = `<b>${esc(m.name)}</b> ${esc(m.text)}`;
    log.append(div);
    if (near || m.uid === ME) log.scrollTop = log.scrollHeight;
  };

  const connect = () => {
    es = new EventSource(`/draw/${RID}/events`);
    es.addEventListener('init', (e) => {
      const d = JSON.parse(e.data);
      hostId = d.hostId; people = d.members;
      strokes = []; byKey.clear();
      for (const s of d.strokes) addStroke({ ...s, pts: s.pts.slice() });
      redraw(); members();
      $('[data-chat]').innerHTML = ''; d.chat.forEach(chatLine);
      status('');
    });
    es.addEventListener('members', (e) => { const d = JSON.parse(e.data); hostId = d.hostId; people = d.members; members(); });
    es.addEventListener('stroke', (e) => {
      const d = JSON.parse(e.data);
      let s = byKey.get(key(d.uid, d.sid));
      if (!s) s = addStroke({ uid: d.uid, sid: d.sid, color: d.color, size: d.size, pts: [] });
      extend(s, d.pts);
    });
    es.addEventListener('undo', (e) => {
      const d = JSON.parse(e.data);
      const k = key(d.uid, d.sid);
      strokes = strokes.filter((s) => key(s.uid, s.sid) !== k); byKey.delete(k);
      redraw();
    });
    es.addEventListener('clear', () => { strokes = []; byKey.clear(); redraw(); status('ホストがキャンバスを消しました。'); });
    es.addEventListener('chat', (e) => chatLine(JSON.parse(e.data)));
    const stop = (msg) => { ended = true; es?.close(); finish(); status(''); $('[data-ended]').hidden = false; if (msg) $('[data-ended] p').textContent = msg; };
    es.addEventListener('ended', () => stop());
    es.addEventListener('kicked', () => stop('部屋から退出させられました。'));
    es.addEventListener('full', () => stop('この部屋は満員です。'));
    es.addEventListener('replaced', () => stop('ほかのタブで開いたため、このタブは閉じました。'));
    es.onerror = () => { if (!ended) status('接続が切れました。つなぎ直しています…'); };
  };

  // ---- 道具 ----
  const swatches = ['#111111', '#ffffff', '#e03131', '#f76707', '#f59f00', '#2f9e44', '#1c7ed6', '#7048e8', '#d6336c', '#7b5e3f', '#868e96', '#66d9e8'];
  const sw = $('[data-swatches]');
  const colorInput = $('[data-color]');
  const setColor = (c) => {
    color = c; colorInput.value = c; tool = 'pen';
    for (const b of root.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === 'pen');
    for (const b of sw.children) b.classList.toggle('on', b.dataset.c === c);
  };
  for (const c of swatches) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sw'; b.dataset.c = c; b.title = c; b.style.background = c;
    b.addEventListener('click', () => setColor(c));
    sw.append(b);
  }
  setColor('#111111');
  colorInput.addEventListener('input', () => setColor(colorInput.value));
  $('[data-size]').addEventListener('input', (e) => { size = Number(e.target.value); });
  for (const b of root.querySelectorAll('[data-tool]')) {
    b.addEventListener('click', () => {
      tool = b.dataset.tool;
      for (const x of root.querySelectorAll('[data-tool]')) x.classList.toggle('on', x === b);
    });
  }
  $('[data-undo]').addEventListener('click', () => api('action', { type: 'undo' }));
  $('[data-clear]').addEventListener('click', () => { if (confirm('キャンバスを全部消しますか？ みんなの絵が消えます。')) api('action', { type: 'clear' }); });

  // ---- 保存・投稿 ----
  const flat = () => { // 透明を白にして、PNG にする
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(canvas, 0, 0);
    return c;
  };
  $('[data-save]').addEventListener('click', () => {
    flat().toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'kofun-絵チャ.png';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
  });
  $('[data-post]').addEventListener('click', async () => {
    const caption = prompt(skinText('はにわに添えるひとこと (空でもOK)'), '');
    if (caption === null) return;
    const c = flat();
    let data = c.toDataURL('image/png');
    if (data.length > 3_500_000) data = c.toDataURL('image/jpeg', 0.9);
    status('立てています…');
    try {
      const res = await fetch('/posts', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ body: caption.trim() || '#絵チャ', images: data }).toString(), redirect: 'follow' });
      if (!res.ok) throw new Error(res.status);
      status('タイムラインに立てました。');
    } catch { status('立てられませんでした。絵が大きすぎるかもしれません。'); }
  });

  // ---- チャット・退出 ----
  $('[data-chat-form]').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    api('action', { type: 'chat', text });
  });
  root.addEventListener('click', (e) => {
    const k = e.target.closest('[data-kick]');
    if (k && confirm('この人を部屋から退出させますか？')) api('action', { type: 'kick', target: Number(k.dataset.kick) });
  });
  $('[data-leave]').addEventListener('click', async () => { ended = true; es?.close(); await api('action', { type: 'leave' }); location.href = '/draw'; });
  $('[data-end]').addEventListener('click', () => { if (confirm('部屋を終了しますか？ 全員が退出になります。')) api('action', { type: 'end' }); });

  connect();
})();
