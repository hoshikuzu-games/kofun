// ログイン・ログアウト・招待コードでの登録
module.exports = (app, { db, v, auth, USERNAME_RE, normalizeUsername, COOKIE, flash, render, setSessionCookie, tooMany, recordFailure, clearFailures }) => {
  app.get('/login', (req, res) => {
    if (req.me) return res.redirect('/');
    render(req, res, 'ログイン', `
      <section class="card narrow">
        <h1>ログイン</h1>
        <p class="hint">このSNSは招待制です。招待コードを受け取った方は <a href="/register">登録</a> へ。</p>
        <form method="post" action="/login" class="stack">
          <label>ユーザー名<input name="username" autocomplete="username" required></label>
          <label>パスワード<input name="password" type="password" autocomplete="current-password" required></label>
          <button>ログイン</button>
        </form>
      </section>`);
  });

  app.post('/login', async (req, res) => {
    const { username = '', password = '' } = req.body;
    const key = String(username).toLowerCase();
    if (tooMany(key)) {
      flash(res, 'error', 'このアカウントはパスワードを続けて間違えたため、15分ほどログインできません。');
      return res.redirect('/login');
    }
    const user = await db.get('SELECT * FROM users WHERE username = ?', [normalizeUsername(username)]);
    const ok = auth.verifyPassword(String(password), user ? user.password_hash : auth.DUMMY_HASH);
    if (!user || !ok || !user.is_active) {
      if (user) recordFailure(key);
      flash(res, 'error', 'ユーザー名またはパスワードが違います。');
      return res.redirect('/login');
    }
    clearFailures(key);
    await setSessionCookie(res, user.id);
    res.redirect('/');
  });

  app.post('/logout', async (req, res) => {
    if (req.cookies[COOKIE]) await db.run('DELETE FROM sessions WHERE token = ?', [req.cookies[COOKIE]]);
    res.clearCookie(COOKIE);
    res.redirect('/login');
  });

  app.get('/register', (req, res) => {
    if (req.me) return res.redirect('/');
    render(req, res, '登録', `
      <section class="card narrow">
        <h1>招待コードで登録</h1>
        <form method="post" action="/register" class="stack">
          <label>招待コード<input name="code" value="${v.esc(req.query.code || '')}" required autocomplete="off" placeholder="XXXX-XXXX-XXXX"></label>
          <label>ユーザー名 <span class="hint">(どの言語の文字・数字・_ が使えます。2〜20文字)</span><input name="username" pattern="[\p{L}\p{M}\p{N}_]{2,20}" minlength="2" maxlength="20" required autocomplete="username"></label>
          <label>表示名<input name="display_name" maxlength="40" required></label>
          <label>パスワード <span class="hint">(8文字以上)</span><input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
          <button>登録する</button>
        </form>
      </section>`);
  });

  app.post('/register', async (req, res) => {
    const code = String(req.body.code || '').trim().toUpperCase();
    const username = normalizeUsername(req.body.username);
    const displayName = String(req.body.display_name || '').trim().slice(0, 40);
    const password = String(req.body.password || '');
    const back = (msg) => { flash(res, 'error', msg); res.redirect(`/register?code=${encodeURIComponent(code)}`); };

    if (!USERNAME_RE.test(username)) return back('ユーザー名は、文字・数字・_ で 2〜20 文字にしてください。');
    if (!displayName) return back('表示名を入力してください。');
    if (password.length < 8) return back('パスワードは 8 文字以上にしてください。');

    const passwordHash = auth.hashPassword(password);
    const result = await db.transaction(async (tx) => {
      const invite = await tx.get(`SELECT created_by FROM invites WHERE code = ? AND expires_at > unixepoch()
        AND (max_uses IS NULL OR use_count < max_uses)`, [code]);
      if (!invite) return { error: 'invite' };
      // 英語以外の大文字小文字も区別せず、同じ名前は使えない
      const lower = username.toLowerCase();
      if ((await tx.all('SELECT username FROM users')).some((u) => u.username.toLowerCase() === lower)) return { error: 'taken' };
      const { lastInsertRowid: userId } = await tx.run('INSERT INTO users (username, display_name, password_hash, invite_code) VALUES (?, ?, ?, ?)', [username, displayName, passwordHash, code]);
      await tx.run('UPDATE invites SET used_by = ?, use_count = use_count + 1 WHERE code = ?', [userId, code]);
      return { userId };
    });
    if (result.error === 'invite') {
      return back('招待コードが無効か、期限切れか、人数の上限に達しています。');
    }
    if (result.error === 'taken') return back('そのユーザー名はすでに使われています。');
    await setSessionCookie(res, result.userId);
    flash(res, 'ok', `ようこそ、${displayName} さん！`);
    res.redirect('/');
  });
};
