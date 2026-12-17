// スワイプ交流: カードを右にスワイプでいいね、左でパス
(() => {
  const root = document.querySelector('[data-meet]'); if (!root) return;
  const $ = (s) => root.querySelector(s); const deck = $('[data-deck]');
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let queue = []; let loading = false; let ended = false; let busy = false; const seen = new Set();

  const card = (u) => { const el = document.createElement('div'); el.className = 'meet-card'; el.dataset.id = u.id;
    el.innerHTML = `<img class="meet-pic" src="${esc(u.avatar)}" alt="" draggable="false"><div class="meet-info"><b>${esc(u.name)}</b><span class="hint">@${esc(u.username)} ・ ${skinText('はにわ')} ${u.posts}件</span><p>${u.bio ? esc(u.bio) : '<span class="hint">自己紹介はまだありません</span>'}</p><a href="/u/${esc(u.username)}" class="meet-prof">プロフィールを見る</a></div><span class="meet-stamp yes">いいね</span><span class="meet-stamp no">パス</span>`;
    return el; };

  async function load() {
    if (loading || ended) return; loading = true;
    try {
      const r = await fetch('/meet/next').then((x) => x.json());
      const fresh = (r.users || []).filter((u) => !seen.has(u.id)); fresh.forEach((u) => seen.add(u.id));
      if (!fresh.length) ended = queue.length === 0 && !deck.children.length;
      queue.push(...fresh);
    } catch { /* 通信できなかった */ }
    loading = false; fill();
  }
  function fill() {
    while (deck.children.length < 3 && queue.length) deck.prepend(card(queue.shift()));
    if (queue.length < 3 && !loading && !ended) load();
    $('[data-empty]').hidden = !!deck.children.length || loading; layout();
  }
  function layout() { [...deck.children].reverse().forEach((el, i) => { if (el.dataset.drag) return; el.style.transform = `scale(${1 - i * 0.05}) translateY(${i * 10}px)`; el.style.zIndex = 10 - i; }); }
  const top = () => deck.lastElementChild;

  async function decide(like) {
    const el = top(); if (!el || busy) return; busy = true;
    el.dataset.drag = '1'; el.style.transition = 'transform .35s ease-out, opacity .35s';
    el.style.transform = `translate(${like ? 520 : -520}px, 40px) rotate(${like ? 28 : -28}deg)`; el.style.opacity = '0';
    const id = Number(el.dataset.id);
    const r = await fetch('/meet/swipe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, like }) }).then((x) => x.json()).catch(() => ({ ok: false }));
    setTimeout(() => { el.remove(); busy = false; fill(); }, 300);
    if (r.match) { $('[data-hit-text]').textContent = `${r.user.name} さんとマッチしました。`; $('[data-hit-link]').href = `/messages/${encodeURIComponent(r.user.username)}`; $('[data-hit]').hidden = false; }
  }
  $('[data-yes]').addEventListener('click', () => decide(true));
  $('[data-no]').addEventListener('click', () => decide(false));
  $('[data-hit-close]').addEventListener('click', () => { $('[data-hit]').hidden = true; });

  // ドラッグ
  let sx = 0; let sy = 0; let dragging = null;
  deck.addEventListener('pointerdown', (e) => { const el = top(); if (!el || busy || e.target.closest('a')) return; dragging = el; sx = e.clientX; sy = e.clientY; el.dataset.drag = '1'; el.style.transition = 'none'; el.setPointerCapture?.(e.pointerId); });
  deck.addEventListener('pointermove', (e) => {
    if (!dragging) return; const dx = e.clientX - sx; const dy = e.clientY - sy;
    dragging.style.transform = `translate(${dx}px, ${dy * 0.4}px) rotate(${dx / 18}deg)`;
    dragging.querySelector('.yes').style.opacity = Math.max(0, Math.min(1, dx / 90)); dragging.querySelector('.no').style.opacity = Math.max(0, Math.min(1, -dx / 90));
  });
  const up = (e) => {
    if (!dragging) return; const el = dragging; dragging = null; const dx = e.clientX - sx;
    if (Math.abs(dx) > 90) { decide(dx > 0); return; }
    delete el.dataset.drag; el.style.transition = 'transform .25s'; el.querySelector('.yes').style.opacity = 0; el.querySelector('.no').style.opacity = 0; layout();
  };
  deck.addEventListener('pointerup', up); deck.addEventListener('pointercancel', up);
  addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') decide(true); else if (e.key === 'ArrowLeft') decide(false); });
  load();
})();
