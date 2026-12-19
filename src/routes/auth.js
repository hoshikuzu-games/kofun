// ログイン・ログアウト・招待コードでの登録
const { clientIp } = require('../clientip');
const { frozenPage, issueToken } = require('./freeze');
const { RESTORE_SECONDS, restore } = (() => { const m = require('../accountdelete'); return { ...m, RESTORE_SECONDS: m.RESTORE_DAYS * 86400 }; })();

module.exports = (app, { db, v, auth, USERNAME_RE, normalizeUsername, COOKIE, flash, render, setSessionCookie, tooMany, recordFailure, clearFailures, logAccess }) => {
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
        <p class="hint"><a href="/restore">削除したアカウントを復活</a> (削除から30日以内)</p>
      </section>`);
  });

  app.get('/restore', (req, res) => {
    if (req.me) return res.redirect('/');
    render(req, res, 'アカウントを復活', `
      <section class="card narrow">
        <h1>アカウントを復活</h1>
        <p class="hint">自分で削除してから30日以内なら、投稿やフォローをそのままに戻せます。30日たつと完全に消えて、戻せません。</p>
        <form method="post" action="/restore" class="stack">
          <label>アカウントID (ユーザー名)<input name="username" autocomplete="username" required></label>
          <label>パスワード<input name="password" type="password" autocomplete="current-password" required></label>
          <button>復活する</button>
        </form>
      </section>`);
  });

  app.post('/restore', async (req, res) => {
    const { username = '', password = '' } = req.body;
    const key = String(username).toLowerCase();
    if (tooMany(key)) {
      flash(res, 'error', 'パスワードを続けて間違えたため、15分ほど試せません。');
      return res.redirect('/restore');
    }
    const user = await db.get('SELECT * FROM users WHERE username = ?', [normalizeUsername(username)]);
    // 管理者が禁止したIPからは入れない (管理者のアカウントだけは例外)
    const ip = clientIp(req);
    if (ip && !user?.is_admin && await db.get('SELECT 1 FROM banned_ips WHERE ip = ?', [ip])) {
      if (user) await logAccess(req, user.id, 'ログイン失敗(禁止IP)');
      flash(res, 'error', 'このネットワークからはログインできません。心当たりがあるときは、管理者に連絡してください。');
      return res.redirect('/login');
    }
    const ok = auth.verifyPassword(String(password), user ? user.password_hash : auth.DUMMY_HASH);
    if (!user || !ok) {
      if (user) recordFailure(key);
      flash(res, 'error', 'アカウントIDまたはパスワードが違います。');
      return res.redirect('/restore');
    }
    if (user.frozen_at) { // 凍結中は、自分では復活できない
      await logAccess(req, user.id, 'ログイン失敗(凍結中)');
      return render(req, res, 'アカウントの凍結', frozenPage(v, user, issueToken(user.id)), 403);
    }
    if (user.is_active) { flash(res, 'ok', 'このアカウントは削除されていません。ログインしてください。'); return res.redirect('/login'); }
    if (!user.deleted_at || user.purged_at || user.deleted_at <= Math.floor(Date.now() / 1000) - RESTORE_SECONDS) {
      flash(res, 'error', 'このアカウントは復活できません (削除から30日たったか、削除されたものではありません)。');
      return res.redirect('/restore');
    }
    clearFailures(key);
    await restore(db, user.id);
    await setSessionCookie(res, user.id);
    flash(res, 'ok', 'アカウントを復活しました。おかえりなさい！');
    res.redirect('/');
  });

  app.post('/login', async (req, res) => {
    const { username = '', password = '' } = req.body;
    const key = String(username).toLowerCase();
    if (tooMany(key)) {
      flash(res, 'error', 'このアカウントはパスワードを続けて間違えたため、15分ほどログインできません。');
      return res.redirect('/login');
    }
    const user = await db.get('SELECT * FROM users WHERE username = ?', [normalizeUsername(username)]);
    // 管理者が禁止したIPからは入れない (管理者のアカウントだけは例外)
    const ip = clientIp(req);
    if (ip && !user?.is_admin && await db.get('SELECT 1 FROM banned_ips WHERE ip = ?', [ip])) {
      if (user) await logAccess(req, user.id, 'ログイン失敗(禁止IP)');
      flash(res, 'error', 'このネットワークからはログインできません。心当たりがあるときは、管理者に連絡してください。');
      return res.redirect('/login');
    }
    const ok = auth.verifyPassword(String(password), user ? user.password_hash : auth.DUMMY_HASH);
    if (user && ok && user.frozen_at) { // 凍結中: 理由と、申し立ての欄を見せる
      clearFailures(key);
      await logAccess(req, user.id, 'ログイン失敗(凍結中)');
      return render(req, res, 'アカウントの凍結', frozenPage(v, user, issueToken(user.id)), 403);
    }
    if (user && ok && !user.is_active && user.deleted_at && !user.purged_at && user.deleted_at > Math.floor(Date.now() / 1000) - RESTORE_SECONDS) {
      flash(res, 'error', 'このアカウントは削除されています。30日以内なら、下の「削除したアカウントを復活」から戻せます。');
      return res.redirect('/restore');
    }
    if (!user || !ok || !user.is_active) {
      if (user) { recordFailure(key); await logAccess(req, user.id, ok ? 'ログイン失敗(停止中のアカウント)' : 'ログイン失敗(パスワード違い)'); }
      flash(res, 'error', 'ユーザー名またはパスワードが違います。');
      return res.redirect('/login');
    }
    clearFailures(key);
    await setSessionCookie(res, user.id);
    res.redirect('/');
  });

  app.post('/logout', async (req, res) => {
    if (req.cookies[COOKIE]) await db.run('DELETE FROM sessions WHERE token = ?', [req.cookies[COOKIE]]);
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax' });
    res.redirect('/login');
  });

  app.get('/register', (req, res) => {
    if (req.me) return res.redirect('/');
    render(req, res, '登録', `
      <section class="card narrow">
        <h1>招待コードで登録</h1>
        <form method="post" action="/register" class="stack">
          <label>招待コード<input name="code" value="${v.esc(req.query.code || '')}" required autocomplete="off" placeholder="XXXX-XXXX-XXXX"></label>
          <label>ユーザー名 <span class="hint">(どの言語の文字・数字・_ が使えます。1〜20文字)</span><input name="username" pattern="[\p{L}\p{M}\p{N}_]{1,20}" minlength="1" maxlength="20" required autocomplete="username"></label>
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
    const ip = clientIp(req);
    if (ip && await db.get('SELECT 1 FROM banned_ips WHERE ip = ?', [ip])) return back('このネットワークからは登録できません。');

    if (!USERNAME_RE.test(username)) return back('ユーザー名は、文字・数字・_ で 1〜20 文字にしてください。');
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
