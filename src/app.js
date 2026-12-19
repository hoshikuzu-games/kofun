const express = require('express');
const path = require('node:path');
const auth = require('./auth');
const v = require('./views');
const { createSpaces } = require('./spaces');
const { createDrawing } = require('./drawing');
const { createShogi } = require('./shogigames');
const { createGameRooms } = require('./gamerooms');
const { createMahjong } = require('./mahjongrooms');
const { createPuyoRooms } = require('./puyorooms');
const { createYacht } = require('./yachtrooms');
const { createMawashi } = require('./mawashirooms');
const { createLimiter, middleware: limitMiddleware } = require('./ratelimit');

// ユーザー名 (ID): どの言語の文字・数字・_ が使える (1〜20文字)
const USERNAME_RE = /^[\p{L}\p{M}\p{N}_]{1,20}$/u;
// 全角英数字などを半角に揃え (NFKC)、英語以外の大文字も小文字にする (英語の大文字小文字は表示のため残す)
const normalizeUsername = (s) => String(s || '').normalize('NFKC').trim().replace(/[^\x00-\x7f]/g, (c) => c.toLowerCase());
const { clientIp } = require('./clientip');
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

// プッシュ通知を使わないとき (テストなど) の代わり
const NO_PUSH = { publicKey: null, toUsers() {}, flush: async () => {} };

function createApp(db, { secureCookies = process.env.NODE_ENV === 'production', pusher = NO_PUSH, spaces = createSpaces(), drawing = createDrawing(), shogi = createShogi({ store: require('./roomstore')(db, 'shogi') }), games = createGameRooms({ store: require('./roomstore')(db, 'games') }), mahjong = createMahjong({ store: require('./roomstore')(db, 'mahjong') }), puyo = createPuyoRooms(), yacht = createYacht({ store: require('./roomstore')(db, 'yacht') }), mawashi = createMawashi({ store: require('./roomstore')(db, 'mawashi') }) } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

  // ---- 共通ミドルウェア ----
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; connect-src 'self' https://api.mymemory.translated.net https://translate.googleapis.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'X-Robots-Tag': 'noindex, nofollow',
    });
    next();
  });
  app.get('/healthz', (req, res) => res.send('ok'));
  // ログイン中かどうかだけを返す (戻るボタンで古い画面が出たときの確認用)
  app.get('/session-check', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(await lookupSession(parseCookies(req.headers.cookie)[COOKIE]) ? 204 : 401).end();
  });
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    index: false,
    // 版番号付きの CSS・JS は1年間そのまま使う。画像は1日。sw.js は常に最新を確認する
    setHeaders(res, file) {
      if (/[\\/](sw\.js|manifest\.webmanifest)$/.test(file)) res.set('Cache-Control', 'no-cache');
      else if (/\.(css|js)$/.test(file)) res.set('Cache-Control', res.req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache');
      else res.set('Cache-Control', 'public, max-age=86400');
    },
  }));
  // 画像を送る画面だけ大きめのフォームを受け付ける
  app.use(['/posts', '/settings/avatar', '/settings/header', /^\/messages\/[^/]+$/], express.urlencoded({ extended: false, limit: '16mb', parameterLimit: 20 }));
  app.use('/push', express.json({ limit: '10kb' }));
  app.use('/media/video', express.raw({ type: () => true, limit: '3mb' }));
  app.use(/^\/m\/\d+\/poster$/, express.raw({ type: () => true, limit: '500kb' }));
  app.use('/spaces', express.json({ limit: '64kb' }));
  app.use('/draw', express.json({ limit: '64kb' }));
  app.use('/channels', express.json({ limit: '8kb' }));
  app.use('/shogi', express.json({ limit: '8kb' }));
  app.use('/games', express.json({ limit: '8kb' }));
  app.use('/daily', express.json({ limit: '4kb' }));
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

  // ログイン確認の結果を、ごく短い間だけ覚えておく (ページを開くたびの問い合わせを1回減らす)。
  // データを書き換える操作 (POST など) が終わるたびに全部忘れるので、通知の数などが古いまま残ることはない。
  // サーバーは1台で動いていて、書き込みはすべてここを通るので、これで正しく保てる
  const SESSION_TTL_MS = 15_000;
  const sessions = new Map();
  let generation = 0;
  const forgetSessions = () => { generation++; sessions.clear(); };
  async function lookupSession(token) {
    if (!token) return null;
    const hit = sessions.get(token);
    if (hit && Date.now() - hit.at < SESSION_TTL_MS) return { ...hit.user };
    const gen = generation;
    const user = await auth.userFromSession(db, token);
    if (!user) { sessions.delete(token); return null; }
    if (gen === generation) { // 問い合わせている間に書き込みがあったなら、古いかもしれないので覚えない
      if (sessions.size > 500) sessions.clear();
      sessions.set(token, { user, at: Date.now() });
    }
    return { ...user };
  }
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', forgetSessions);
    next();
  });

  // セッション → req.me
  const seenAt = new Map();
  app.use(async (req, res, next) => {
    req.cookies = parseCookies(req.headers.cookie);
    req.me = await lookupSession(req.cookies[COOKIE]);
    if (req.me) {
      // 使っている端末の最後の様子 (10分に1回だけ記録)
      const tk = req.cookies[COOKIE]; const nowMs = Date.now();
      if (nowMs - (seenAt.get(tk) || 0) > 600_000) {
        seenAt.set(tk, nowMs); if (seenAt.size > 2000) seenAt.clear();
        db.run('UPDATE sessions SET last_seen = ?, ip = ?, ua = ? WHERE token = ?', [Math.floor(nowMs / 1000), clientIp(req), String(req.get('user-agent') || '').slice(0, 300), tk]).catch(() => {});
      }
      const extended = await auth.extendSession(db, req.cookies[COOKIE], req.me);
      if (extended) { const c = sessions.get(req.cookies[COOKIE]); if (c) c.user.session_expires_at = Math.floor(Date.now() / 1000) + extended.seconds; }
      if (extended) res.cookie(COOKIE, req.cookies[COOKIE], { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: extended.maxAgeMs });
    }
    if (req.me && req.method === 'GET' && !req.path.includes('.')) ctx.kofun.touch(req.me).catch(() => {}); // 1日1回のログインボーナス
    if (req.cookies.kofun_flash) {
      try { req.flash = JSON.parse(req.cookies.kofun_flash); } catch { /* ignore */ }
      res.clearCookie('kofun_flash');
    }
    next();
  });

  // ---- 各画面で使う道具 ----
  // ログイン失敗の回数 (アカウントごと、15 分)。IP ごとにすると、同じ回線や Render の中継を
  // 通る他の人まで巻き込んでしまうので、パスワードを間違え続けたアカウントだけを一時的に止める
  const failures = new Map();
  const ctx = {
    db, v, auth, kofun: require('./kofun').create(db), USERNAME_RE, normalizeUsername, COOKIE, forgetSessions, secureCookies, safeBack, push: pusher, spaces, drawing, shogi, games, mahjong, puyo, yacht, mawashi,
    flash: (res, type, text) =>
      res.cookie('kofun_flash', JSON.stringify({ type, text }), { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 60_000 }),
    render: (req, res, title, body, status = 200) => {
      // 起動画面: ホームを(ページごと)開いたときに入れておく。出すかどうかは /splash.js が決める (アプリを落としてから開いたときだけ)
      const splash = !!req.me && req.method === 'GET' && req.path === '/' && req.get('x-requested-with') !== 'pjax';
      return res.status(status).type('html').send(v.layout({ title, me: req.me, body, flash: req.flash, counts: req.counts, path: req.path, theme: req.cookies?.kofun_theme, skin: Number(req.me?.helsinki) === 2 ? 'helsinki' : '', splash, fx3d: req.cookies?.kofun_fx3d !== '0', plainLike: Number(req.me?.like_word) === 1 }));
    },
    notFound: (req, res, what = 'ページ') =>
      ctx.render(req, res, '見つかりません', `<p class="empty">${what}が見つかりません。</p>`, 404),
    requireAdmin: (req, res, next) => (req.me?.is_admin ? next() : res.status(404).send('Not Found')),
    // ログインの記録 (いつ・どのIP・どの端末・どの言語設定か)。ログイン失敗もここに残す
    logAccess: (req, userId, kind) => db.run('INSERT INTO login_log (user_id, kind, ip, ua, lang) VALUES (?, ?, ?, ?, ?)',
      [userId, kind, clientIp(req), String(req.get('user-agent') || '').slice(0, 300), String(req.get('accept-language') || '').slice(0, 80) || null]),
    setSessionCookie: async (res, userId) => {
      const req = res.req; const ip = clientIp(req); const ua = String(req.get('user-agent') || '').slice(0, 300);
      const s = await auth.createSession(db, userId, { ip, ua });
      const kind = req.path.startsWith('/register') ? '新規登録' : req.path.startsWith('/accounts') ? 'アカウント切り替え・追加' : req.path.startsWith('/login') ? 'ログイン' : req.path.startsWith('/settings') ? 'パスワード変更' : '復活・その他';
      await ctx.logAccess(req, userId, kind);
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
  require('./routes/freeze')(app, ctx); // 凍結の申し立て (ログイン前) と、管理者の凍結・解除

  // ---- ここから下はログイン必須 (メンバー以外には何も見せない) ----
  app.use((req, res, next) => (req.me ? next() : res.redirect('/login')));

  // 荒らし対策: 短時間にたくさん操作する人を止める
  const limiter = createLimiter();
  app.locals.limiter = limiter;
  app.use(limitMiddleware(limiter, (req, res, message) => {
    if (req.get('x-requested-with') === 'fetch' || /json/.test(req.get('content-type') || '') || /json/.test(req.get('accept') || '')) return res.status(429).json({ ok: false, error: message });
    res.status(429);
    return ctx.render(req, res, 'しばらくお待ちください', `<section class="card narrow"><p class="empty">${message}</p><p><a href="/">ホームへ</a></p></section>`, 429);
  }));

  // 未読の通知・メッセージ数 (ナビの数字)。ログイン確認と同じ問い合わせで取得済み
  app.use((req, res, next) => {
    req.counts = { notifications: req.me.unread_notifications, messages: req.me.unread_messages };
    next();
  });

  require('./routes/posts')(app, ctx);
  require('./routes/users')(app, ctx);
  require('./routes/explore')(app, ctx);
  require('./routes/inbox')(app, ctx);
  require('./routes/admin')(app, ctx);
  require('./routes/push')(app, ctx);
  require('./routes/spaces')(app, ctx);
  require('./routes/draw')(app, ctx);
  require('./routes/shogi')(app, ctx);
  require('./routes/games')(app, ctx);
  require('./routes/channels')(app, ctx);
  require('./routes/reports')(app, ctx);
  require('./routes/scheduled')(app, ctx);
  require('./routes/bookmarkfolders')(app, ctx);
  require('./routes/tierlist')(app, ctx);
  require('./routes/accounts')(app, ctx);
  require('./routes/kofun')(app, ctx);
  require('./routes/daily')(app, ctx);
  require('./gamereward').attach(ctx.kofun, { shogi, games, mahjong, puyo, yacht, mawashi }); // 対局が終わったらポイント

  app.use((req, res) => ctx.notFound(req, res));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).type('text').send('送信データが大きすぎます。');
    console.error(err);
    res.status(500).type('text').send('エラーが発生しました。少し待ってからもう一度お試しください。');
  });

  // 期限切れセッションの掃除 (1時間ごと)
  const sweep = setInterval(() => {
    require('./accountdelete').purgeExpired(db).catch((e) => console.error(e)); // 削除から30日たったアカウントを消す
    db.run('DELETE FROM sessions WHERE expires_at <= unixepoch()').catch((e) => console.error(e));
    db.run('DELETE FROM game_rooms WHERE updated_at < unixepoch() - 86400').catch((e) => console.error(e));
    // 送ったまま投稿されなかった動画は、2時間たったら消す
    db.run("DELETE FROM media WHERE mime LIKE 'video/%' AND created_at < unixepoch() - 7200 AND id NOT IN (SELECT media_id FROM post_media) AND id NOT IN (SELECT avatar_media_id FROM users WHERE avatar_media_id IS NOT NULL)").catch((e) => console.error(e));
    db.run('DELETE FROM media_chunks WHERE (media_id IS NULL AND created_at < unixepoch() - 7200) OR (media_id IS NOT NULL AND media_id NOT IN (SELECT id FROM media))').catch((e) => console.error(e));
  }, 3600_000);
  sweep.unref();
  // 予約投稿を、30秒ごとに確認して公開する
  const sched = setInterval(() => require("./scheduled").publishDue(db, pusher).catch((e) => console.error(e)), 30_000);
  sched.unref();

  app.locals.spaces = spaces;
  app.locals.drawing = drawing;
  app.locals.shogi = shogi;
  app.locals.games = games;
  app.locals.mahjong = mahjong;
  app.locals.puyo = puyo;
  app.locals.yacht = yacht;
  for (const g of [yacht, shogi, games, mahjong, mawashi]) g.restore?.().catch((e) => console.error(e)); // 再起動のまえの部屋を戻す
  app.locals.mawashi = mawashi;
  app.locals.forgetSessions = forgetSessions;
  return app;
}

module.exports = { createApp, USERNAME_RE, normalizeUsername };
