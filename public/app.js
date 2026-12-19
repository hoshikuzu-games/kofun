// Helsinki スキンのときは、画面に出す「はにわ」を Helsinki と言い換える (人が書いた文章には使わない)
window.skinText = (s) => (document.documentElement.dataset.skin === 'helsinki' ? s.replace(/はにわる/g, 'Helsinkiする').replace(/はにわ/g, 'Helsinki').replace(/古墳/g, 'ヘルシンキ').replace(/kofun/g, 'Helsinki').replace(/いいね/g, 'Moi') : document.documentElement.dataset.like === 'plain' ? s : s.replace(/いいね/g, '古墳'));
// ピンチ・ダブルタップの拡大を止める (iPhone Safari は viewport の指定だけでは拡大できてしまう)
['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => document.addEventListener(n, (e) => e.preventDefault()));
// ゲームなどのリアルタイム接続: アプリを閉じたり別タブに行ったりして戻ったとき、つなぎ直して最新の状態をもらう
(() => {
  const Native = window.EventSource; if (!Native) return;
  window.EventSource = class {
    constructor(url, opts) {
      this.url = url; this.opts = opts; this.ls = []; this.closed = false; this.onerror = null; this.onmessage = null; this.onopen = null;
      this.keep = /\/(spaces|draw)\//.test(String(url)); // 音声・お絵かきは、これまでどおり
      this.open();
      if (this.keep) return;
      this.hiddenAt = 0;
      this.resume = () => {
        if (this.closed) return;
        if (document.hidden) { this.hiddenAt = Date.now(); return; }
        const away = this.hiddenAt ? Date.now() - this.hiddenAt : 0; this.hiddenAt = 0;
        if (away > 2000 || this.es.readyState !== 1) this.open();
      };
      document.addEventListener('visibilitychange', this.resume); addEventListener('pageshow', this.resume); addEventListener('online', () => { if (!this.closed) this.open(); });
    }
    open() {
      try { this.es && this.es.close(); } catch { /* すでに閉じている */ }
      const es = new Native(this.url, this.opts); this.es = es;
      for (const [t, f] of this.ls) es.addEventListener(t, f);
      es.onopen = (e) => { if (this.onopen) this.onopen(e); };
      es.onmessage = (e) => { if (this.onmessage) this.onmessage(e); };
      es.onerror = (e) => {
        if (this.onerror) this.onerror(e);
        // サーバーの再起動などで切れたままになったら、少し待ってつなぎ直す (部屋が本当になければ、回数でやめる)
        if (!this.keep && !this.closed && es.readyState === 2 && this.es === es && (this.retries = (this.retries || 0) + 1) <= 20) setTimeout(() => { if (!this.closed && this.es === es) this.open(); }, 3000);
      };
    }
    addEventListener(t, f) { this.ls.push([t, f]); this.es.addEventListener(t, f); }
    removeEventListener(t, f) { this.ls = this.ls.filter((x) => x[0] !== t || x[1] !== f); this.es.removeEventListener(t, f); }
    close() { this.closed = true; this.es.close(); if (this.resume) { document.removeEventListener('visibilitychange', this.resume); removeEventListener('pageshow', this.resume); } }
    get readyState() { return this.closed ? 2 : this.es.readyState; }
  };
})();

// kofun のブラウザ側の処理 (無くても基本機能は動く)
(() => {
  const MAX_IMAGES = 4;

  // 画像を縮小して data URL にする (長辺 max px、JPEG)

  // アイコンの位置・大きさを決める切り抜き画面。決定すると 400px の正方形 JPEG を返す
  function cropAvatar(file, { w: BW = 280, h: BH = 280, outW = 400, outH = 400, title = 'アイコンの位置と大きさ', round = true } = {}) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.onload = () => {
        const base = Math.max(BW / img.naturalWidth, BH / img.naturalHeight); // 枠をちょうど覆う倍率
        let zoom = 1, ox = 0, oy = 0; // 画像中心の枠中心からのずれ(px)
        const wrap = document.createElement('div');
        wrap.className = 'crop-back';
        wrap.innerHTML = `<div class="crop" role="dialog" aria-label="アイコンの調整">
          <p class="crop-title">${title}</p>
          <div class="crop-stage" style="width:${BW}px;height:${BH}px"><img alt="" draggable="false"><div class="crop-ring${round ? '' : ' rect'}"></div></div>
          <input class="crop-zoom" type="range" min="1" max="4" step="0.01" value="1" aria-label="拡大">
          <p class="hint">ドラッグで動かして、スライダー(またはピンチ)で大きさを変えられます。</p>
          <div class="crop-actions"><button type="button" class="secondary" data-no>キャンセル</button><button type="button" data-ok>決定</button></div>
        </div>`;
        const stage = wrap.querySelector('.crop-stage');
        const pic = stage.querySelector('img');
        const range = wrap.querySelector('.crop-zoom');
        pic.src = url;
        const clamp = () => {
          const w = img.naturalWidth * base * zoom, h = img.naturalHeight * base * zoom;
          const mx = Math.max(0, (w - BW) / 2), my = Math.max(0, (h - BH) / 2);
          ox = Math.min(mx, Math.max(-mx, ox)); oy = Math.min(my, Math.max(-my, oy));
        };
        const draw = () => {
          clamp();
          const k = base * zoom;
          pic.style.width = img.naturalWidth * k + 'px';
          pic.style.height = img.naturalHeight * k + 'px';
          pic.style.transform = `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px))`;
          range.value = zoom;
        };
        const pts = new Map();
        let last = 0;
        stage.addEventListener('pointerdown', (e) => {
          stage.setPointerCapture(e.pointerId);
          pts.set(e.pointerId, [e.clientX, e.clientY]);
          if (pts.size === 2) { const [a, b] = [...pts.values()]; last = Math.hypot(a[0] - b[0], a[1] - b[1]); }
        });
        stage.addEventListener('pointermove', (e) => {
          const prev = pts.get(e.pointerId);
          if (!prev) return;
          pts.set(e.pointerId, [e.clientX, e.clientY]);
          if (pts.size === 2) {
            const [a, b] = [...pts.values()];
            const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
            if (last) zoom = Math.min(4, Math.max(1, zoom * d / last));
            last = d;
          } else { ox += e.clientX - prev[0]; oy += e.clientY - prev[1]; }
          draw();
        });
        const up = (e) => { pts.delete(e.pointerId); last = 0; };
        stage.addEventListener('pointerup', up);
        stage.addEventListener('pointercancel', up);
        stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.min(4, Math.max(1, zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); draw(); }, { passive: false });
        range.addEventListener('input', () => { zoom = Number(range.value); draw(); });
        const close = (val) => { URL.revokeObjectURL(url); wrap.remove(); document.removeEventListener('keydown', onKey); resolve(val); };
        const onKey = (e) => { if (e.key === 'Escape') close(null); };
        document.addEventListener('keydown', onKey);
        wrap.querySelector('[data-no]').addEventListener('click', () => close(null));
        wrap.querySelector('[data-ok]').addEventListener('click', () => {
          const k = base * zoom;
          const sw = BW / k, sh = BH / k; // 元画像上で切り抜く範囲
          const sx = img.naturalWidth / 2 - ox / k - sw / 2;
          const sy = img.naturalHeight / 2 - oy / k - sh / 2;
          const c = document.createElement('canvas');
          c.width = outW; c.height = outH;
          const g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, outW, outH);
          g.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
          close(c.toDataURL('image/jpeg', 0.88));
        });
        document.body.appendChild(wrap);
        draw();
      };
      img.src = url;
    });
  }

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
      return canvas.toDataURL('image/jpeg', 0.78);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ページを開くたびに (ページ移動のあとも) 組み立て直す部分

  // キーボードが出ても、画面の見えている範囲にぴったり合わせる (道具バーがキーボードの上に来る)
  function fitComposeScreen() {
    const screen = document.querySelector('[data-compose-screen]');
    const vv = window.visualViewport;
    if (!screen || !vv) return;
    const fit = () => { screen.style.setProperty('--vvh', `${vv.height}px`); screen.style.setProperty('--vvt', `${vv.offsetTop}px`); };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
  }

  // 返信画面: 書きかけがあるときのキャンセルは確認する。下書きの保存はしない
  function initReplyCompose(form, textarea, previews) {
    const submit = document.querySelector('[data-submit]');
    const sync = () => submit.classList.toggle('is-empty', !textarea.value.trim() && !previews.children.length);
    textarea.addEventListener('input', sync);
    new MutationObserver(sync).observe(previews, { childList: true });
    sync();
    document.querySelector('[data-cancel]')?.addEventListener('click', (e) => {
      if (textarea.value.trim() && !confirm('書きかけの返信を破棄しますか？')) { e.preventDefault(); textarea.focus(); }
      else { e.preventDefault(); if (history.length > 1) history.back(); else location.href = document.querySelector('[data-cancel]').href; }
    });
    fitComposeScreen();
  }

  // ---- 投稿画面の追加機能: 投票・スペース・下書き ----
  function initCompose(form, textarea, previews) {
    const pollBox = form.querySelector('[data-poll-edit]');
    const pollOpts = [...pollBox.querySelectorAll('input[name=poll_opt]')];
    const hours = pollBox.querySelector('[name=poll_hours]');
    const note = form.querySelector('[data-space-note]');
    const submit = document.querySelector('[data-submit]');
    const submitLabel = submit.textContent;
    const promptText = textarea.placeholder; // 通常のときの問いかけ (スペースのあと元に戻す)
    const attach = form.querySelector('.attach');
    const pollBtn = form.querySelector('[data-poll-toggle]');
    const spaceBtn = form.querySelector('[data-space-toggle]');
    const KEY = `kofun:drafts:${form.dataset.uid}`;
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { list: [] }; } catch { return { list: [] }; } };
    const store = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* 容量いっぱいなど */ } };

    const setPoll = (on) => {
      pollBox.hidden = !on;
      pollBtn.classList.toggle('on', on);
      for (const i of pollOpts) i.disabled = !on; // 閉じている間は送らない
      attach.hidden = on; // 投票と画像は同時に付けられない
      if (on) pollOpts[0].focus();
    };
    const setSpace = (on) => {
      form.classList.toggle('mode-space', on);
      note.hidden = !on;
      spaceBtn.classList.toggle('on', on);
      if (on) setPoll(false);
      pollBtn.hidden = on; attach.hidden = on || !pollBox.hidden;
      submit.textContent = on ? 'スペース開始' : submitLabel;
      if (on) submit.setAttribute('formaction', '/spaces'); else submit.removeAttribute('formaction');
      textarea.placeholder = on ? 'スペースのタイトル' : promptText;
      if (on) textarea.maxLength = 60; else textarea.removeAttribute('maxlength');
      textarea.focus();
    };
    const showOpts = (n) => pollOpts.forEach((o, i) => { o.hidden = i >= Math.max(2, n); });
    const addBtn = form.querySelector('[data-poll-add]');
    addBtn.addEventListener('click', () => {
      const next = pollOpts.find((o) => o.hidden);
      if (next) { next.hidden = false; next.focus(); }
      addBtn.hidden = !pollOpts.some((o) => o.hidden);
    });
    // 予約投稿: 日時を選ぶ欄を出す。出している間だけ送る (投票・スペースとは同時に使えない)
    const schedBox = form.querySelector('[data-sched]');
    const schedBtn = form.querySelector('[data-sched-toggle]');
    const schedInput = schedBox?.querySelector('input');
    const setSched = (on) => {
      if (!schedBox) return;
      schedBox.hidden = !on; schedInput.disabled = !on;
      schedBtn.classList.toggle('on', on);
      submit.textContent = on ? '予約する' : submitLabel;
      if (on) {
        setPoll(false); if (form.classList.contains('mode-space')) setSpace(false);
        if (!schedInput.value) { const d = new Date(Date.now() + 9 * 3600e3 + 3600e3); const p = (n) => String(n).padStart(2, '0'); /* 日本時間の、次の時刻ちょうど */ schedInput.value = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:00`; }
      }
    };
    pollBtn.addEventListener('click', () => { if (pollBox.hidden) setSched(false); setPoll(pollBox.hidden); });
    spaceBtn.addEventListener('click', () => { const on = !form.classList.contains('mode-space'); if (on) setSched(false); setSpace(on); });
    schedBtn?.addEventListener('click', () => setSched(schedBox.hidden));
    setPoll(false);

    // 今の内容 (本文と投票)
    const current = () => ({
      text: textarea.value,
      poll: !pollBox.hidden,
      opts: pollOpts.map((o) => o.value),
      hours: hours.value,
    });
    const isEmpty = (c) => !c.text.trim() && !(c.poll && c.opts.some((o) => o.trim()));
    const apply = (c) => {
      textarea.value = c.text || '';
      textarea.dispatchEvent(new Event('input'));
      const opts = c.opts || [];
      pollOpts.forEach((o, i) => { o.value = opts[i] || ''; });
      showOpts(opts.filter((o) => o).length);
      addBtn.hidden = !pollOpts.some((o) => o.hidden);
      if (c.hours) hours.value = c.hours;
      setPoll(!!c.poll);
    };
    showOpts(2);

    // 自動保存: 閉じても、次に開いたとき続きから書ける。投稿に成功したら消える
    const d0 = load();
    if (d0.cur) {
      if (textarea.value) { /* 他のアプリから共有された内容があるときは、そちらを優先する */ }
      else if (!d0.cur.sent || document.querySelector('.flash.error')) apply(d0.cur); // 失敗して戻ってきたときは復元
      else { delete d0.cur; store(d0); }
    }
    let timer;
    const autosave = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const d = load(); const c = current();
        if (isEmpty(c)) delete d.cur; else d.cur = c;
        store(d);
      }, 300);
    };
    form.addEventListener('input', autosave);
    form.addEventListener('submit', () => { clearTimeout(timer); const d = load(); d.cur = { ...current(), sent: true }; store(d); });

    // いまの内容を下書き一覧に移して、入力欄を空にする
    const saveCurrent = () => {
      const c = current(); if (isEmpty(c)) return false;
      clearTimeout(timer);
      const d = load();
      d.list.unshift({ ...c, id: Date.now(), at: Date.now() });
      d.list = d.list.slice(0, 20);
      delete d.cur; store(d);
      apply({ text: '', opts: [], poll: false });
      return true;
    };
    const leave = () => { if (history.length > 1) history.back(); else location.href = '/'; };

    // 投稿ボタンは、文字か画像があるときだけ濃くする
    const sync = () => submit.classList.toggle('is-empty', !textarea.value.trim() && !previews.children.length);
    textarea.addEventListener('input', sync);
    new MutationObserver(sync).observe(previews, { childList: true });
    sync();

    // キャンセル: 書きかけがあれば、保存するか削除するか選ぶ
    document.querySelector('[data-cancel]')?.addEventListener('click', (e) => {
      e.preventDefault();
      if (isEmpty(current()) && !previews.children.length) { clearTimeout(timer); const d = load(); delete d.cur; store(d); leave(); return; }
      const sheet = document.createElement('div');
      sheet.className = 'crop-back sheet';
      sheet.innerHTML = '<div class="crop" role="dialog"><button type="button" data-keep>下書きを保存</button><button type="button" class="danger" data-drop>削除</button><button type="button" class="secondary" data-back>編集を続ける</button></div>';
      sheet.querySelector('[data-keep]').onclick = () => { saveCurrent(); sheet.remove(); leave(); };
      sheet.querySelector('[data-drop]').onclick = () => { clearTimeout(timer); const d = load(); delete d.cur; store(d); sheet.remove(); leave(); };
      sheet.querySelector('[data-back]').onclick = () => { sheet.remove(); textarea.focus(); };
      sheet.addEventListener('click', (e2) => { if (e2.target === sheet) sheet.remove(); });
      document.body.appendChild(sheet);
    });

    // キーボードが出ても、画面の見えている範囲にぴったり合わせる (道具バーがキーボードの上に来る)
    fitComposeScreen();

    // 下書き一覧
    document.querySelector('[data-drafts]')?.addEventListener('click', () => {
      const wrap = document.createElement('div');
      wrap.className = 'crop-back';
      wrap.innerHTML = '<div class="crop drafts" role="dialog" aria-label="下書き"><p class="crop-title">下書き</p><button type="button" data-save>いまの内容を下書きに保存</button><ul class="draft-list"></ul><p class="hint">この端末のブラウザに保存されます (画像は保存されません)。</p><div class="crop-actions"><button type="button" class="secondary" data-close>閉じる</button></div></div>';
      const ul = wrap.querySelector('.draft-list');
      const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); textarea.focus(); };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', onKey);
      const render = () => {
        const d = load();
        wrap.querySelector('[data-save]').disabled = isEmpty(current());
        ul.innerHTML = '';
        if (!d.list.length) { ul.innerHTML = '<li class="hint">保存した下書きはありません。</li>'; return; }
        for (const item of d.list) {
          const li = document.createElement('li');
          const open = document.createElement('button');
          open.type = 'button'; open.className = 'draft-item';
          const t = (item.text || '').trim() || '(投票のみ)';
          open.textContent = t.length > 40 ? `${t.slice(0, 40)}…` : t;
          const when = document.createElement('span');
          when.className = 'hint'; when.textContent = new Date(item.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          open.append(when);
          open.addEventListener('click', () => {
            if (!isEmpty(current()) && !confirm('いま書いている内容は消えます。この下書きを開きますか？')) return;
            apply(item); // 開いた下書きは一覧から外す (また保存すれば戻せる)
            const dd = load(); dd.list = dd.list.filter((x) => x.id !== item.id); store(dd); autosave();
            close();
          });
          const del = document.createElement('button');
          del.type = 'button'; del.className = 'draft-del'; del.title = '削除'; del.textContent = '×';
          del.addEventListener('click', () => { const dd = load(); dd.list = dd.list.filter((x) => x.id !== item.id); store(dd); render(); });
          li.append(open, del); ul.append(li);
        }
      };
      wrap.querySelector('[data-save]').addEventListener('click', () => {
        if (!saveCurrent()) return;
        render();
      });
      wrap.querySelector('[data-close]').addEventListener('click', close);
      wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
      document.body.appendChild(wrap);
      render();
    });
  }

  const initComposers = () => {
  for (const form of document.querySelectorAll('[data-composer]')) {
    const textarea = form.querySelector('textarea');
    const count = form.querySelector('[data-count]');
    const fileInput = form.querySelector('[data-images]');
    const previews = form.querySelector('[data-previews]');
    const button = form.querySelector('button:not([type=button])') || document.querySelector('[data-submit]'); // 投稿画面のボタンは上のバーにある

    const update = () => {
      if (!count) return;
      const n = [...textarea.value].length;
      count.textContent = `${n} 文字`;
      count.classList.toggle('over', n > 20000);
    };
    textarea.addEventListener('input', update);
    update();

    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
    });

    // ---- #タグの候補 ----
    // 「#」のあとに文字を打つと、すでに使われているタグを出す。選ぶとその場で入力される
    if (fileInput) { // 投稿欄だけ (メッセージ欄には付けない)
      const box = document.createElement('div');
      box.className = 'suggest';
      box.hidden = true;
      textarea.after(box);
      let timer; let seq = 0;
      const TAG_AT_CARET = /(^|[\s　])[#＃]([\p{L}\p{N}_]{0,50})$/u;
      const hide = () => { box.hidden = true; box.innerHTML = ''; };
      textarea.addEventListener('input', () => {
        clearTimeout(timer);
        const before = textarea.value.slice(0, textarea.selectionStart);
        const m = TAG_AT_CARET.exec(before);
        if (!m) { hide(); return; }
        timer = setTimeout(async () => {
          const mine = ++seq;
          try {
            const rows = await (await fetch(`/tags/suggest?q=${encodeURIComponent(m[2])}`)).json();
            if (mine !== seq) return; // 古い返事は捨てる
            const typed = m[2].normalize('NFKC').toLowerCase();
            const shown = rows.filter((r) => r.tag !== typed || rows.length > 1);
            if (!shown.length) { hide(); return; }
            box.innerHTML = '';
            for (const r of shown) {
              const b = document.createElement('button');
              b.type = 'button';
              b.innerHTML = '<b></b><span class="hint"></span>';
              b.querySelector('b').textContent = `#${r.tag}`;
              b.querySelector('.hint').textContent = `${r.n}件`;
              // mousedown だと入力欄からフォーカスが外れる前に処理できる
              b.addEventListener('mousedown', (e) => {
                e.preventDefault();
                const pos = textarea.selectionStart;
                const head = textarea.value.slice(0, pos).replace(TAG_AT_CARET, (all, pre) => `${pre}#${r.tag} `);
                textarea.value = head + textarea.value.slice(pos);
                textarea.setSelectionRange(head.length, head.length);
                textarea.dispatchEvent(new Event('input'));
                hide();
                textarea.focus();
              });
              box.append(b);
            }
            box.hidden = false;
          } catch { hide(); }
        }, 120);
      });
      textarea.addEventListener('blur', () => setTimeout(hide, 150));
    }

    fileInput?.addEventListener('change', async () => {
      const files = [...fileInput.files];
      fileInput.value = '';
      for (const file of files) {
        if (previews.children.length >= MAX_IMAGES) { alert(`画像は ${MAX_IMAGES} 枚までです`); break; }
        if (!file.type.startsWith('image/')) continue;
        if (previews.querySelector('video')) { alert('動画と画像は一緒に付けられません'); break; }
        try {
          const dataUrl = await shrink(file, 1280);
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

    // ---- 動画: 選んだらすぐ2MBずつ送っておき、投稿するときはIDだけ付ける ----
    // 表紙(JPEG)を作る: 動画の少し先の1コマ
    const grabPoster = (video, dur) => new Promise((ok) => {
      const done = (v) => { video.onseeked = null; ok(v); };
      try {
        video.onseeked = () => {
          try {
            const w = video.videoWidth, h = video.videoHeight; if (!w || !h) return done(null);
            const k = Math.min(1, 640 / Math.max(w, h)); const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
            c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
            c.toBlob((b) => done(b && b.size < 380 * 1024 ? b : null), 'image/jpeg', 0.72);
          } catch { done(null); }
        };
        video.currentTime = Math.min(0.4, (Number.isFinite(dur) ? dur : 1) / 3);
        setTimeout(() => done(null), 4000);
      } catch { done(null); }
    });
    // 通信量を減らすため、大きい動画は端末の中で 720p・約1.6Mbps に作り直す (動画の長さと同じだけ時間がかかる)。できない端末ではそのまま送る
    const compressVideo = async (url, dur, onProgress, isCancelled) => {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!window.MediaRecorder || !AC || !HTMLCanvasElement.prototype.captureStream) return null;
      const mime = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
      if (!mime) return null;
      const v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.src = url;
      let ac = null;
      try {
        await new Promise((ok, ng) => { v.onloadedmetadata = ok; v.onerror = ng; setTimeout(ng, 8000); });
        const sc = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
        const cw = Math.max(2, Math.round(v.videoWidth * sc / 2) * 2); const ch = Math.max(2, Math.round(v.videoHeight * sc / 2) * 2);
        const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch; const g = canvas.getContext('2d');
        ac = new AC(); await ac.resume();
        const dst = ac.createMediaStreamDestination(); ac.createMediaElementSource(v).connect(dst); // スピーカーにはつながない(音は出ない)
        const stream = canvas.captureStream(30); dst.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1600000, audioBitsPerSecond: 96000 });
        const parts = []; rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
        const stopped = new Promise((ok) => { rec.onstop = ok; });
        let alive = true; const draw = () => { if (!alive) return; g.drawImage(v, 0, 0, cw, ch); onProgress(v.currentTime / (dur || v.duration || 1)); requestAnimationFrame(draw); };
        rec.start(1000); await v.play(); draw();
        await new Promise((ok, ng) => { v.onended = ok; v.onerror = ng; const t = setInterval(() => { if (isCancelled()) { clearInterval(t); ng(new Error('cancel')); } }, 500); setTimeout(() => { clearInterval(t); ng(new Error('timeout')); }, ((dur || 60) * 2 + 15) * 1000); });
        alive = false; rec.stop(); await stopped;
        return new Blob(parts, { type: mime.split(';')[0] });
      } catch { return null; } finally { try { v.pause(); } catch { /* 終わり */ } try { ac && ac.close(); } catch { /* 終わり */ } }
    };
    const videoInput = form.querySelector('[data-video]');
    videoInput?.addEventListener('change', async () => {
      const file = videoInput.files[0];
      videoInput.value = '';
      if (!file) return;
      const MAX_VIDEO = 24 * 1024 * 1024; const RAW_LIMIT = 400 * 1024 * 1024; const COMPRESS_OVER = 8 * 1024 * 1024; const CHUNK = 2 * 1024 * 1024; const MAX_SEC = 60;
      if (!file.type.startsWith('video/')) { alert('動画を選んでください'); return; }
      if (previews.children.length) { alert('動画は、画像や別の動画と一緒には付けられません'); return; }
      if (file.size > RAW_LIMIT) { alert(`動画が大きすぎます (${Math.round(file.size / 1048576)}MB)。短くしてください。`); return; }
      const item = document.createElement('div');
      item.className = 'preview video-preview';
      item.dataset.uploading = '1';
      item.innerHTML = '<video muted playsinline preload="metadata"></video><span class="vp-prog">準備中…</span><input type="hidden" name="video"><button type="button" title="外す">×</button>';
      const url = URL.createObjectURL(file);
      const video = item.querySelector('video');
      const prog = item.querySelector('.vp-prog');
      let cancelled = false;
      const drop = () => { cancelled = true; item.remove(); URL.revokeObjectURL(url); };
      item.querySelector('button').onclick = drop;
      video.src = url;
      previews.append(item);
      // 長さの確認 (読めない形式なら、サーバーの確認に任せる)
      const dur = await new Promise((ok) => { video.onloadedmetadata = () => ok(video.duration); video.onerror = () => ok(NaN); setTimeout(() => ok(NaN), 4000); });
      if (dur > MAX_SEC + 1) { alert(`動画が長すぎます (${Math.round(dur)}秒)。1分までです。`); drop(); return; }
      const poster = await grabPoster(video, dur);
      let blob = file;
      if (file.size > COMPRESS_OVER && !cancelled) {
        prog.textContent = '小さくしています… 0%';
        const small = await compressVideo(url, dur, (p) => { prog.textContent = `小さくしています… ${Math.min(99, Math.round(p * 100))}%`; }, () => cancelled);
        if (small && small.size > 0 && small.size < file.size) blob = small;
      }
      if (cancelled) return;
      if (blob.size > MAX_VIDEO) { alert(`動画が大きすぎます (${Math.round(blob.size / 1048576)}MB)。${MAX_VIDEO / 1048576}MBまでです。短くするか、画質を下げてください。`); drop(); return; }
      const upload = crypto.randomUUID();
      const post = async (path, body) => {
        for (let attempt = 0; attempt < 3; attempt++) { // 電波が不安定でも、失敗した部分だけやり直す
          try {
            const r = await fetch(`/media/video/${upload}/${path}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body });
            const j = await r.json().catch(() => ({}));
            if (r.ok && j.ok) return j;
            if (r.status < 500) throw new Error(j.error || '動画を送れませんでした');
          } catch (e) { if (attempt === 2 || e.message?.includes('動画')) throw e; }
          await new Promise((ok) => setTimeout(ok, 800 * (attempt + 1)));
        }
        throw new Error('動画を送れませんでした。通信を確認してください。');
      };
      try {
        const n = Math.ceil(blob.size / CHUNK);
        for (let i = 0; i < n; i++) {
          if (cancelled) return;
          await post(String(i), blob.slice(i * CHUNK, (i + 1) * CHUNK));
          prog.textContent = `${Math.round(((i + 1) / n) * 100)}%`;
        }
        if (cancelled) return;
        const done = await post(`finish?n=${n}`, '');
        if (poster) { try { await fetch(`/m/${done.id}/poster`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: poster }); } catch { /* 表紙がなくても投稿できる */ } }
        item.querySelector('input').value = done.id; delete item.dataset.uploading; prog.remove();
      } catch (e) { if (!cancelled) { alert(e.message || '動画を送れませんでした'); drop(); } }
    });

    if (form.querySelector('[data-poll-toggle]')) initCompose(form, textarea, previews);
    else if (form.dataset.reply) initReplyCompose(form, textarea, previews);

    form.addEventListener('submit', (e) => {
      if (previews?.querySelector('[data-uploading]')) { e.preventDefault(); alert('動画を送っています。少し待ってください。'); return; }
      if (!textarea.value.trim() && !previews?.children.length) { e.preventDefault(); textarea.focus(); return; }
      button.disabled = true; // 二重投稿を防ぐ
      button.textContent = '送信中…';
    });
  }
  };

  // ---- 確認ダイアログ ----
  document.addEventListener('submit', (e) => {
    const msg = e.target.dataset?.confirm;
    if (msg && !confirm(msg)) e.preventDefault();
  }, true);

  // ---- いいね・リポスト・ブックマーク・フォロー ----
  // 押した瞬間に見た目を切り替え (サーバーの返事を待たない)、裏で保存する。失敗したら元に戻す
  const setState = (kind, button, on, count) => {
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (kind === 'follow') {
      button.classList.toggle('secondary', on);
      const priv = !!button.dataset.private;
      button.textContent = on ? (priv ? 'リクエスト済み' : 'フォロー中') : (priv ? 'フォローをリクエスト' : 'フォロー');
    }
    const num = button.querySelector('.num');
    if (kind === 'repost') { // 表示する数 = リポスト + 引用
      const label = button.parentElement.querySelector('.lbl');
      if (label?.nextElementSibling) label.nextElementSibling.textContent = on ? '自分の再投稿を解除' : 'タイムラインに再投稿';
      if (label) label.textContent = skinText(on ? '並べるのを取り消す' : 'はにわを並べる');
      if (num && count !== undefined) { const n = count + (Number(button.dataset.quotes) || 0); num.textContent = n > 0 ? n : ''; }
      return;
    }
    if (num && count !== undefined) num.textContent = count > 0 ? count : '';
  };
  const pending = new WeakMap(); // ボタンごとの「最後に押した状態」

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    const kind = form.dataset?.toggle;
    if (!kind || e.defaultPrevented) return;
    e.preventDefault();
    // リポストは、ボタンの代わりに開いたメニューの親 (summary) に状態を出す
    const wrap = kind === 'repost' ? form.closest('details') : null;
    const button = wrap ? wrap.querySelector('summary') : form.querySelector('button');
    if (wrap) wrap.open = false;
    const wasOn = kind === 'follow' ? button.classList.contains('secondary') : button.classList.contains('on');
    const num = button.querySelector('.num');
    const oldCount = num ? Math.max(0, (Number(num.textContent) || 0) - (kind === 'repost' ? Number(button.dataset.quotes) || 0 : 0)) : undefined;
    const on = !wasOn;
    setState(kind, button, on, oldCount === undefined ? undefined : Math.max(0, oldCount + (on ? 1 : -1)));
    if (on && ['like','repost','bookmark'].includes(kind)) { button.classList.remove('pop'); void button.offsetWidth; button.classList.add('pop'); }

    const seq = (pending.get(button) || 0) + 1;
    pending.set(button, seq);
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        headers: { 'x-requested-with': 'fetch', 'content-type': 'application/x-www-form-urlencoded' },
        body: `on=${on ? 1 : 0}`,
      });
      if (!res.ok) {
        if (res.status === 403) { const j = await res.json().catch(() => null); if (j && j.error === 'blocked') alert('ブロックされています。'); }
        throw new Error(res.status);
      }
      forgetPages();
      const data = await res.json();
      if (pending.get(button) === seq) setState(kind, button, data.on, data.count); // 連打したときは最後の結果だけ反映
    } catch {
      if (pending.get(button) === seq) setState(kind, button, wasOn, oldCount);
    }
  });

  // いいねを長押し (パソコンは右クリック) すると、いいねした人の一覧を下から出す
  let likeHeld = false;
  const openLikers = async (postId, { title = skinText('いいねした人'), url = `/posts/${postId}/likes?sheet=1` } = {}) => {
    document.querySelector('.likers')?.remove();
    const el = document.createElement('div');
    el.className = 'likers';
    el.innerHTML = `<div class="likers-panel" role="dialog" aria-label="${title}"><div class="likers-head"><b>${title}</b><button type="button" class="likers-close" aria-label="閉じる">×</button></div><div class="likers-body"><p class="hint">読み込み中…</p></div></div>`;
    document.body.append(el);
    const close = () => el.remove();
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.likers-close') || e.target.closest('a')) close(); });
    try {
      const r = await fetch(url);
      el.querySelector('.likers-body').innerHTML = r.ok ? (await r.text()) : '<p class="hint">読み込めませんでした。</p>';
    } catch { el.querySelector('.likers-body').innerHTML = '<p class="hint">読み込めませんでした。</p>'; }
  };
  const likeId = (btn) => /\/posts\/(\d+)\/like/.exec(btn.closest('form')?.getAttribute('action') || '')?.[1];
  let holdTimer = null;
  let holdPoint = null;
  const cancelLikeHold = () => { clearTimeout(holdTimer); holdPoint = null; };
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest?.('.act-like'); if (!btn || e.button > 0) return;
    const id = likeId(btn); if (!id) return;
    cancelLikeHold();
    holdPoint = {x:e.clientX, y:e.clientY, id:e.pointerId};
    holdTimer = setTimeout(() => { likeHeld = true; navigator.vibrate?.(15); openLikers(id); }, 450);
  });
  // 投票の「○票」を長押し: 管理者だけ、だれが投票したか見られる
  let voteTimer = null; let voteHeld = false;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('[data-voters]'); if (!el || e.button > 0) return; clearTimeout(voteTimer);
    voteTimer = setTimeout(() => { voteHeld = true; navigator.vibrate?.(15); openLikers(el.dataset.voters, { title: '投票した人 (管理者だけ)', url: `/posts/${el.dataset.voters}/voters` }); }, 450);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'scroll']) document.addEventListener(ev, () => clearTimeout(voteTimer), true);
  document.addEventListener('contextmenu', (e) => { const el = e.target.closest?.('[data-voters]'); if (!el) return; e.preventDefault(); if (!voteHeld) openLikers(el.dataset.voters, { title: '投票した人 (管理者だけ)', url: `/posts/${el.dataset.voters}/voters` }); voteHeld = false; });
  // アイコンと数字の境目で pointerleave が起きても長押しは継続する。
  document.addEventListener('pointermove', e => {
    if (holdPoint && e.pointerId === holdPoint.id && Math.hypot(e.clientX-holdPoint.x,e.clientY-holdPoint.y) > 10) cancelLikeHold();
  }, {passive:true});
  for (const ev of ['pointerup', 'pointercancel', 'scroll']) document.addEventListener(ev, cancelLikeHold, true);
  window.addEventListener('blur', cancelLikeHold);
  document.addEventListener('contextmenu', (e) => { // 長押しのメニューや右クリックメニューを出さずに、一覧を開く
    const btn = e.target.closest?.('.act-like'); if (!btn) return;
    e.preventDefault(); const id = likeId(btn); if (id && !likeHeld) openLikers(id);
  });
  // ヘッダーの「戻る」: 前のページがこのサイトなら履歴を戻る (位置も戻る)。なければホームへ
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-back]'); if (!b) return;
    e.preventDefault();
    let same = false; try { same = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch { /* ignore */ }
    if (history.length > 1 && (same || history.state)) history.back(); else location.href = '/';
  });
  document.addEventListener('click', (e) => { // 長押しのあとの指を離したときの「押した」は、いいねにしない
    if (likeHeld && e.target.closest?.('.act-like')) { e.preventDefault(); e.stopPropagation(); }
    likeHeld = false;
  }, true);

  // iPhoneのSafariは、動画を全画面にして戻したあと、下の固定バーの位置がずれることがある。
  // 戻ったときに、ほんの少しスクロールして、位置を計算し直させる
  const nudge = () => { for (const ms of [50, 300, 900]) setTimeout(() => { window.scrollBy(0, 1); window.scrollBy(0, -1); window.dispatchEvent(new Event('resize')); }, ms); };
  document.addEventListener('webkitendfullscreen', nudge, true);
  document.addEventListener('fullscreenchange', nudge, true);
  document.addEventListener('webkitfullscreenchange', nudge, true);
  document.addEventListener('pause', (e) => { if (e.target instanceof HTMLVideoElement) nudge(); }, true);
  document.addEventListener('ended', (e) => { if (e.target instanceof HTMLVideoElement) nudge(); }, true);

  // 投稿カードのどこを押しても (リンク・ボタン以外)、投稿の詳細を開く
  document.addEventListener('click', (e) => {
    const card = e.target.closest?.('article.post[data-href]');
    if (!card || e.defaultPrevented) return;
    if (e.target.closest('a, button, summary, details, form, input, textarea, select, label, video, audio')) return;
    if (String(window.getSelection?.() || '')) return; // 文字を選んでいるときは開かない
    const a = document.createElement('a');
    a.href = card.dataset.href;
    a.click(); // 普通のリンクと同じ扱い (スムーズ移動に乗る)
  });

  // 投稿の画像: 全画面で開く。上に「戻る」と「…」、下に返信・並べる・いいね・ブックマーク・共有と返信欄 (Xの画像表示のような形)
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const openViewer = (a) => {
    const card = a.closest('article.post');
    const pid = card?.id?.replace(/^p/, '');
    const links = [...(a.closest('.media')?.querySelectorAll('a[data-zoom]') || [])];
    if (!pid || !links.length) return false;
    const q = (s) => card.querySelector(s);
    const icon = (s) => q(`${s} svg`)?.outerHTML || '';
    const num = (s) => q(`${s} .num`)?.textContent || '';
    const el = document.createElement('div');
    el.className = 'mv';
    el.innerHTML = `
      <div class="mv-top">
        <button type="button" class="mv-btn" data-mv="close" aria-label="戻る">${SVG('<path d="M19 12H5M12 5l-7 7 7 7"/>')}</button>
        <span class="mv-count"></span>
        <div class="mv-menu-wrap">
          <button type="button" class="mv-btn" data-mv="menu" aria-label="その他">${SVG('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>')}</button>
          <div class="mv-menu" hidden><button type="button" data-mv="save">写真に保存</button><a href="/posts/${pid}" data-mv="open">${skinText('はにわを開く')}</a></div>
        </div>
      </div>
      <div class="mv-track">${links.map((l) => `<div class="mv-slide"><img src="${l.href}" alt=""></div>`).join('')}</div>
      <div class="mv-bottom">
        <div class="mv-actions">
          <a class="mv-pill" href="/compose?reply=${pid}" data-mv="reply">${icon('.act-reply')}<span>${num('.act-reply')}</span></a>
          <button type="button" class="mv-pill repost" data-mv="repost">${icon('.act-repost')}<span>${num('.act-repost')}</span></button>
          <button type="button" class="mv-pill like" data-mv="like">${icon('.act-like')}<span>${num('.act-like')}</span></button>
          <button type="button" class="mv-pill bookmark" data-mv="bookmark">${icon('.act-bookmark')}</button>
          <button type="button" class="mv-pill" data-mv="share" aria-label="共有">${SVG('<path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>')}</button>
        </div>
        <a class="mv-reply" href="/compose?reply=${pid}" data-mv="reply">${skinText('返信をはにわる')}</a>
      </div>`;
    const track = el.querySelector('.mv-track');
    const count = el.querySelector('.mv-count');
    const cur = () => Math.max(0, Math.min(links.length - 1, Math.round(track.scrollLeft / (track.clientWidth || 1))));
    const showIndex = () => { const i = cur(); count.textContent = links.length > 1 ? `${i + 1} / ${links.length}` : ''; };
    // 保存用に、画像を先に読み込んでおく (共有シートは、押した直後でないと開けないため)
    const files = new Map();
    links.forEach((l, i) => fetch(l.href).then((r) => r.blob()).then((b) => files.set(i, new File([b], `kofun-${pid}-${i + 1}.${(b.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: b.type }))).catch(() => {}));
    const sync = () => { // 下のボタンの「押した状態」と数字を、元のカードに合わせる
      for (const [k, sel] of [['like', '.act-like'], ['bookmark', '.act-bookmark'], ['repost', '.act-repost']]) {
        const o = q(sel); const p = el.querySelector(`[data-mv=${k}]`);
        if (!o || !p) continue;
        p.classList.toggle('on', o.classList.contains('on'));
        const n = p.querySelector('span'); if (n) n.textContent = o.querySelector('.num')?.textContent || '';
      }
    };
    const close = () => { el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', async (ev) => {
      const t = ev.target.closest('[data-mv]');
      const menu = el.querySelector('.mv-menu');
      if (!t) { if (ev.target.closest('.mv-slide')) el.classList.toggle('mv-hide'); menu.hidden = true; return; } // 画像を押すと、上下の表示を出し入れする
      const k = t.dataset.mv;
      if (k === 'close') close();
      else if (k === 'menu') menu.hidden = !menu.hidden;
      else if (k === 'save') {
        menu.hidden = true;
        const file = files.get(cur());
        if (!file) { alert('画像を読み込み中です。少し待ってからもう一度押してください。'); return; }
        const note = (t) => { const n = document.createElement('div'); n.className = 'mv-toast'; n.textContent = t; el.append(n); setTimeout(() => n.remove(), 2200); };
        try {
          if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); note('保存しました'); } // iPhone: 共有シートの「画像を保存」で、写真に入る
          else { const u = URL.createObjectURL(file); const d = document.createElement('a'); d.href = u; d.download = file.name; document.body.append(d); d.click(); d.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); note('保存しました'); } // パソコン: ダウンロード
        } catch { /* 共有を取り消した */ }
      }
      else if (k === 'open' || k === 'reply') close(); // リンクは、そのまま移動する
      else if (k === 'like' || k === 'bookmark') { q(k === 'like' ? '.act-like' : '.act-bookmark')?.click(); for (const ms of [120, 500, 1200]) setTimeout(sync, ms); }
      else if (k === 'repost') { close(); q('.act-repost')?.click(); }
      else if (k === 'share') {
        const url = `${location.origin}/posts/${pid}`;
        try { if (navigator.share) await navigator.share({ url }); else { await navigator.clipboard.writeText(url); t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 1200); } } catch { /* 取り消し */ }
      }
    });
    track.addEventListener('scroll', showIndex, { passive: true });
    document.body.append(el);
    document.body.style.overflow = 'hidden';
    track.scrollLeft = links.indexOf(a) * track.clientWidth;
    showIndex(); sync();
    return true;
  };

  // アイコン・ヘッダー画像: 押すと拡大して表示する (どこかを押す / Esc で閉じる)
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-zoom]');
    if (!a) return;
    e.preventDefault(); e.stopPropagation();
    if (a.dataset.zoom === 'post' && a.closest('article.post') && openViewer(a)) return;
    const box = document.createElement('div');
    box.className = 'lightbox';
    const img = document.createElement('img');
    img.src = a.href; img.alt = '';
    if (a.dataset.zoom === 'round') img.className = 'round';
    // プロフィールのアイコン・ヘッダーは、飾りあり / なしを選んで見られる (前に選んだ方を覚えておく)
    const ring = a.matches('.avatar-zoom') ? a.querySelector('.av-deco') : null;
    const sky = !ring && a.closest('.banner') ? a.closest('.banner').querySelector(':scope > canvas.fx-canvas, :scope > .relic-sky') : null;
    let deco = null;
    if (ring) {
      deco = document.createElement('div');
      deco.className = 'lb-ring';
      const r = ring.cloneNode(true);
      r.querySelector('.av3d')?.remove();
      r.classList.remove('polished');
      const im = r.querySelector('img'); im.src = a.href; im.removeAttribute('loading');
      deco.append(r);
    } else if (sky) {
      deco = document.createElement('div');
      deco.className = 'banner lb-banner';
      const s = sky.cloneNode(true);
      s.querySelectorAll('canvas').forEach((c) => c.classList.remove('lit'));
      const im = document.createElement('img'); im.src = a.href; im.alt = '';
      im.onload = () => { if (im.naturalWidth) deco.style.aspectRatio = `${im.naturalWidth} / ${im.naturalHeight}`; };
      deco.append(s, im);
    }
    if (deco) {
      const KEY = 'kofun_zoom_deco';
      const bar = document.createElement('div');
      bar.className = 'lb-switch';
      bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '飾りの表示');
      bar.innerHTML = '<button type="button" data-v="1">飾りあり</button><button type="button" data-v="0">飾りなし</button>';
      const show = (on) => {
        box.classList.toggle('lb-deco', on);
        (on ? img : deco).remove();
        box.prepend(on ? deco : img);
        for (const b of bar.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', String((b.dataset.v === '1') === on));
        try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* 保存できない */ }
      };
      bar.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const b = ev.target.closest('button[data-v]');
        if (b) show(b.dataset.v === '1');
      });
      box.append(bar);
      let saved = null; try { saved = localStorage.getItem(KEY); } catch { /* 読めない */ }
      show(saved !== '0');
      deco.addEventListener('click', (ev) => ev.stopPropagation()); // 飾りを指でなぞって光を見るときは閉じない
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button'; closeBtn.className = 'lb-close'; closeBtn.textContent = '閉じる';
      bar.append(closeBtn);
      closeBtn.addEventListener('click', () => close());
    } else box.append(img);
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    box.addEventListener('click', close);
    document.body.appendChild(box);
  }, true);

  // 投票: 押した選択肢を送り、その場で結果の表示に入れ替える
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!form.matches?.('form[data-vote]')) return;
    e.preventDefault();
    const btn = e.submitter;
    const box = form.closest('.poll');
    if (!btn || box.classList.contains('busy')) return;
    box.classList.add('busy');
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        headers: { 'x-requested-with': 'fetch', 'content-type': 'application/x-www-form-urlencoded' },
        body: `option=${encodeURIComponent(btn.value)}`,
      });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      forgetPages();
      box.outerHTML = data.html;
    } catch { box.classList.remove('busy'); alert('投票できませんでした。もう一度お試しください'); }
  });

  // リポスト・引用メニュー: カードの枠で切れないよう、開いたときに画面上の位置へ固定する
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches?.('details.repost-wrap') || !d.open) return;
    for (const o of document.querySelectorAll('details.repost-wrap[open]')) if (o !== d) o.open = false;
    const pop = d.querySelector('.repost-pop');
    const r = d.querySelector('summary').getBoundingClientRect();
    const h = pop.offsetHeight;
    const below = window.innerHeight - r.bottom - 96 >= h; // 下のタブバーに隠れない余裕
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - h - 4)}px`;
  }, true);
  window.addEventListener('scroll', () => {
    for (const d of document.querySelectorAll('details.repost-wrap[open]')) d.open = false;
  }, { passive: true });

  // リポスト・引用メニュー: 外を押す / Esc で閉じる。ひとつだけ開く
  document.addEventListener('click', (e) => {
    for (const d of document.querySelectorAll('details.repost-wrap[open]')) if (!d.contains(e.target)) d.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') for (const d of document.querySelectorAll('details.repost-wrap[open]')) {
      d.open = false;
      d.querySelector('summary')?.focus({ preventScroll:true });
    }
  });

  // ---- アイコン変更 ----
  const initAvatarForm = () => {
  const headerForm = document.querySelector('[data-header-form]');
  if (headerForm) {
    const input = headerForm.querySelector('[data-header-input]');
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const dataUrl = await cropAvatar(file, { w: 300, h: 100, outW: 1200, outH: 400, title: 'ヘッダーの位置と大きさ', round: false });
      if (!dataUrl) return;
      headerForm.querySelector('[data-header-value]').value = dataUrl;
      headerForm.querySelector('[data-header-preview]').innerHTML = `<img src="${dataUrl}" alt="">`;
      headerForm.querySelector('[data-header-save]').hidden = false;
    });
  }
  const avatarForm = document.querySelector('[data-avatar-form]');
  if (avatarForm) {
    const input = avatarForm.querySelector('[data-avatar-input]');
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const dataUrl = await cropAvatar(file);
      if (!dataUrl) return;
      avatarForm.querySelector('[data-avatar-value]').value = dataUrl;
      avatarForm.querySelector('[data-avatar-preview]').innerHTML = `<img class="avatar big" src="${dataUrl}" alt="">`;
      avatarForm.querySelector('[data-avatar-save]').hidden = false;
    });
  }
  };

  // ---- その他 ----
  const initMisc = () => {
    for (const input of document.querySelectorAll('input.copy')) {
      input.addEventListener('click', async () => {
        input.select();
        try { await navigator.clipboard.writeText(input.value); input.title = 'コピーしました'; } catch { /* 選択だけ */ }
      });
    }
  };

  // メニュー: Esc で閉じる
  document.addEventListener('keydown', (e) => {
    const menu = document.querySelector('details.menu');
    if (e.key === 'Escape' && menu?.open) menu.open = false;
  });

  // ---- プッシュ通知 ----
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const swReady = pushSupported ? navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready) : null;

  const b64ToBytes = (b64) => {
    const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };
  const postJson = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const currentSub = async () => (swReady ? (await swReady).pushManager.getSubscription() : null);

  // 通知ページ: まだ設定していなければ案内を出す
  const initPush = () => {
  const hint = document.querySelector('[data-push-hint]');
  if (hint) {
    (async () => {
      if (pushSupported && Notification.permission === 'granted' && await currentSub()) return;
      if (!pushSupported && !isIOS) return;
      hint.hidden = false;
    })();
  }

  // 設定ページの「スマホに通知」
  const panel = document.querySelector('[data-push-panel]');
  if (panel) {
    const status = panel.querySelector('[data-push-status]');
    const onBtn = panel.querySelector('[data-push-on]');
    const offBtn = panel.querySelector('[data-push-off]');
    const testBtn = panel.querySelector('[data-push-test]');
    const iosHelp = document.querySelector('[data-push-ios]');

    const refresh = async () => {
      onBtn.hidden = offBtn.hidden = testBtn.hidden = true;
      if (isIOS && !standalone) {
        status.textContent = skinText('iPhone では、ホーム画面に追加した kofun アプリから設定できます。');
        iosHelp.hidden = false;
        return;
      }
      if (!pushSupported) {
        status.textContent = 'このブラウザはプッシュ通知に対応していません。';
        return;
      }
      if (Notification.permission === 'denied') {
        status.textContent = isIOS
          ? '通知がオフになっています。iPhone の「設定 → 通知 → kofun」で許可してください。'
          : '通知がブロックされています。ブラウザのアドレスバー横の鍵のマーク → 通知 を「許可」にしてください。';
        return;
      }
      const sub = await currentSub();
      if (sub && Notification.permission === 'granted') {
        await postJson('/push/subscribe', sub.toJSON()); // サーバー側の登録を最新にしておく
        status.textContent = 'この端末で通知を受け取る設定になっています。';
        offBtn.hidden = testBtn.hidden = false;
      } else {
        status.textContent = 'この端末ではまだ通知を受け取りません。';
        onBtn.hidden = false;
      }
    };

    onBtn.addEventListener('click', async () => {
      onBtn.disabled = true;
      try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') { await refresh(); return; }
        const { publicKey } = await (await fetch('/push/key')).json();
        const reg = await swReady;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
        const res = await postJson('/push/subscribe', sub.toJSON());
        if (!res.ok) throw new Error(res.status);
        await postJson('/push/test');
      } catch (e) {
        alert(`通知をオンにできませんでした (${e.message || e})`);
      } finally {
        onBtn.disabled = false;
        await refresh();
      }
    });

    offBtn.addEventListener('click', async () => {
      const sub = await currentSub();
      if (sub) {
        await postJson('/push/unsubscribe', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      await refresh();
    });

    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      await postJson('/push/test');
      testBtn.textContent = '送りました';
      setTimeout(() => { testBtn.disabled = false; testBtn.textContent = 'テスト通知を送る'; }, 3000);
    });

    refresh();
  }

  const chat = document.querySelector('[data-chat]');
  if (chat) chat.scrollTop = chat.scrollHeight;
  };

  // ---- なめらかなページ移動 ----
  // リンクを押したとき、ページ全体を読み込み直さず、中身だけ入れ替える (CSS・JS の読み込み直しや、画面の白いちらつきがなくなる)。
  // 指が触れた瞬間 (押し切る前) から先読みを始めるので、離したときにはほぼ届いている
  const NAV_OK = /^\/(?:$|compose$|posts\/\d+(?:\/(?:likes|reposts|quotes|quote))?$|u\/[^/]+(?:\/(?:following|followers))?$|notifications$|spaces$|spaces\/[^/]+$|messages(?:\/[^/]+)?$|search$|tags\/[^/]+$|members$|bookmarks$|settings$)/;
  const PREFETCH_TTL = 20_000;
  const pageCache = new Map(); // URL → { at, promise }
  const bar = document.createElement('div');
  bar.className = 'nav-progress';
  document.documentElement.appendChild(bar);
  let navSeq = 0;
  let barTimer = 0;

  const progress = (state) => {
    clearTimeout(barTimer);
    if (state === 'start') {
      bar.className = 'nav-progress';
      void bar.offsetWidth;
      bar.className = 'nav-progress run';
      document.documentElement.classList.add('navigating');
    } else {
      document.documentElement.classList.remove('navigating');
      bar.className = 'nav-progress done';
      barTimer = setTimeout(() => { bar.className = 'nav-progress'; }, 300);
    }
  };

  const fetchPage = (url) => {
    const hit = pageCache.get(url);
    if (hit && Date.now() - hit.at < PREFETCH_TTL) return hit.promise;
    const promise = fetch(url, { headers: { 'x-requested-with': 'pjax' }, credentials: 'same-origin' }).then(async (res) => {
      const type = res.headers.get('content-type') || '';
      if (res.status >= 500 || !type.includes('text/html')) throw new Error('not html');
      return { html: await res.text(), url: res.url };
    });
    pageCache.set(url, { at: Date.now(), promise });
    promise.catch(() => pageCache.delete(url));
    return promise;
  };

  // 入れ替えてよいページか (スクリプトが付くページや、CSS・JS が新しくなったときは、普通に読み込み直す)
  const swap = (html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc.body || !doc.querySelector('main')) return false;
    if (doc.body.querySelector('script')) return false;
    const css = (d) => d.querySelector('link[rel=stylesheet]')?.getAttribute('href');
    if (css(doc) !== css(document)) return false;
    document.title = doc.title;
    document.body.className = doc.body.className;
    document.body.innerHTML = doc.body.innerHTML;
    return true;
  };

  const settle = () => { initPage(); document.dispatchEvent(new Event('kofun:pagechange')); };

  const go = async (url, { push = true, scroll = 0 } = {}) => {
    const seq = ++navSeq;
    const startY = window.scrollY; // 入れ替える前の位置を覚えておく (戻ったときに使う)
    const target = new URL(url, location.href);
    progress('start');
    let page;
    try { page = await fetchPage(target.href); } catch { location.href = target.href; return; }
    if (seq !== navSeq) return; // もっと新しい移動が始まっていたら捨てる
    const finalUrl = new URL(page.url);
    const path = finalUrl.pathname;
    if (finalUrl.origin !== location.origin || (!NAV_OK.test(path) && path !== '/') || !swap(page.html)) { location.href = target.href; return; }
    if (push) {
      history.replaceState({ ...history.state, scroll: startY }, '');
      history.pushState({ scroll: 0 }, '', finalUrl.pathname + finalUrl.search + (target.hash || ''));
    }
    const hashEl = target.hash && document.getElementById(decodeURIComponent(target.hash.slice(1)));
    window.scrollTo(0, hashEl && target.hash !== '#compose' ? hashEl.getBoundingClientRect().top + window.scrollY : scroll);
    settle();
    progress('done');
  };

  const canNavigate = (a, e) => {
    if (document.querySelector("main.arena")) return false; // 対局の接続や描画をページと一緒に終了
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.dataset.noNav !== undefined) return false;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || !(NAV_OK.test(u.pathname) || u.pathname === '/')) return false;
    if (u.pathname === location.pathname && u.search === location.search && u.hash) return false; // 同じページ内の移動はブラウザに任せる
    return true;
  };

  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!canNavigate(a, e)) return;
    e.preventDefault();
    go(a.href);
  });

  // 先読み: 指が触れた / マウスが乗った時点で取りに行く
  const prefetch = (e) => {
    if (navigator.connection?.saveData) return;
    const a = e.target.closest?.('a[href]');
    if (!canNavigate(a, { button: 0 })) return;
    fetchPage(new URL(a.href, location.href).href).catch(() => {});
  };
  document.addEventListener('touchstart', prefetch, { passive: true });
  let hoverTimer = 0;
  document.addEventListener('mouseover', (e) => { clearTimeout(hoverTimer); hoverTimer = setTimeout(() => prefetch(e), 60); });

  // 戻る・進む: 前に見たときの位置に戻す
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', (e) => {
    if (document.querySelector('main.arena')) return;
    if (document.querySelector('.control-center')?.dataset.path === location.pathname && openPanel()) return;
    go(location.href, { push: false, scroll: e.state?.scroll || 0 });
  });
  window.addEventListener('pagehide', () => history.replaceState({ ...history.state, scroll: window.scrollY }, ''));
  window.addEventListener('load', () => { if (history.state?.scroll) window.scrollTo(0, history.state.scroll); });

  // データを書き換えたら、先読みした分は古くなるので捨てる
  const forgetPages = () => pageCache.clear();
  document.addEventListener('submit', forgetPages, true);

  // iPhone は、ページが開いたあとのプログラムからの focus ではキーボードを出さない。
  // そこで「＋」を押した瞬間 (ユーザーの操作の中) に見えない入力欄へ focus してキーボードを出し、
  // 投稿画面が開いたら本当の入力欄へ focus を移す。入力欄はページの入れ替えで消えないよう body の外に置く
  document.addEventListener('click', (e) => {
    if (!e.target.closest?.('a.fab, a.act-reply')) return;
    document.querySelector('[data-kbtrick]')?.remove();
    const t = document.createElement('textarea'); // 本物の入力欄と同じ textarea・同じ言語にして、キーボードの種類を揃える
    t.setAttribute('lang', 'ja');
    t.setAttribute('data-kbtrick', '');
    t.setAttribute('aria-hidden', 'true');
    t.tabIndex = -1;
    t.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px';
    document.documentElement.appendChild(t);
    t.focus({ preventScroll: true });
    setTimeout(() => t.remove(), 4000); // 開けなかったときの後始末
  }, true);

  // 投稿画面では、キーボードを閉じさせない。ボタンやすき間を押しても入力欄から focus が外れないようにする
  // (入力欄・選択欄そのものは普通に押せる)。キャンセルで画面ごと閉じるとき、キーボードも一緒に閉じる
  document.addEventListener('mousedown', (e) => {
    if (!document.querySelector('[data-compose-screen]')) return;
    if (!e.target.closest?.('.compose-screen, .crop-back')) return;
    if (e.target.closest('input, textarea, select')) return;
    e.preventDefault();
  });
  // iPhone のキーボード上の「✓」で閉じられてしまったときは、画面のどこかを押せばすぐ開き直す
  // (focus はユーザーの操作の中でないとキーボードが出ないので、click で行う)
  document.addEventListener('click', (e) => {
    const screen = e.target.closest?.('[data-compose-screen]');
    if (!screen || e.target.closest('input, textarea, select, button, a, label')) return;
    screen.querySelector('textarea')?.focus();
  });
  document.addEventListener('focusout', () => {
    // 何にも focus がなくなったら (例: 画像選択のあと) 入力欄へ戻す。ただし別の入力欄・ダイアログに移るときは何もしない
    setTimeout(() => {
      const ta = document.querySelector('[data-compose-screen] textarea');
      if (ta && (!document.activeElement || document.activeElement === document.body) && !document.querySelector('.crop-back')) ta.focus();
    }, 50);
  });

  // キーボードが出ている間は、下のバーと＋ボタンをかくす (iPhone で画面の真ん中に浮くのを防ぐ)
  (() => {
    const root = document.documentElement; const vv = window.visualViewport;
    const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && !/^(checkbox|radio|button|submit|range|file)$/.test(document.activeElement.type || '');
    const sync = () => root.classList.toggle('kb-open', (vv && window.innerHeight - vv.height > 120) || typing());
    document.addEventListener('focusin', sync); document.addEventListener('focusout', () => setTimeout(sync, 80));
    vv?.addEventListener('resize', sync); vv?.addEventListener('scroll', sync);
  })();

  // 設定・管理画面で「保存」などを押したあと、先頭へ飛ばさず、押したときの位置に戻す。結果のメッセージは画面の上に浮かせて出す
  document.addEventListener('submit', (e) => {
    const a = e.target.getAttribute?.('action') || '';
    if (!/^\/(settings|admin)(\/|$)/.test(a)) return;
    try {
      sessionStorage.setItem('kofun_scroll', JSON.stringify({
        path: location.pathname + location.search, y: window.scrollY, t: Date.now(),
        panel: e.target.closest('.pref')?.id,
      }));
    } catch { /* 保存できなくても送信は続ける */ }
  }, true);
  // 設定・管理の検索は端末内だけで行う。通報本文や招待コードは検索対象にしない。
  const initCenter = () => {
    const root = document.querySelector('.control-center');
    if (!root) return;
    const normalize = s => s.normalize('NFKC').toLowerCase().trim();
    const filter = root.querySelector('.pref-find input');
    filter.parentElement.hidden = false;
    const groups = [...root.querySelectorAll('.pref-group')];
    const apply = () => {
      const q = normalize(filter.value);
      for (const group of groups) {
        const rows = [...group.querySelectorAll('.pref, .pref-link')];
        for (const row of rows) {
          const title = row.querySelector('summary') || row;
          row.hidden = !normalize([group.firstElementChild.textContent, title.textContent, row.id, row.id === 'like-word' ? 'いいね 古墳' : '',
            ...Array.from(row.querySelectorAll('legend'), x => x.textContent)].join(' ')).includes(q);
        }
        group.hidden = rows.every(row => row.hidden);
      }
      root.querySelector('[data-no-pref]').hidden = groups.some(group => !group.hidden);
    };
    filter.addEventListener('input', apply);
    const member = root.querySelector('[data-member-filter]');
    if (member) {
      member.hidden = false;
      const rows = [...root.querySelectorAll('#members tbody tr')];
      member.addEventListener('input', () => {
        const q = normalize(member.value);
        for (const row of rows) {
          const user = row.cells[0];
          row.hidden = !normalize(user.querySelector('a').textContent + ' ' + user.querySelector('.handle').textContent).includes(q);
        }
        root.querySelector('[data-no-member]').hidden = rows.some(row => !row.hidden);
      });
    }
    root.dataset.path = location.pathname;
    openPanel();
  };
  function openPanel() {
    const target = document.getElementById(location.hash.slice(1));
    if (!target?.matches('.pref')) return false;
    target.open = true;
    target.scrollIntoView({ block: 'start' });
    return true;
  }
  const restoreScroll = () => {
    let s; try { s = JSON.parse(sessionStorage.getItem('kofun_scroll') || 'null'); } catch { s = null; }
    if (!s) return; sessionStorage.removeItem('kofun_scroll');
    if (Date.now() - s.t > 30000 || s.path !== location.pathname + location.search) return;
    const f = document.querySelector('.flash'); if (f) { f.classList.add('flash-float'); setTimeout(() => f.classList.add('gone'), 3500); } // 先に流れから外してから位置を戻す
    const panel = s.panel && document.getElementById(s.panel);
    if (panel?.matches('.pref')) {
      panel.open = true;
      panel.scrollIntoView({ block: 'start' });
    } else window.scrollTo(0, s.y);
  };
  const initPage = () => { initComposers(); initCenter(); restoreScroll(); initAvatarForm(); initMisc(); initPush(); const ta = document.querySelector('textarea[autofocus]');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); document.querySelector('[data-kbtrick]')?.remove(); } };
  initPage();

  // 共有ボタン: 端末の共有シートを開く。使えない環境(パソコンなど)では、リンクをコピーする
  document.addEventListener('click', async (e) => {
    const b = e.target.closest?.('[data-share]');
    if (!b) return;
    e.preventDefault();
    b.closest('details')?.removeAttribute('open'); // 開いていたメニューを閉じる
    const url = location.origin + b.dataset.share;
    try {
      if (navigator.share) { await navigator.share({ url }); return; }
      await navigator.clipboard.writeText(url);
      const n = document.createElement('div'); n.className = 'toast'; n.textContent = 'リンクをコピーしました';
      document.body.append(n); setTimeout(() => n.remove(), 2000);
    } catch { /* 共有を取り消した */ }
  });

  // 戻るボタンで、ログアウト・アカウント削除の前の画面が残って出たときは、ログイン画面に移す
  addEventListener('pageshow', (e) => {
    const nav = performance.getEntriesByType?.('navigation')?.[0];
    if (!e.persisted && nav?.type !== 'back_forward') return;
    if (!document.querySelector('.tabbar')) return; // ログイン前の画面
    fetch('/session-check', { cache: 'no-store', credentials: 'same-origin' }).then((r) => { if (r.status === 401) location.replace('/login'); }).catch(() => {});
  });
})();

// 隠し要素: ロゴを10回つづけてタップすると、ロゴがくるりと回って Helsinki スキンに変わる (もう一度やると元に戻る)
(() => {
  let taps = 0; let last = 0; let busy = false;
  const HEL = '<svg class="logo-mark" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 3.2c-2 0-3.3 1.5-3.3 3.3v1.3h6.6V6.5c0-1.8-1.3-3.3-3.3-3.3zM11.4 1.4h1.2V3h-1.2zM4.6 8.6a1.4 1.4 0 0 1 2.8 0v.6H4.6zM16.6 8.6a1.4 1.4 0 0 1 2.8 0v.6h-2.8zM3.4 10h17.2v1H3.4zM4.6 11.6h14.8V19H4.6zM2.6 19.6h18.8v1.6H2.6z"/></svg>Helsinki';
  document.addEventListener('click', async (e) => {
    const logo = e.target.closest('.logo'); if (!logo) return;
    const now = Date.now(); taps = now - last < 900 ? taps + 1 : 1; last = now;
    if (taps > 1 || location.pathname === '/') e.preventDefault(); // 2回目からは移動しない (最初の1回だけ「ホーム」へ)
    if (taps < 10 || busy) return;
    taps = 0; busy = true;
    const lock = document.createElement('div'); lock.className = 'skin-lock'; document.body.append(lock); // 回っている間は何も押せない
    const j = await fetch('/settings/helsinki/unlock', { method: 'POST', credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
    if (!j || !j.ok) { busy = false; lock.remove(); return; }
    const root = document.documentElement; const toHel = j.skin === 'helsinki';
    const cur = () => document.querySelector('.logo') || logo; // ページが差し替わっていても、いまのロゴを使う
    root.classList.add('skin-fade'); cur().classList.add('spin');
    setTimeout(() => { // 半分回ったところで、ロゴと色を入れ替える
      if (toHel) { root.dataset.skin = 'helsinki'; cur().innerHTML = HEL; } else { delete root.dataset.skin; cur().textContent = 'kofun'; }
    }, 380);
    setTimeout(() => location.reload(), 1300); // 文言も入れ替わった画面にする
  });
})();

// 起動画面は、終わったら取り除く (CSSだけでも見えなくなる)
{
  const sp = document.getElementById('splash');
  if (sp) {
    const remove = () => sp.remove();
    if (getComputedStyle(sp).display === 'none') remove();
    else {
      sp.addEventListener('animationend', (event) => {
        if (event.target === sp) remove();
      });
      setTimeout(remove, 1600);
    }
  }
}


// 発掘の「次まであと◯時間」を毎分更新する
(() => {
  const tick = () => document.querySelectorAll('[data-countdown]').forEach((el) => {
    const end = Number(el.dataset.end || 0) || (el.dataset.end = String(Date.now() + Number(el.dataset.countdown)), Number(el.dataset.end));
    const m = Math.max(0, Math.ceil((end - Date.now()) / 60000)); el.textContent = `あと ${Math.floor(m / 60)}時間${m % 60}分`;
  });
  tick(); setInterval(tick, 30000);
})();

// 着せ替えの状態は保存フォームのラジオボタンだけに持たせる。
(() => {
  function preview(form) {
    const chosen = [...form.querySelectorAll('input:checked')];
    const parts = Object.fromEntries(chosen.map(input => [input.name, input.value]));
    const card = form.querySelector('.fitting');
    card.querySelector('.inspect-jewel').hidden = !parts.deco;
    card.className = 'fitting' + (parts.frame ? ' frame-' + parts.frame : '');
    card.querySelector('b').className = parts.plate ? 'plate plate-' + parts.plate : '';
    for (const [kind, target] of [['deco','avatar'], ['fx','fx']]) {
      const slot = card.querySelector('[data-preview-' + target + ']');
      if (slot.dataset.current === parts[kind]) continue;
      slot.dataset.current = parts[kind];
      const sample = chosen.find(input => input.name === kind).nextElementSibling.firstElementChild;
      const copy = sample?.cloneNode(true);
      copy?.querySelector('.av3d')?.remove();
      copy?.querySelector('canvas[data-sky]')?.classList.remove('lit');
      slot.replaceChildren(...(copy ? [copy] : []));
    }
    for (const button of form.querySelectorAll('[data-outfit]')) {
      button.setAttribute('aria-pressed', chosen.every(input => input.value === button.dataset.outfit));
    }
  }
  function selectPart(form, index) {
    form.querySelectorAll('fieldset').forEach((panel,i) => { panel.hidden = i !== index; });
    form.querySelectorAll('[data-part]').forEach((btn,i) => btn.setAttribute('aria-pressed', i === index));
  }
  function setup() {
    const form = document.querySelector('#decor .decor-form');
    if (!form || form.dataset.ready) return;
    selectPart(form, 0);
    preview(form);
    form.dataset.ready = '1';
    form.addEventListener('change', () => preview(form));
    form.addEventListener('reset', () => requestAnimationFrame(() => preview(form)));
    form.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.matches('.inspect-jewel')) {
        const dialog = document.createElement('dialog');
        dialog.className = 'jewel-view';
        dialog.setAttribute('aria-label', '飾りの拡大表示');
        dialog.innerHTML = '<h2></h2><div class="jewel-stage"></div><p>指でなぞって光の反射を確認</p><button type="button">閉じる</button>';
        const name = form.querySelector('input[name=deco]:checked').closest('label').querySelector('.decor-name');
        dialog.querySelector('h2').textContent = name.firstChild.textContent;
        const jewel = form.querySelector('[data-preview-avatar] .av-deco').cloneNode(true);
        jewel.querySelector('.av3d')?.remove();
        dialog.querySelector('.jewel-stage').append(jewel);
        dialog.querySelector('button').onclick = () => dialog.close();
        dialog.onclose = () => dialog.remove();
        document.body.append(dialog);
        dialog.showModal();
      }
      if (button.dataset.part) selectPart(form, Number(button.dataset.part));
      if (button.dataset.outfit) {
        for (const input of form.querySelectorAll('input:not(:disabled)')) {
          if (input.value === button.dataset.outfit) input.checked = true;
        }
        preview(form);
      }
    });
  }
  document.addEventListener('toggle', e => { if (e.target.id === 'decor' && e.target.open) setup(); }, true);
  setup();
})();

// 翻訳: 読む人と違う言語の投稿に「翻訳する」を出す。押すとサーバー経由で訳して、本文の下に出す
(() => {
  const base = (navigator.language || 'ja').split('-')[0].toLowerCase();
  const reader = base === 'zh' ? 'zh-CN' : base;
  const guess = (t) => {
    const s = t.replace(/https?:\/\/\S+|[@#][\p{L}\p{N}_]+/gu, '');
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)) return 'ja';
    if (/\p{Script=Hangul}/u.test(s)) return 'ko';
    if (/\p{Script=Han}/u.test(s)) return 'zh-CN';
    if (/\p{Script=Cyrillic}/u.test(s)) return 'ru';
    if (/\p{Script=Thai}/u.test(s)) return 'th';
    if (/\p{Script=Arabic}/u.test(s)) return 'ar';
    if (/\p{Script=Latin}{3,}/u.test(s)) return 'auto'; // 英語などは、短い単語だけなら出さない
    return null;
  };
  const scan = () => {
    for (const body of document.querySelectorAll('article.post > .body, article.post .post-main > .body')) {
      if (body.dataset.tr) continue;
      body.dataset.tr = '1';
      const g = guess(body.textContent || '');
      if (!g || g === reader || (g === 'auto' && reader === 'en')) continue;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'tr-btn'; btn.textContent = '翻訳する';
      body.after(btn);
    }
  };
  // サーバーで訳せないときは、この端末から直接訳す (端末ごとに無料の回数がある)。MyMemory → だめなら Google 翻訳
  const enc = new TextEncoder();
  const pieces = (text) => {
    const out = []; let cur = '';
    for (const ch of text) { if (enc.encode(cur + ch).length > 450) { const cut = Math.max(cur.lastIndexOf('\n'), cur.lastIndexOf('。'), cur.lastIndexOf('. ')); if (cut > 100) { out.push(cur.slice(0, cut + 1)); cur = cur.slice(cut + 1); } else { out.push(cur); cur = ''; } } cur += ch; }
    if (cur) out.push(cur);
    return out;
  };
  const viaMyMemory = async (q, src, to) => {
    const u = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${src === 'auto' ? 'autodetect' : src}|${to}`;
    const d = await (await fetch(u)).json();
    const t = d?.responseData?.translatedText || '';
    if (Number(d?.responseStatus) !== 200 || d.quotaFinished || /MYMEMORY WARNING/i.test(t)) throw new Error('mymemory');
    const x = document.createElement('textarea'); x.innerHTML = t; // &#39; などを元の文字に戻す
    return { text: x.value, from: d.responseData.detectedLanguage || src };
  };
  const viaGoogle = async (q, src, to) => {
    const d = await (await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${src === 'auto' ? 'auto' : src}&tl=${to}&dt=t&q=${encodeURIComponent(q)}`)).json();
    return { text: (d?.[0] || []).map((r) => r?.[0] || '').join(''), from: d?.[2] || src };
  };
  const inBrowser = async (data) => {
    let from = data.src; let via = 'MyMemory'; const parts = [];
    for (const q of pieces(data.text)) {
      let r;
      if (via === 'MyMemory') { try { r = await viaMyMemory(q, data.src, data.to); } catch { via = 'Google 翻訳'; } }
      if (!r) r = await viaGoogle(q, data.src, data.to);
      if (from === 'auto' && r.from) from = String(r.from).split('-')[0];
      parts.push(r.text);
    }
    if (from === data.to) throw new Error(`この投稿は、もう${data.toName}です。`);
    return { text: parts.join(''), from: data.names?.[from] || '', to: data.toName, via };
  };

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest?.('.tr-btn');
    if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    const box = btn.nextElementSibling?.classList.contains('tr-out') ? btn.nextElementSibling : null;
    if (box) { box.hidden = !box.hidden; btn.textContent = box.hidden ? '翻訳する' : '原文だけにする'; return; }
    const id = btn.closest('article.post')?.id?.replace(/^p/, '');
    if (!id || btn.disabled) return;
    btn.disabled = true; btn.textContent = '翻訳中…';
    try {
      const res = await fetch(`/posts/${id}/translate`, { method: 'POST', headers: { 'x-requested-with': 'fetch' } });
      let data = await res.json().catch(() => ({}));
      if (res.status === 400 && /もう/.test(data.error || '')) throw new Error(data.error);
      if (!res.ok || !(data.html || data.fallback)) { // サーバーで訳せないときも、画面に出ている文章をこの端末で訳す
        const shown = btn.previousElementSibling?.classList.contains('body') ? btn.previousElementSibling.innerText : '';
        if (!shown.trim()) throw new Error(data.error || '翻訳できませんでした。');
        const lang = (navigator.language || 'ja').split('-')[0].toLowerCase();
        const to = lang === 'zh' ? 'zh-CN' : lang;
        const names = { ja: '日本語', en: '英語', ko: '韓国語', 'zh-CN': '中国語', zh: '中国語', ru: 'ロシア語', th: 'タイ語', ar: 'アラビア語', fr: 'フランス語', de: 'ドイツ語', es: 'スペイン語', it: 'イタリア語', pt: 'ポルトガル語', vi: 'ベトナム語', id: 'インドネシア語' };
        const g = guess(shown);
        data = { fallback: true, text: shown, src: g && g !== to ? g : 'auto', to, toName: names[to] || to, names };
      }
      if (data.fallback) {
        try { data = await inBrowser(data); } catch (err) { throw new Error(/もう/.test(err.message) ? err.message : '翻訳できませんでした。少したってからお試しください。'); }
      }
      const out = document.createElement('div');
      out.className = 'tr-out';
      const note = document.createElement('p');
      note.className = 'tr-note';
      note.textContent = `${data.from ? `${data.from}から` : ''}${data.to}に翻訳 (${data.via || 'MyMemory'})`;
      const text = document.createElement('div');
      text.className = 'body';
      if (data.html) text.innerHTML = data.html; // サーバーで安全に整形した本文
      else { text.textContent = data.text; text.style.whiteSpace = 'pre-wrap'; } // 端末で訳した文は、そのまま文字として出す
      out.append(note, text);
      btn.after(out);
      btn.textContent = '原文だけにする';
    } catch (err) {
      btn.textContent = '翻訳する';
      alert(err.message);
    } finally { btn.disabled = false; }
  }, true);
  let t = 0;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 80); }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
