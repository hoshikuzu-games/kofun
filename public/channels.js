// チャンネル: 送ったメッセージがすぐ全員の画面に出る
(() => {
  const root = document.querySelector('[data-channel]');
  if (!root) return;
  const CID = root.dataset.channel;
  const ME = Number(root.dataset.me);
  const ADMIN = root.dataset.admin === '1';
  const log = root.querySelector('[data-log]');
  const form = root.querySelector('[data-form]');
  const input = root.querySelector('[data-input]');
  const toBottom = () => { log.scrollTop = log.scrollHeight; };
  const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 140;
  toBottom();

  // 自分のメッセージ (管理者はだれのでも) に削除ボタンを付ける
  const decorate = (el) => {
    if (!el.classList?.contains('cm') || el.querySelector('.cm-del')) return;
    if (Number(el.dataset.uid) !== ME && !ADMIN) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cm-del'; b.title = '削除'; b.textContent = '×';
    el.append(b);
  };
  log.querySelectorAll('.cm').forEach(decorate);
  log.addEventListener('click', async (e) => {
    const b = e.target.closest('.cm-del');
    if (b) {
      const el = b.closest('.cm');
      if (!confirm('このメッセージを削除しますか？')) return;
      await fetch(`/channels/${CID}/messages/${el.dataset.id}/delete`, { method: 'POST' });
      return;
    }
    const older = e.target.closest('[data-older]');
    if (older) {
      const first = log.querySelector('.cm');
      const r = await fetch(`/channels/${CID}/older?before=${first.dataset.id}`).then((x) => x.json()).catch(() => null);
      if (!r) return;
      const prevH = log.scrollHeight;
      const tmp = document.createElement('div'); tmp.innerHTML = r.html;
      const firstDay = log.querySelector('.cm-day');
      if (firstDay && tmp.lastElementChild?.dataset.day && firstDay.nextElementSibling?.dataset.day === tmp.lastElementChild.dataset.day) firstDay.remove(); // 同じ日の区切りを重ねない
      older.after(...tmp.childNodes);
      log.querySelectorAll('.cm').forEach(decorate);
      if (!r.more) older.remove();
      log.scrollTop = log.scrollHeight - prevH;
    }
  });

  // ---- 受け取る ----
  let readTimer = null;
  const markRead = () => { clearTimeout(readTimer); readTimer = setTimeout(() => fetch(`/channels/${CID}/read`, { method: 'POST' }).catch(() => {}), 600); };
  const pill = document.createElement('button');
  pill.type = 'button'; pill.className = 'cm-new'; pill.textContent = '新しいメッセージ ↓'; pill.hidden = true;
  root.append(pill);
  pill.onclick = () => { toBottom(); pill.hidden = true; };
  log.addEventListener('scroll', () => { if (nearBottom()) pill.hidden = true; });

  const es = new EventSource(`/channels/${CID}/events`);
  es.addEventListener('message', (e) => {
    const d = JSON.parse(e.data);
    const stick = nearBottom() || d.uid === ME;
    root.querySelector('[data-empty]')?.remove();
    const lastMsg = [...log.querySelectorAll('.cm')].pop();
    const tmp = document.createElement('div'); tmp.innerHTML = d.html;
    if (!lastMsg || lastMsg.dataset.day !== d.day) { const s = document.createElement('div'); s.className = 'cm-day'; s.textContent = d.dayLabel; log.append(s); }
    const el = tmp.firstElementChild; log.append(el); decorate(el);
    if (stick) toBottom(); else pill.hidden = false;
    if (d.uid !== ME && !document.hidden) markRead();
  });
  es.addEventListener('delete', (e) => { document.getElementById(`cm${JSON.parse(e.data).id}`)?.remove(); });
  es.addEventListener('gone', () => { es.close(); root.innerHTML = '<p class="empty">このチャンネルは削除されました。</p><p><a href="/channels">チャンネル一覧へ</a></p>'; });
  window.addEventListener('pagehide', () => es.close());

  // ---- 送る ----
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 120)}px`; };
  input.addEventListener('input', grow);
  let sending = false;
  const sendNow = async () => {
    const body = input.value.trim();
    if (!body || sending) return;
    sending = true;
    const r = await fetch(`/channels/${CID}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body }) })
      .then((x) => x.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
    sending = false;
    if (r.ok) { input.value = ''; grow(); } else alert(r.error || '送れませんでした。');
    input.focus();
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); sendNow(); });
  input.addEventListener('keydown', (e) => { // パソコン: Enterで送信 / Shift+Enterで改行
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !/iPhone|iPad|Android/.test(navigator.userAgent)) { e.preventDefault(); sendNow(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) markRead(); });
})();
