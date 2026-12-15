const express = require('express');
const path = require('node:path');
const auth = require('./auth');
const v = require('./views');

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const COOKIE = 'kofun_session';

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

// 操作のあと元のページへ戻る。同じサイト内のパスだけを許可する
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
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'X-Robots-Tag': 'noindex, nofollow',
    });
    next();
  });
  app.get('/healthz', (req, res) => res.send('ok'));
  app.use(express.static(path.join(__dirname, '..', 'public'), { index: false }));
  // 画像を送る画面だけ大きめのフォームを受け付ける
  app.use(['/posts', '/settings/avatar'], express.urlencoded({ extended: false, limit: '16mb', parameterLimit: 20 }));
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
    if (req.me) {
      const extended = await auth.extendSession(db, req.cookies[COOKIE], req.me);
      if (extended) res.cookie(COOKIE, req.cookies[COOKIE], { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: extended.maxAgeMs });
    }
    if (req.cookies.kofun_flash) {
      try { req.flash = JSON.parse(req.cookies.kofun_flash); } catch { /* ignore */ }
      res.clearCookie('kofun_flash');
    }
    next();
  });

  // ---- 各画面で使う道具 ----
  const failures = new Map(); // ログイン失敗の回数 (IP ごと、15 分)
  const ctx = {
    db, v, auth, USERNAME_RE, COOKIE, secureCookies, safeBack,
    flash: (res, type, text) =>
      res.cookie('kofun_flash', JSON.stringify({ type, text }), { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 60_000 }),
    render: (req, res, title, body, status = 200) =>
      res.status(status).type('html').send(v.layout({ title, me: req.me, body, flash: req.flash, counts: req.counts, path: req.path })),
    notFound: (req, res, what = 'ページ') =>
      ctx.render(req, res, '見つかりません', `<p class="empty">${what}が見つかりません。</p>`, 404),
    requireAdmin: (req, res, next) => (req.me?.is_admin ? next() : res.status(404).send('Not Found')),
    setSessionCookie: async (res, userId) => {
      const s = await auth.createSession(db, userId);
      res.cookie(COOKIE, s.token, { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: s.maxAgeMs });
    },
    tooMany: (ip) => {
      const f = failures.get(ip);
      if (!f) return false;
      if (Date.now() - f.since > 15 * 60_000) { failures.delete(ip); return false; }
      return f.count >= 10;
    },
    recordFailure: (ip) => {
      const f = failures.get(ip);
      if (!f || Date.now() - f.since > 15 * 60_000) failures.set(ip, { count: 1, since: Date.now() });
      else f.count++;
    },
    clearFailures: (ip) => failures.delete(ip),
    // fetch からの呼び出し (いいね等) なら JSON、普通のフォームなら元のページへ戻す
    respondToggle: (req, res, data, fallback) => {
      if (req.get('x-requested-with') === 'fetch') return res.json(data);
      res.redirect(safeBack(req, fallback));
    },
  };

  // ---- ログイン不要の画面 ----
  require('./routes/auth')(app, ctx);

  // ---- ここから下はログイン必須 (メンバー以外には何も見せない) ----
  app.use((req, res, next) => (req.me ? next() : res.redirect('/login')));

  // 未読の通知・メッセージ数 (ナビの数字)
  app.use(async (req, res, next) => {
    if (req.method === 'GET' && req.accepts('html')) {
      req.counts = await db.get(`SELECT
        (SELECT COUNT(*) FROM notifications n JOIN users a ON a.id = n.actor_id
          WHERE n.user_id = :me AND n.is_read = 0 AND a.is_active = 1) AS notifications,
        (SELECT COUNT(*) FROM messages m JOIN users s ON s.id = m.sender_id
          WHERE m.recipient_id = :me AND m.is_read = 0 AND s.is_active = 1) AS messages`, { me: req.me.id });
    }
    next();
  });

  require('./routes/posts')(app, ctx);
  require('./routes/users')(app, ctx);
  require('./routes/inbox')(app, ctx);
  require('./routes/admin')(app, ctx);

  app.use((req, res) => ctx.notFound(req, res));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).type('text').send('送信データが大きすぎます。');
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
