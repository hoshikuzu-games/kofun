const express = require('express');
const path = require('node:path');
const auth = require('./auth');
const v = require('./views');

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const PAGE_SIZE = 30;
const COOKIE = 'kofun_session';

// 投稿の一覧を取るための共通 SELECT
const POST_SELECT = `
  SELECT p.*, u.username, u.display_name,
    pu.username AS parent_username,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
    (SELECT COUNT(*) FROM posts r WHERE r.reply_to = p.id) AS reply_count,
    EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = :me) AS liked
  FROM posts p
  JOIN users u ON u.id = p.user_id
  LEFT JOIN posts pp ON pp.id = p.reply_to
  LEFT JOIN users pu ON pu.id = pp.user_id
  WHERE u.is_active = 1`;

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* 壊れた Cookie は無視 */ }
    }
  }
  return out;
}

// 「いいね」後に元のページへ戻る。同じサイト内のパスだけを許可する
function safeBack(req, fallback) {
  const ref = req.get('referer');
  if (!ref) return fallback;
  try {
    const u = new URL(ref);
    if (u.host !== req.get('host')) return fallback;
    return u.pathname + u.search;
  } catch { return fallback; }
}

function createApp(db, { secureCookies = process.env.NODE_ENV === 'production' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

  // ---- 共通ミドルウェア ----
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'",
      'X-Robots-Tag': 'noindex, nofollow',
    });
    next();
  });
  app.get('/healthz', (req, res) => res.send('ok'));
  app.use(express.static(path.join(__dirname, '..', 'public'), { index: false }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use((req, res, next) => { req.body ??= {}; next(); });

  // CSRF 対策: 別サイトからの POST は拒否 (Cookie の SameSite=Lax と二重)
  app.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    const site = req.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return res.status(403).send('Forbidden');
    const origin = req.get('origin');
    if (origin && origin !== 'null') {
      try {
        if (new URL(origin).host !== req.get('host')) return res.status(403).send('Forbidden');
      } catch { return res.status(403).send('Forbidden'); }
    }
    next();
  });

  // セッション → req.me
  app.use(async (req, res, next) => {
    req.cookies = parseCookies(req.headers.cookie);
    req.me = await auth.userFromSession(db, req.cookies[COOKIE]);
    // フラッシュメッセージ (1回だけ表示)
    if (req.cookies.kofun_flash) {
      try { req.flash = JSON.parse(req.cookies.kofun_flash); } catch { /* ignore */ }
      res.clearCookie('kofun_flash');
    }
    next();
  });

  const flash = (res, type, text) =>
    res.cookie('kofun_flash', JSON.stringify({ type, text }), { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 60_000 });

  const render = (req, res, title, body, status = 200) =>
    res.status(status).type('html').send(v.layout({ title, me: req.me, body, flash: req.flash }));

  const requireLogin = (req, res, next) => (req.me ? next() : res.redirect('/login'));
  const requireAdmin = (req, res, next) => (req.me?.is_admin ? next() : res.status(404).send('Not Found'));

  const setSessionCookie = async (res, userId) => {
    const s = await auth.createSession(db, userId);
    res.cookie(COOKIE, s.token, { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: s.maxAgeMs });
  };

  // ---- ログイン試行の簡易レート制限 (IP ごと 15 分で 10 回失敗まで) ----
  const failures = new Map();
  const tooMany = (ip) => {
    const f = failures.get(ip);
    if (!f) return false;
    if (Date.now() - f.since > 15 * 60_000) { failures.delete(ip); return false; }
    return f.count >= 10;
  };
  const recordFailure = (ip) => {
    const f = failures.get(ip);
    if (!f || Date.now() - f.since > 15 * 60_000) failures.set(ip, { count: 1, since: Date.now() });
    else f.count++;
  };

  // ---- 認証 ----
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
    const ip = req.ip;
    if (tooMany(ip)) {
      flash(res, 'error', 'ログインの失敗が多すぎます。しばらくしてからお試しください。');
      return res.redirect('/login');
    }
    const { username = '', password = '' } = req.body;
    const user = await db.get('SELECT * FROM users WHERE username = ?', [String(username)]);
    const ok = auth.verifyPassword(String(password), user ? user.password_hash : auth.DUMMY_HASH);
    if (!user || !ok || !user.is_active) {
      recordFailure(ip);
      flash(res, 'error', 'ユーザー名またはパスワードが違います。');
      return res.redirect('/login');
    }
    failures.delete(ip);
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
          <label>ユーザー名 <span class="hint">(英数字と _、3〜20文字)</span><input name="username" pattern="[a-zA-Z0-9_]{3,20}" required autocomplete="username"></label>
          <label>表示名<input name="display_name" maxlength="40" required></label>
          <label>パスワード <span class="hint">(8文字以上)</span><input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
          <button>登録する</button>
        </form>
      </section>`);
  });

  app.post('/register', async (req, res) => {
    const code = String(req.body.code || '').trim().toUpperCase();
    const username = String(req.body.username || '').trim();
    const displayName = String(req.body.display_name || '').trim().slice(0, 40);
    const password = String(req.body.password || '');
    const back = (msg) => { flash(res, 'error', msg); res.redirect(`/register?code=${encodeURIComponent(code)}`); };

    if (tooMany(req.ip)) return back('試行回数が多すぎます。しばらくしてからお試しください。');
    if (!USERNAME_RE.test(username)) return back('ユーザー名は英数字と _ で 3〜20 文字にしてください。');
    if (!displayName) return back('表示名を入力してください。');
    if (password.length < 8) return back('パスワードは 8 文字以上にしてください。');

    const passwordHash = auth.hashPassword(password);
    const result = await db.transaction(async (tx) => {
      const invite = await tx.get('SELECT 1 FROM invites WHERE code = ? AND used_by IS NULL AND expires_at > unixepoch()', [code]);
      if (!invite) return { error: 'invite' };
      if (await tx.get('SELECT 1 FROM users WHERE username = ?', [username])) return { error: 'taken' };
      const { lastInsertRowid } = await tx.run('INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)', [username, displayName, passwordHash]);
      await tx.run('UPDATE invites SET used_by = ? WHERE code = ?', [lastInsertRowid, code]);
      return { userId: lastInsertRowid };
    });
    if (result.error === 'invite') {
      recordFailure(req.ip);
      return back('招待コードが無効か、期限切れか、使用済みです。');
    }
    if (result.error === 'taken') return back('そのユーザー名はすでに使われています。');
    await setSessionCookie(res, result.userId);
    flash(res, 'ok', `ようこそ、${displayName} さん！`);
    res.redirect('/');
  });

  // ---- ここから下はログイン必須 (メンバー以外には何も見せない) ----
  app.use(requireLogin);

  const pageOf = async (whereSql, params, req, baseHref) => {
    const before = Number.parseInt(req.query.before, 10);
    const rows = await db.all(`${POST_SELECT} ${whereSql} ${before ? 'AND p.id < :before' : ''}
      ORDER BY p.id DESC LIMIT ${PAGE_SIZE + 1}`, { me: req.me.id, ...params, ...(before ? { before } : {}) });
    const more = rows.length > PAGE_SIZE;
    const posts = rows.slice(0, PAGE_SIZE);
    const sep = baseHref.includes('?') ? '&' : '?';
    return { posts, moreHref: more ? `${baseHref}${sep}before=${posts[posts.length - 1].id}` : null };
  };

  const getPost = (id, me) => db.get(`${POST_SELECT} AND p.id = :id`, { me, id });

  app.get('/', async (req, res) => {
    const { posts, moreHref } = await pageOf('', {}, req, '/');
    render(req, res, 'ホーム', `${v.composer()}<section class="timeline">${v.postList(posts, req.me, moreHref)}</section>`);
  });

  app.post('/posts', async (req, res) => {
    const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim();
    const replyTo = Number.parseInt(req.body.reply_to, 10) || null;
    if (!body || [...body].length > 500) {
      flash(res, 'error', '投稿は 1〜500 文字にしてください。');
      return res.redirect(replyTo ? `/posts/${replyTo}` : '/');
    }
    if (replyTo && !(await db.get('SELECT 1 FROM posts WHERE id = ?', [replyTo]))) return res.status(404).send('Not Found');
    await db.run('INSERT INTO posts (user_id, reply_to, body) VALUES (?, ?, ?)', [req.me.id, replyTo, body]);
    res.redirect(replyTo ? `/posts/${replyTo}` : '/');
  });

  app.get('/posts/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await getPost(id, req.me.id);
    if (!post) return render(req, res, '見つかりません', '<p class="empty">投稿が見つかりません。</p>', 404);
    const parent = post.reply_to ? await getPost(post.reply_to, req.me.id) : null;
    const replies = await db.all(`${POST_SELECT} AND p.reply_to = :id ORDER BY p.id ASC`, { me: req.me.id, id });
    render(req, res, '投稿', `
      ${parent ? `<div class="parent">${v.postCard(parent, req.me)}</div>` : ''}
      <div class="focus">${v.postCard(post, req.me, { linkThread: false })}</div>
      ${v.composer({ replyTo: post.id, placeholder: `@${post.username} に返信` })}
      <section class="timeline">${replies.map((r) => v.postCard(r, req.me)).join('') || '<p class="empty">返信はまだありません。</p>'}</section>`);
  });

  app.post('/posts/:id/like', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!(await db.get('SELECT 1 FROM posts WHERE id = ?', [id]))) return res.status(404).send('Not Found');
    const del = await db.run('DELETE FROM likes WHERE user_id = ? AND post_id = ?', [req.me.id, id]);
    if (!del.changes) await db.run('INSERT OR IGNORE INTO likes (user_id, post_id) VALUES (?, ?)', [req.me.id, id]);
    res.redirect(safeBack(req, `/posts/${id}`) + `#p${id}`);
  });

  app.post('/posts/:id/delete', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await db.get('SELECT * FROM posts WHERE id = ?', [id]);
    if (!post || (post.user_id !== req.me.id && !req.me.is_admin)) return res.status(404).send('Not Found');
    // 投稿とそれへの返信 (返信の返信も) をまとめて消す
    const tree = 'WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT p.id FROM posts p JOIN t ON p.reply_to = t.id)';
    await db.transaction(async (tx) => {
      await tx.run(`${tree} DELETE FROM likes WHERE post_id IN (SELECT id FROM t)`, [id]);
      await tx.run(`${tree} DELETE FROM posts WHERE id IN (SELECT id FROM t)`, [id]);
    });
    flash(res, 'ok', '投稿を削除しました。');
    res.redirect(post.reply_to ? `/posts/${post.reply_to}` : '/');
  });

  app.get('/u/:username', async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE username = ? AND is_active = 1', [req.params.username]);
    if (!user) return render(req, res, '見つかりません', '<p class="empty">ユーザーが見つかりません。</p>', 404);
    const { posts, moreHref } = await pageOf('AND p.user_id = :uid', { uid: user.id }, req, `/u/${encodeURIComponent(user.username)}`);
    const { n: count } = await db.get('SELECT COUNT(*) AS n FROM posts WHERE user_id = ?', [user.id]);
    render(req, res, user.display_name, `
      <section class="card profile">
        ${v.avatar(user)}
        <div>
          <h1>${v.esc(user.display_name)}</h1>
          <p class="handle">@${v.esc(user.username)}${user.is_admin ? ' <span class="badge">管理者</span>' : ''}</p>
          ${user.bio ? `<p class="bio">${v.esc(user.bio)}</p>` : ''}
          <p class="hint">${count} 件の投稿</p>
        </div>
      </section>
      <section class="timeline">${v.postList(posts, req.me, moreHref)}</section>`);
  });

  app.get('/members', async (req, res) => {
    const users = await db.all('SELECT * FROM users WHERE is_active = 1 ORDER BY created_at ASC');
    render(req, res, 'メンバー', `
      <h1>メンバー (${users.length}人)</h1>
      <ul class="members">${users.map((u) => `
        <li>${v.avatar(u)}<div><a href="/u/${v.esc(u.username)}" class="name">${v.esc(u.display_name)}</a>
          <span class="handle">@${v.esc(u.username)}</span>${u.bio ? `<p class="bio">${v.esc(u.bio)}</p>` : ''}</div></li>`).join('')}
      </ul>`);
  });

  app.get('/settings', (req, res) => {
    const me = req.me;
    render(req, res, '設定', `
      <section class="card narrow">
        <h1>プロフィール</h1>
        <form method="post" action="/settings/profile" class="stack">
          <label>表示名<input name="display_name" maxlength="40" required value="${v.esc(me.display_name)}"></label>
          <label>自己紹介<textarea name="bio" maxlength="200" rows="3">${v.esc(me.bio)}</textarea></label>
          <button>保存</button>
        </form>
      </section>
      <section class="card narrow">
        <h1>パスワード変更</h1>
        <form method="post" action="/settings/password" class="stack">
          <label>現在のパスワード<input name="current" type="password" required autocomplete="current-password"></label>
          <label>新しいパスワード<input name="next" type="password" minlength="8" required autocomplete="new-password"></label>
          <button>変更</button>
        </form>
      </section>`);
  });

  app.post('/settings/profile', async (req, res) => {
    const displayName = String(req.body.display_name || '').trim().slice(0, 40);
    const bio = String(req.body.bio || '').trim().slice(0, 200);
    if (!displayName) { flash(res, 'error', '表示名を入力してください。'); return res.redirect('/settings'); }
    await db.run('UPDATE users SET display_name = ?, bio = ? WHERE id = ?', [displayName, bio, req.me.id]);
    flash(res, 'ok', 'プロフィールを保存しました。');
    res.redirect('/settings');
  });

  app.post('/settings/password', async (req, res) => {
    const { current = '', next = '' } = req.body;
    if (!auth.verifyPassword(String(current), req.me.password_hash)) {
      flash(res, 'error', '現在のパスワードが違います。');
      return res.redirect('/settings');
    }
    if (String(next).length < 8) { flash(res, 'error', '新しいパスワードは 8 文字以上にしてください。'); return res.redirect('/settings'); }
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [auth.hashPassword(String(next)), req.me.id]);
    // 他の端末のセッションは無効化して、この端末だけ新しいセッションにする
    await db.run('DELETE FROM sessions WHERE user_id = ?', [req.me.id]);
    await setSessionCookie(res, req.me.id);
    flash(res, 'ok', 'パスワードを変更しました。他の端末はログアウトされました。');
    res.redirect('/settings');
  });

  // ---- 管理者: 招待コードとメンバー管理 ----
  app.get('/admin', requireAdmin, async (req, res) => {
    const invites = await db.all(`
      SELECT i.*, u.username AS used_username FROM invites i LEFT JOIN users u ON u.id = i.used_by
      ORDER BY i.created_at DESC LIMIT 100`);
    const users = await db.all('SELECT * FROM users ORDER BY created_at ASC');
    const now = Math.floor(Date.now() / 1000);
    const origin = `${req.protocol}://${req.get('host')}`;
    render(req, res, '管理', `
      <section class="card">
        <h1>招待コードを発行</h1>
        <form method="post" action="/admin/invites" class="row-form">
          <input name="note" maxlength="60" placeholder="メモ (誰に渡すか など)">
          <select name="days"><option value="1">1日有効</option><option value="7" selected>7日有効</option><option value="30">30日有効</option></select>
          <button>発行</button>
        </form>
        <table class="table">
          <thead><tr><th>コード</th><th>メモ</th><th>状態</th><th></th></tr></thead>
          <tbody>${invites.map((i) => {
            const state = i.used_by ? `使用済み (@${v.esc(i.used_username)})` : i.expires_at <= now ? '期限切れ' : `未使用 · ${v.formatDate(i.expires_at)} まで`;
            const link = `${origin}/register?code=${encodeURIComponent(i.code)}`;
            return `<tr class="${i.used_by || i.expires_at <= now ? 'muted' : ''}">
              <td><code>${v.esc(i.code)}</code>${!i.used_by && i.expires_at > now ? `<br><input class="copy" readonly value="${v.esc(link)}" onclick="this.select()">` : ''}</td>
              <td>${v.esc(i.note)}</td><td>${state}</td>
              <td>${!i.used_by ? `<form method="post" action="/admin/invites/${encodeURIComponent(i.code)}/delete" class="inline"><button class="link danger">取消</button></form>` : ''}</td></tr>`;
          }).join('') || '<tr><td colspan="4" class="empty">まだありません</td></tr>'}</tbody>
        </table>
      </section>
      <section class="card">
        <h1>メンバー管理</h1>
        <table class="table">
          <thead><tr><th>ユーザー</th><th>登録日</th><th>状態</th><th></th></tr></thead>
          <tbody>${users.map((u) => `<tr class="${u.is_active ? '' : 'muted'}">
            <td>${v.esc(u.display_name)} <span class="handle">@${v.esc(u.username)}</span>${u.is_admin ? ' <span class="badge">管理者</span>' : ''}</td>
            <td>${v.formatTime(u.created_at)}</td>
            <td>${u.is_active ? '有効' : '停止中'}</td>
            <td>${u.id !== req.me.id ? `<form method="post" action="/admin/users/${u.id}/toggle" class="inline"><button class="link ${u.is_active ? 'danger' : ''}">${u.is_active ? '利用停止' : '再開'}</button></form>` : ''}</td>
          </tr>`).join('')}</tbody>
        </table>
      </section>`);
  });

  app.post('/admin/invites', requireAdmin, async (req, res) => {
    const days = [1, 7, 30].includes(Number(req.body.days)) ? Number(req.body.days) : 7;
    const note = String(req.body.note || '').trim().slice(0, 60);
    const code = auth.inviteCode();
    await db.run('INSERT INTO invites (code, created_by, note, expires_at) VALUES (?, ?, ?, unixepoch() + ?)', [code, req.me.id, note, days * 86400]);
    flash(res, 'ok', `招待コード ${code} を発行しました。登録リンクを相手に送ってください。`);
    res.redirect('/admin');
  });

  app.post('/admin/invites/:code/delete', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM invites WHERE code = ? AND used_by IS NULL', [req.params.code]);
    res.redirect('/admin');
  });

  app.post('/admin/users/:id/toggle', requireAdmin, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (id === req.me.id) return res.redirect('/admin');
    const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).send('Not Found');
    await db.run('UPDATE users SET is_active = ? WHERE id = ?', [user.is_active ? 0 : 1, id]);
    if (user.is_active) await db.run('DELETE FROM sessions WHERE user_id = ?', [id]); // 停止したら即ログアウト
    flash(res, 'ok', `@${user.username} を${user.is_active ? '利用停止' : '再開'}しました。`);
    res.redirect('/admin');
  });

  app.use((req, res) => render(req, res, '見つかりません', '<p class="empty">ページが見つかりません。</p>', 404));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).type('text').send('エラーが発生しました。少し待ってからもう一度お試しください。');
  });

  // 期限切れセッションの掃除 (1時間ごと)
  const sweep = setInterval(() => {
    db.run('DELETE FROM sessions WHERE expires_at <= unixepoch()').catch((e) => console.error(e));
  }, 3600_000);
  sweep.unref();

  return app;
}

module.exports = { createApp, USERNAME_RE };
