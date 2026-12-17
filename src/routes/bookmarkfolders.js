// ブックマークのフォルダ: 作る・名前を変える・消す・はにわを入れる
const MAX_FOLDERS = 20;

module.exports = (app, { db, v, flash, render, notFound }) => {
  const name = (x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  const mine = (id, me) => db.get('SELECT * FROM bookmark_folders WHERE id = ? AND user_id = ?', [id, me]);
  const dup = async (me, n, exceptId = 0) => (await db.all('SELECT id, name FROM bookmark_folders WHERE user_id = ?', [me]))
    .some((f) => f.id !== exceptId && f.name.toLowerCase() === n.toLowerCase());

  app.get('/bookmarks/folders', async (req, res) => {
    const folders = await db.all(`SELECT f.id, f.name, (SELECT COUNT(*) FROM bookmarks b WHERE b.folder_id = f.id AND b.user_id = f.user_id) AS n
      FROM bookmark_folders f WHERE f.user_id = ? ORDER BY f.id`, [req.me.id]);
    render(req, res, 'ブックマークのフォルダ', `
      <section class="card narrow">
        <p><a href="/bookmarks">← ブックマーク</a></p>
        <h1>フォルダ</h1>
        <form method="post" action="/bookmarks/folders" class="stack">
          <label>新しいフォルダ<input name="name" maxlength="20" required placeholder="例: あとで読む"></label>
          <button>つくる</button>
        </form>
        ${folders.map((f) => `<div class="folder-item">
          <form method="post" action="/bookmarks/folders/${f.id}/rename"><input name="name" maxlength="20" value="${v.esc(f.name)}" aria-label="フォルダ名"><button class="secondary">名前を変える</button></form>
          <span class="hint">${f.n}件</span>
          <form method="post" action="/bookmarks/folders/${f.id}/delete" data-confirm="フォルダ「${v.esc(f.name)}」を消しますか？ 中のはにわは、ブックマークのまま「未分類」に戻ります。"><button class="link danger">消す</button></form>
        </div>`).join('') || '<p class="empty">フォルダはまだありません。</p>'}
      </section>`);
  });

  app.post('/bookmarks/folders', async (req, res) => {
    const n = name(req.body.name);
    const back = String(req.body.back || '');
    const to = back.startsWith('/') && !back.startsWith('//') ? back : '/bookmarks/folders';
    if (!n) { flash(res, 'error', 'フォルダの名前を入れてください。'); return res.redirect(to); }
    if ((await db.get('SELECT COUNT(*) AS c FROM bookmark_folders WHERE user_id = ?', [req.me.id])).c >= MAX_FOLDERS) { flash(res, 'error', `フォルダは ${MAX_FOLDERS} 個までです。`); return res.redirect(to); }
    if (await dup(req.me.id, n)) { flash(res, 'error', 'その名前のフォルダはすでにあります。'); return res.redirect(to); }
    await db.run('INSERT INTO bookmark_folders (user_id, name) VALUES (?, ?)', [req.me.id, n]);
    flash(res, 'ok', `フォルダ「${n}」をつくりました。`);
    res.redirect(to);
  });

  app.post('/bookmarks/folders/:id/rename', async (req, res) => {
    const f = await mine(Number.parseInt(req.params.id, 10), req.me.id);
    if (!f) return notFound(req, res, 'フォルダ');
    const n = name(req.body.name);
    if (!n) flash(res, 'error', 'フォルダの名前を入れてください。');
    else if (await dup(req.me.id, n, f.id)) flash(res, 'error', 'その名前のフォルダはすでにあります。');
    else { await db.run('UPDATE bookmark_folders SET name = ? WHERE id = ?', [n, f.id]); flash(res, 'ok', '名前を変えました。'); }
    res.redirect('/bookmarks/folders');
  });

  app.post('/bookmarks/folders/:id/delete', async (req, res) => {
    const f = await mine(Number.parseInt(req.params.id, 10), req.me.id);
    if (!f) return notFound(req, res, 'フォルダ');
    await db.batch([
      ['UPDATE bookmarks SET folder_id = NULL WHERE folder_id = :id AND user_id = :me', { id: f.id, me: req.me.id }],
      ['DELETE FROM bookmark_folders WHERE id = :id', { id: f.id }],
    ]);
    flash(res, 'ok', 'フォルダを消しました。');
    res.redirect('/bookmarks/folders');
  });

  // はにわを入れるフォルダを選ぶ
  app.get('/posts/:id/folder', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const bm = await db.get('SELECT folder_id FROM bookmarks WHERE user_id = ? AND post_id = ?', [req.me.id, id]);
    if (!bm) return notFound(req, res, 'ブックマーク');
    const folders = await db.all('SELECT id, name FROM bookmark_folders WHERE user_id = ? ORDER BY id', [req.me.id]);
    const opt = (val, label, on) => `<button name="folder" value="${val}" class="${on ? '' : 'secondary'}">${v.esc(label)}${on ? ' (いまここ)' : ''}</button>`;
    render(req, res, 'ブックマークのフォルダ', `
      <section class="card narrow">
        <p><a href="/posts/${id}">← はにわに戻る</a></p>
        <h1>フォルダを選ぶ</h1>
        <form method="post" action="/posts/${id}/folder" class="folder-pick">
          ${opt('', '未分類', bm.folder_id == null)}${folders.map((f) => opt(f.id, f.name, bm.folder_id === f.id)).join('')}
        </form>
        <form method="post" action="/bookmarks/folders" class="stack">
          <input type="hidden" name="back" value="/posts/${id}/folder">
          <label>新しいフォルダをつくる<input name="name" maxlength="20" placeholder="フォルダの名前" required></label>
          <button class="secondary">つくる</button>
        </form>
      </section>`);
  });

  app.post('/posts/:id/folder', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const raw = String(req.body.folder || '');
    const folder = raw ? await mine(Number.parseInt(raw, 10), req.me.id) : null;
    if (raw && !folder) return notFound(req, res, 'フォルダ');
    const r = await db.run('UPDATE bookmarks SET folder_id = ? WHERE user_id = ? AND post_id = ?', [folder ? folder.id : null, req.me.id, id]);
    if (!r.changes) return notFound(req, res, 'ブックマーク');
    flash(res, 'ok', folder ? `「${folder.name}」に入れました。` : '未分類に戻しました。');
    res.redirect(folder ? `/bookmarks?folder=${folder.id}` : '/bookmarks?folder=none');
  });
};
