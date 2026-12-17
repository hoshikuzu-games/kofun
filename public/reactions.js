// 絵文字リアクション: 各はにわの下に、押された絵文字と数を出す。数字つきの絵文字を押すと、自分もつける(もう一度押すと外す)
(() => {
  const PICK = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🎉', '🔥', '👏', '🤔', '😍', '😭', '🥺', '😎', '🤣', '😊', '😅', '😆', '🥰', '😘', '😜', '🤗', '🤭', '🫡', '😴', '😱', '😡', '🥳', '🤩', '😏', '😬', '🙄', '💀', '👀', '🙌', '🤝', '💪', '✨', '💯', '✅', '❌', '⭐', '🌸', '🍺', '☕', '🍣', '🍜', '🍙', '🎮', '🎲', '🀄', '🏯', '🐶', '🐱', '🌈', '☀️', '🌙', '💤', '🎂'];
  const form = (id, emoji) => fetch(`/posts/${id}/react`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ emoji }), credentials: 'same-origin' }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const lists = new Map();

  // その投稿の絵文字を描き直す (同じはにわが画面に2つあっても、両方)
  const paint = (id, list) => {
    lists.set(id, list);
    document.querySelectorAll(`.rx[data-rx="${id}"]`).forEach((box) => {
      box.querySelectorAll('.rx-chip').forEach((c) => c.remove());
      const add = box.querySelector('.rx-add');
      for (const r of list) {
        const b = document.createElement('button'); b.type = 'button'; b.className = `rx-chip${r.mine ? ' on' : ''}`; b.dataset.e = r.e; b.setAttribute('aria-pressed', r.mine ? 'true' : 'false');
        const e = document.createElement('span'); e.className = 'e'; e.textContent = r.e;
        const n = document.createElement('span'); n.className = 'n'; n.textContent = r.n;
        b.append(e, n); box.insertBefore(b, add);
      }
    });
  };
  let loading = false; let timer = 0;
  const load = async () => {
    if (loading) return; loading = true;
    try {
      const boxes = [...document.querySelectorAll('.rx[data-rx]:not([data-rx-done])')];
      boxes.forEach((b) => { b.dataset.rxDone = '1'; });
      const ids = [...new Set(boxes.map((b) => Number(b.dataset.rx)))];
      for (let i = 0; i < ids.length; i += 50) {
        const part = ids.slice(i, i + 50);
        const j = await fetch(`/reactions?ids=${part.join(',')}`, { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
        if (j && j.ok) for (const id of part) paint(id, j.map[id] || []);
      }
    } finally { loading = false; }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(load, 120); };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  addEventListener('pageshow', () => { document.querySelectorAll('.rx[data-rx-done]').forEach((b) => delete b.dataset.rxDone); later(); });
  later();

  const toggle = async (id, emoji) => {
    const j = await form(id, emoji);
    if (j.ok) paint(id, j.list); else if (j.error) alert(j.error);
  };

  // 絵文字を選ぶ窓
  let pop = null; let popId = 0;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  const openPop = (btn, id) => {
    closePop(); popId = id;
    pop = document.createElement('div'); pop.className = 'rx-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', '絵文字を選ぶ');
    pop.innerHTML = `<div class="rx-grid">${PICK.map((e) => `<button type="button" class="rx-pick" data-e="${e}">${e}</button>`).join('')}</div>
      <form class="rx-own"><input name="e" maxlength="16" placeholder="好きな絵文字を貼る" aria-label="絵文字を入力"><button class="secondary">つける</button></form>`;
    document.body.append(pop);
    const r = btn.getBoundingClientRect(); const w = pop.offsetWidth; const h = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
    pop.style.top = `${r.bottom + h + 12 > innerHeight && r.top > h + 12 ? r.top - h - 6 : r.bottom + 6}px`;
    pop.addEventListener('click', (e) => { const p = e.target.closest('.rx-pick'); if (p) { const em = p.dataset.e; closePop(); toggle(popId, em); } });
    pop.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); const raw = new FormData(e.target).get('e').trim();
      // 複数入力されたら最初の絵文字だけ使う
      const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(raw)].map((x) => x.segment) : [raw];
      const em = seg.find((x) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(x)) || '';
      if (!em) { alert('絵文字を入れてください。'); return; }
      closePop(); toggle(popId, em); });
  };
  // 長押し: 誰がつけたか
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let who = null; let lpTimer = 0; let lpDone = false; let lpStart = null;
  const closeWho = () => { if (who) { who.remove(); who = null; } };
  const showWho = async (chip, id, emoji) => {
    closePop(); closeWho();
    const j = await fetch(`/posts/${id}/reactors?emoji=${encodeURIComponent(emoji)}`, { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
    if (!j || !j.ok) return;
    who = document.createElement('div'); who.className = 'rx-pop rx-who'; who.setAttribute('role', 'dialog');
    who.innerHTML = `<div class="rx-who-h"><span class="e">${esc(emoji)}</span> ${j.users.length}人</div><ul>${j.users.map((u) => `<li><a href="/u/${encodeURIComponent(u.username)}"><img class="avatar" src="${u.avatar_media_id ? `/m/${Number(u.avatar_media_id)}` : '/default-avatar.png'}" alt=""><b>${esc(u.display_name || u.username)}</b> <small>@${esc(u.username)}</small></a></li>`).join('')}</ul>`;
    document.body.append(who);
    const r = chip.getBoundingClientRect(); const w = who.offsetWidth; const h = who.offsetHeight;
    who.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
    who.style.top = `${r.bottom + h + 12 > innerHeight && r.top > h + 12 ? r.top - h - 6 : r.bottom + 6}px`;
  };
  document.addEventListener('pointerdown', (e) => {
    const chip = e.target.closest('.rx-chip');
    if (!e.target.closest('.rx-who')) closeWho();
    if (!chip) return;
    lpDone = false; lpStart = [e.clientX, e.clientY];
    clearTimeout(lpTimer);
    const id = Number(chip.closest('.rx').dataset.rx); const emoji = chip.dataset.e; const at = chip.getBoundingClientRect();
    lpTimer = setTimeout(() => { lpDone = true; showWho(chip.isConnected ? chip : { getBoundingClientRect: () => at }, id, emoji); }, 450);
  });
  const lpCancel = () => clearTimeout(lpTimer);
  document.addEventListener('pointerup', lpCancel); document.addEventListener('pointercancel', lpCancel);
  document.addEventListener('pointermove', (e) => { if (lpStart && Math.hypot(e.clientX - lpStart[0], e.clientY - lpStart[1]) > 10) lpCancel(); });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('.rx-chip')) { e.preventDefault(); if (!lpDone) { const c = e.target.closest('.rx-chip'); showWho(c, Number(c.closest('.rx').dataset.rx), c.dataset.e); } lpDone = true; } });
  document.addEventListener('click', (e) => {
    const add = e.target.closest('.rx-add');
    if (add) { e.preventDefault(); const id = Number(add.closest('.rx').dataset.rx); if (pop && popId === id) closePop(); else openPop(add, id); return; }
    const chip = e.target.closest('.rx-chip');
    if (chip) { e.preventDefault(); if (lpDone) { lpDone = false; return; } toggle(Number(chip.closest('.rx').dataset.rx), chip.dataset.e); return; }
    if (pop && !e.target.closest('.rx-pop')) closePop();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePop(); closeWho(); } });
  // キーボードが出ると画面がずれてscrollが飛ぶので、入力中は閉じない
  addEventListener('scroll', () => { if (pop && pop.contains(document.activeElement)) return; closePop(); closeWho(); }, { passive: true });
})();
