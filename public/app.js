// kofun のブラウザ側の処理 (無くても基本機能は動く)
(() => {
  const MAX_IMAGES = 4;

  // 画像を縮小して data URL にする (長辺 max px、JPEG)
  async function shrink(file, max, square = false) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (square) { // 中央を正方形に切り抜く
        const s = Math.min(sw, sh);
        sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s;
      }
      const scale = Math.min(1, max / Math.max(sw, sh));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(sw * scale);
      canvas.height = Math.round(sh * scale);
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ---- 投稿フォーム ----
  for (const form of document.querySelectorAll('[data-composer]')) {
    const textarea = form.querySelector('textarea');
    const count = form.querySelector('[data-count]');
    const fileInput = form.querySelector('[data-images]');
    const previews = form.querySelector('[data-previews]');
    const button = form.querySelector('button:not([type=button])');

    const update = () => {
      if (!count) return;
      const n = [...textarea.value].length;
      count.textContent = `${n} / 500`;
      count.classList.toggle('over', n > 500);
    };
    textarea.addEventListener('input', update);
    update();

    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
    });

    fileInput?.addEventListener('change', async () => {
      const files = [...fileInput.files];
      fileInput.value = '';
      for (const file of files) {
        if (previews.children.length >= MAX_IMAGES) { alert(`画像は ${MAX_IMAGES} 枚までです`); break; }
        if (!file.type.startsWith('image/')) continue;
        try {
          const dataUrl = await shrink(file, 1600);
          const item = document.createElement('div');
          item.className = 'preview';
          item.innerHTML = '<img alt=""><input type="hidden" name="images"><button type="button" title="外す">×</button>';
          item.querySelector('img').src = dataUrl;
          item.querySelector('input').value = dataUrl;
          item.querySelector('button').onclick = () => item.remove();
          previews.append(item);
        } catch {
          alert('この画像は読み込めませんでした');
        }
      }
    });

    form.addEventListener('submit', (e) => {
      if (!textarea.value.trim() && !previews?.children.length) { e.preventDefault(); textarea.focus(); return; }
      button.disabled = true; // 二重投稿を防ぐ
      button.textContent = '送信中…';
    });
  }

  // ---- 確認ダイアログ ----
  document.addEventListener('submit', (e) => {
    const msg = e.target.dataset?.confirm;
    if (msg && !confirm(msg)) e.preventDefault();
  }, true);

  // ---- いいね・リポスト・ブックマーク・フォローを再読み込みなしで ----
  const TOGGLES = [
    [/\/like$/, (b, d) => { b.classList.toggle('liked', d.on); b.textContent = (d.on ? '♥' : '♡') + (d.count ? ` ${d.count}` : ''); }],
    [/\/repost$/, (b, d) => { b.classList.toggle('reposted', d.on); b.textContent = '↻' + (d.count ? ` ${d.count}` : ''); }],
    [/\/bookmark$/, (b, d) => { b.classList.toggle('bookmarked', d.on); b.textContent = d.on ? '★' : '☆'; }],
    [/^\/u\/[^/]+\/follow$/, (b, d) => { b.classList.toggle('secondary', d.on); b.textContent = d.on ? 'フォロー中' : 'フォロー'; }],
  ];
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    const path = new URL(form.action, location.href).pathname;
    const toggle = TOGGLES.find(([re]) => re.test(path));
    if (!toggle || e.defaultPrevented) return;
    e.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const res = await fetch(form.action, { method: 'POST', headers: { 'x-requested-with': 'fetch' } });
      if (!res.ok) throw new Error(res.status);
      toggle[1](button, await res.json());
    } catch {
      form.submit(); // うまくいかなければ普通に送る
    } finally {
      button.disabled = false;
    }
  });

  // ---- アイコン変更 ----
  const avatarForm = document.querySelector('[data-avatar-form]');
  if (avatarForm) {
    const input = avatarForm.querySelector('[data-avatar-input]');
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      const dataUrl = await shrink(file, 400, true);
      avatarForm.querySelector('[data-avatar-value]').value = dataUrl;
      avatarForm.querySelector('[data-avatar-preview]').innerHTML = `<img class="avatar big" src="${dataUrl}" alt="">`;
      avatarForm.querySelector('[data-avatar-save]').hidden = false;
    });
  }

  // ---- その他 ----
  for (const input of document.querySelectorAll('input.copy')) {
    input.addEventListener('click', async () => {
      input.select();
      try { await navigator.clipboard.writeText(input.value); input.title = 'コピーしました'; } catch { /* 選択だけ */ }
    });
  }
  // ＋ボタン: 投稿欄へ移動して入力できる状態にする
  const focusCompose = () => {
    if (location.hash !== '#compose') return;
    const t = document.querySelector('#compose textarea');
    if (t) { t.focus(); t.scrollIntoView({ block: 'center' }); }
  };
  // 読み込み直後はブラウザの「#へのスクロール」と競合するので、読み込み完了後に行う
  if (document.readyState === 'complete') focusCompose();
  else window.addEventListener('load', () => setTimeout(focusCompose, 0));
  window.addEventListener('hashchange', focusCompose);
  document.querySelector('.fab')?.addEventListener('click', (e) => {
    if (location.pathname === '/' && location.hash === '#compose') { e.preventDefault(); focusCompose(); }
  });

  // メニュー: Esc で閉じる
  const menu = document.querySelector('details.menu');
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu?.open) menu.open = false; });

  const chat = document.querySelector('[data-chat]');
  if (chat) chat.scrollTop = chat.scrollHeight;
})();
