// 1人で複数のアカウント (最大5つ) を持って、パスワードなしで切り替える
const MAX_ACCOUNTS = 5;

module.exports = (app, { db, v, auth, flash, render, USERNAME_RE, normalizeUsername, setSessionCookie }) => {
  const groupOf = (u) => u.group_id ?? u.id;

  app.get('/accounts/new', (req, res) => {
    const total = req.me.accounts_total;
    render(req, res, 'アカウントを追加', `<p><a href="/settings">← 設定</a></p>
      <section class="card narrow"><h1>アカウントを追加</h1>
        <p class="hint">同じ人が、用途ごとにアカウントを分けられます (最大 ${MAX_ACCOUNTS} つ。いま ${total} つ)。追加したアカウントは、メニューからパスワードなしで切り替えられます。</p>
        ${total >= MAX_ACCOUNTS ? '<p class="empty">これ以上は追加できません。</p>' : `
        <form method="post" action="/accounts" class="stack">
          <label>ユーザー名 <span class="hint">(どの言語の文字・数字・_ が使えます。1〜20文字)</span>
            <input name="username" pattern="[\\p{L}\\p{M}\\p{N}_]{1,20}" minlength="1" maxlength="20" required autocomplete="off"></label>
          <label>表示名<input name="display_name" maxlength="40" required></label>
          <label>パスワード <span class="hint">(8文字以上。このアカウントに直接ログインするときに使います)</span>
            <input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
          <button>作成して切り替える</button>
        </form>`}
      </section>`);
  });

  app.post('/accounts', async (req, res) => {
    const username = normalizeUsername(req.body.username);
    const displayName = String(req.body.display_name || '').trim().slice(0, 40);
    const password = String(req.body.password || '');
    const back = (msg) => { flash(res, 'error', msg); res.redirect('/accounts/new'); };
    if (!USERNAME_RE.test(username)) return back('ユーザー名は、文字・数字・_ で 1〜20 文字にしてください。');
    if (!displayName) return back('表示名を入力してください。');
    if (password.length < 8) return back('パスワードは 8 文字以上にしてください。');

    const group = groupOf(req.me);
    const passwordHash = auth.hashPassword(password);
    const result = await db.transaction(async (tx) => {
      const { n } = await tx.get('SELECT COUNT(*) AS n FROM users WHERE COALESCE(group_id, id) = ?', [group]);
      if (n >= MAX_ACCOUNTS) return { error: 'limit' };
      const lower = username.toLowerCase();
      if ((await tx.all('SELECT username FROM users')).some((u) => u.username.toLowerCase() === lower)) return { error: 'taken' };
      const { lastInsertRowid: userId } = await tx.run(
        'INSERT INTO users (username, display_name, password_hash, invite_code, group_id) VALUES (?, ?, ?, ?, ?)',
        [username, displayName, passwordHash, req.me.invite_code, group]);
      return { userId };
    });
    if (result.error === 'limit') return back(`アカウントは ${MAX_ACCOUNTS} つまでです。`);
    if (result.error === 'taken') return back('そのユーザー名はすでに使われています。');
    await setSessionCookie(res, result.userId);
    flash(res, 'ok', `@${username} を作成して、切り替えました。`);
    res.redirect(`/u/${encodeURIComponent(username)}`);
  });

  // 同じ人のアカウントへ切り替える
  app.post('/accounts/switch/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10) || 0;
    const target = await db.get('SELECT id, username FROM users WHERE id = ? AND is_active = 1 AND COALESCE(group_id, id) = ?', [id, groupOf(req.me)]);
    if (!target || target.id === req.me.id) return res.redirect('/');
    await setSessionCookie(res, target.id);
    flash(res, 'ok', `@${target.username} に切り替えました。`);
    res.redirect('/');
  });
};
