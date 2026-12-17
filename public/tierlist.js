// ティア表づくり (ブラウザの中だけで動く。作業中の内容は、この端末に自動で保存される)
(() => {
  const root = document.querySelector('[data-tier]');
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const rowsEl = $('[data-rows]'), poolEl = $('[data-pool]'), selbar = $('[data-selbar]'), statusEl = $('[data-status]');
  const titleEl = $('[data-title]');
  const KEY = 'kofun:tierlist';
  const PALETTE = ['#ff7f7f', '#ffbf7f', '#ffdf7f', '#ffff7f', '#bfff7f', '#7fff7f', '#7fffff', '#7fbfff', '#7f7fff', '#ff7fff', '#bfbfbf'];
  const MAX_ITEMS = 60;
  const fresh = () => ({ title: '', n: 0, tiers: ['S', 'A', 'B', 'C', 'D'].map((label, i) => ({ id: 't' + i, label, color: PALETTE[i], items: [] })), pool: [], items: {} });
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
  if (!st.tiers) st = fresh();
  let sel = null;
  const status = (t) => { statusEl.textContent = t; };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { status('この端末の保存容量がいっぱいです。画像を減らしてください。'); } };
  const where = (id) => st.pool.includes(id) ? st.pool : st.tiers.map((t) => t.items).find((a) => a.includes(id));
  const move = (id, list, before) => {
    const from = where(id); if (from) from.splice(from.indexOf(id), 1);
    const i = before ? list.indexOf(before) : -1;
    if (i >= 0) list.splice(i, 0, id); else list.push(id);
  };

  const itemEl = (id) => {
    const it = st.items[id]; const el = document.createElement('div');
    el.className = 'tier-item' + (it.t === 'txt' ? ' txt' : '') + (sel === id ? ' sel' : '');
    el.draggable = true; el.dataset.id = id;
    if (it.t === 'img') { const im = document.createElement('img'); im.src = it.src; im.alt = ''; im.draggable = false; el.append(im); }
    else el.textContent = it.text;
    return el;
  };
  const render = () => {
    titleEl.value = st.title || '';
    rowsEl.textContent = '';
    for (const t of st.tiers) {
      const row = document.createElement('div'); row.className = 'tier-row'; row.dataset.tier = t.id;
      const lab = document.createElement('button'); lab.type = 'button'; lab.className = 'tier-label'; lab.style.background = t.color; lab.textContent = t.label; lab.dataset.label = t.id;
      const box = document.createElement('div'); box.className = 'tier-items'; box.dataset.drop = t.id;
      for (const id of t.items) box.append(itemEl(id));
      const side = document.createElement('div'); side.className = 'tier-side';
      side.innerHTML = `<button type="button" data-color="${t.id}" aria-label="色を変える" style="background:${t.color}"></button><button type="button" data-rm="${t.id}" aria-label="この段を消す">×</button>`;
      row.append(lab, box, side); rowsEl.append(row);
    }
    poolEl.textContent = ''; poolEl.dataset.drop = 'pool';
    for (const id of st.pool) poolEl.append(itemEl(id));
    if (!st.pool.length) poolEl.dataset.empty = '未配置の画像・文字はここに並びます';
    selbar.hidden = !sel;
    if (sel) $('[data-selname]').textContent = st.items[sel].t === 'txt' ? `選択中: ${st.items[sel].text}` : '画像を選択中';
    save();
  };

  // 移動: 動かしたいものをタップ → 入れたい場所 (段・未配置) をタップ
  root.addEventListener('click', (e) => {
    const t = e.target;
    const item = t.closest('.tier-item');
    if (item) { sel = sel === item.dataset.id ? null : item.dataset.id; return render(); }
    const lab = t.closest('[data-label]');
    if (lab) {
      const tier = st.tiers.find((x) => x.id === lab.dataset.label);
      const v = prompt('段の名前', tier.label);
      if (v !== null && v.trim()) { tier.label = v.trim().slice(0, 12); render(); }
      return;
    }
    const col = t.closest('[data-color]');
    if (col) { const tier = st.tiers.find((x) => x.id === col.dataset.color); tier.color = PALETTE[(PALETTE.indexOf(tier.color) + 1) % PALETTE.length]; return render(); }
    const rm = t.closest('[data-rm]');
    if (rm) {
      const tier = st.tiers.find((x) => x.id === rm.dataset.rm);
      if (tier.items.length && !confirm('この段の中身は、未配置に戻ります。消しますか？')) return;
      st.pool.push(...tier.items); st.tiers = st.tiers.filter((x) => x !== tier); return render();
    }
    const drop = t.closest('[data-drop]');
    if (drop && sel) {
      const list = drop.dataset.drop === 'pool' ? st.pool : st.tiers.find((x) => x.id === drop.dataset.drop).items;
      move(sel, list); sel = null; render();
    }
  });
  // パソコン: ドラッグ
  let dragId = null;
  root.addEventListener('dragstart', (e) => { const it = e.target.closest?.('.tier-item'); if (!it) return; dragId = it.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
  root.addEventListener('dragover', (e) => { if (dragId && e.target.closest('[data-drop]')) e.preventDefault(); });
  root.addEventListener('drop', (e) => {
    const drop = e.target.closest('[data-drop]'); if (!drop || !dragId) return;
    e.preventDefault();
    const list = drop.dataset.drop === 'pool' ? st.pool : st.tiers.find((x) => x.id === drop.dataset.drop).items;
    const over = e.target.closest('.tier-item');
    move(dragId, list, over && over.dataset.id !== dragId ? over.dataset.id : null);
    dragId = null; sel = null; render();
  });
  root.addEventListener('dragend', () => { dragId = null; });

  titleEl.addEventListener('input', () => { st.title = titleEl.value; save(); });
  $('[data-add-tier]').addEventListener('click', () => {
    if (st.tiers.length >= 10) return status('段は10までです。');
    st.tiers.push({ id: 't' + Date.now(), label: '新しい段', color: PALETTE[st.tiers.length % PALETTE.length], items: [] }); render();
  });
  $('[data-reset]').addEventListener('click', () => { if (confirm('いまの内容を消して、最初からやり直しますか？')) { st = fresh(); sel = null; render(); } });
  $('[data-to-pool]').addEventListener('click', () => { if (sel) { move(sel, st.pool); sel = null; render(); } });
  $('[data-del-item]').addEventListener('click', () => {
    if (!sel) return;
    const l = where(sel); if (l) l.splice(l.indexOf(sel), 1); delete st.items[sel]; sel = null; render();
  });

  const count = () => Object.keys(st.items).length;
  const newId = () => 'i' + Date.now().toString(36) + (st.n = (st.n || 0) + 1);
  $('[data-add-text]').addEventListener('click', () => {
    if (count() >= MAX_ITEMS) return status(`追加できるのは ${MAX_ITEMS} 個までです。`);
    const v = prompt('文字を入れる (10文字くらいまで)', ''); if (!v || !v.trim()) return;
    const id = newId(); st.items[id] = { t: 'txt', text: v.trim().slice(0, 20) }; st.pool.push(id); render();
  });
  // 画像は、正方形に切り抜いて小さくして持つ
  const thumb = (file) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file); const im = new Image();
    im.onload = () => {
      const S = 160, c = document.createElement('canvas'); c.width = c.height = S;
      const m = Math.min(im.width, im.height); c.getContext('2d').drawImage(im, (im.width - m) / 2, (im.height - m) / 2, m, m, 0, 0, S, S);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.82));
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('read')); };
    im.src = url;
  });
  $('[data-files]').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    let skipped = 0;
    for (const f of files) {
      if (count() >= MAX_ITEMS) { skipped++; continue; }
      try { const id = newId(); st.items[id] = { t: 'img', src: await thumb(f) }; st.pool.push(id); } catch { skipped++; }
    }
    render(); if (skipped) status(`${skipped} 個は追加できませんでした。`);
  });

  // ---- 画像にする ----
  const loadImg = (src) => new Promise((r) => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = src; });
  const wrapText = (ctx, text, maxW) => {
    const lines = []; let line = '';
    for (const ch of [...text]) { if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; } else line += ch; }
    if (line) lines.push(line); return lines;
  };
  const makeImage = async () => {
    const W = 960, LAB = 150, S = 100, G = 4, PAD = 8, HEAD = 70;
    const cols = Math.floor((W - LAB - PAD) / (S + G));
    const heights = st.tiers.map((t) => Math.max(S + 2 * G, Math.ceil(t.items.length / cols) * (S + G) + G));
    const H = (st.title ? HEAD : 12) + heights.reduce((a, b) => a + b, 0) + 12;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1a1a1a'; ctx.fillRect(0, 0, W, H);
    let y = 0;
    if (st.title) { ctx.fillStyle = '#fff'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(st.title, W / 2, HEAD / 2 + 4, W - 40); y = HEAD; } else y = 12;
    const imgs = {};
    await Promise.all(Object.entries(st.items).filter(([, it]) => it.t === 'img').map(async ([id, it]) => { imgs[id] = await loadImg(it.src); }));
    st.tiers.forEach((t, i) => {
      const h = heights[i];
      ctx.fillStyle = '#2a2a2a'; ctx.fillRect(LAB, y, W - LAB, h);
      ctx.fillStyle = t.color; ctx.fillRect(0, y, LAB, h);
      ctx.fillStyle = '#111'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const ls = wrapText(ctx, t.label, LAB - 20); ls.forEach((l, k) => ctx.fillText(l, LAB / 2, y + h / 2 + (k - (ls.length - 1) / 2) * 34));
      t.items.forEach((id, k) => {
        const x = LAB + PAD / 2 + (k % cols) * (S + G), yy = y + G + Math.floor(k / cols) * (S + G), it = st.items[id];
        if (it.t === 'img' && imgs[id]) ctx.drawImage(imgs[id], x, yy, S, S);
        else if (it.t === 'txt') {
          ctx.fillStyle = '#444'; ctx.fillRect(x, yy, S, S); ctx.fillStyle = '#fff'; ctx.font = 'bold 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const tl = wrapText(ctx, it.text, S - 10).slice(0, 4); tl.forEach((l, j) => ctx.fillText(l, x + S / 2, yy + S / 2 + (j - (tl.length - 1) / 2) * 26));
        }
      });
      y += h;
    });
    return c;
  };
  const toBlob = (c, type = 'image/png', q) => new Promise((r) => c.toBlob(r, type, q));
  $('[data-save]').addEventListener('click', async () => {
    status('画像にしています…');
    const c = await makeImage(); const blob = await toBlob(c);
    const file = new File([blob], 'kofun-tier.png', { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); status('共有しました。'); return; } // iPhone: 共有シートの「画像を保存」で写真に入る
      const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
      status('保存しました。');
    } catch { status(''); }
  });
  $('[data-post]').addEventListener('click', async () => {
    const caption = prompt(skinText('はにわに添えるひとこと (空でもOK)'), '');
    if (caption === null) return;
    status('立てています…');
    const c = await makeImage();
    let data = c.toDataURL('image/png');
    if (data.length > 3_500_000) data = c.toDataURL('image/jpeg', 0.9);
    try {
      const res = await fetch('/posts', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ body: caption.trim() || `${st.title || 'ティア表'} #ティア表`, images: data }).toString(), redirect: 'follow' });
      if (!res.ok) throw new Error(res.status);
      status('タイムラインに立てました。');
    } catch { status('立てられませんでした。画像が大きすぎるかもしれません。'); }
  });

  render();
})();
