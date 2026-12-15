// タイムライン・投稿・返信・いいね・リポスト・ブックマーク・検索・画像
const feed = require('../feed');
const { parseImages } = require('../media');

const { messageFor } = require('../push');

module.exports = (app, { db, v, flash, render, notFound, respondToggle, push }) => {
  const FOLLOWING = 'AND (f.user_id = :me OR f.user_id IN (SELECT followee_id FROM follows WHERE follower_id = :me))';

  app.get('/', async (req, res) => {
    const tab = req.query.tab === 'following' ? 'following' : 'all';
    const { posts, moreHref } = await feed.page(db, req, {
      where: tab === 'following' ? FOLLOWING : '',
      baseHref: tab === 'following' ? '/?tab=following' : '/',
    });
    render(req, res, 'ホーム', `
      ${v.composer()}
      ${v.tabs([['all', 'みんな', '/'], ['following', 'フォロー中', '/?tab=following']], tab)}
      <section class="timeline">${v.postList(posts, req.me, moreHref,
        tab === 'following' ? 'フォロー中の人の投稿はまだありません。メンバー一覧からフォローしてみましょう。' : 'まだ投稿がありません。')}</section>`);
  });

  app.post('/posts', async (req, res) => {
    const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim();
    const replyTo = Number.parseInt(req.body.reply_to, 10) || null;
    const back = replyTo ? `/posts/${replyTo}` : '/';
    const { images, error } = parseImages(req.body.images);
    if (error) { flash(res, 'error', error); return res.redirect(back); }
    if ((!body && !images.length) || [...body].length > 500) {
      flash(res, 'error', '投稿は 500 文字までです (文字か画像のどちらかが必要です)。');
      return res.redirect(back);
    }
    if (replyTo && !(await db.get('SELECT 1 FROM posts WHERE id = ? AND repost_of IS NULL', [replyTo]))) {
      return notFound(req, res, '返信先の投稿');
    }

    // 投稿・画像・通知を1回の通信でまとめて保存する
    const a = { me: req.me.id, reply: replyTo, body, names: JSON.stringify(feed.mentionedNames(body)) };
    const NEW = '(SELECT MAX(id) FROM posts WHERE user_id = :me)'; // 今作った投稿 (トランザクション内なので確実)
    const stmts = [['INSERT INTO posts (user_id, reply_to, body) VALUES (:me, :reply, :body)', a]];
    images.forEach((img, i) => {
      stmts.push(['INSERT INTO media (user_id, mime, data) VALUES (:me, :mime, :data)', { me: a.me, mime: img.mime, data: img.data }]);
      stmts.push([`INSERT INTO post_media (post_id, media_id, position) VALUES (${NEW}, last_insert_rowid(), :i)`, { me: a.me, i }]);
    });
    // 通知: 返信先の人と、@メンションされた人 (返信先の人には二重に送らない)
    stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
      SELECT user_id, :me, 'reply', ${NEW} FROM posts WHERE id = :reply AND user_id != :me`, a]);
    stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
      SELECT id, :me, 'mention', ${NEW} FROM users
      WHERE is_active = 1 AND id != :me AND lower(username) IN (SELECT value FROM json_each(:names))
        AND id IS NOT (SELECT user_id FROM posts WHERE id = :reply)`, a]);
    stmts.push([`SELECT ${NEW} AS id`, a]);
    stmts.push([`SELECT user_id, type FROM notifications WHERE actor_id = :me AND post_id = ${NEW}`, a]);
    const results = await db.batch(stmts);
    const postId = results[results.length - 2][0].id;
    for (const n of results[results.length - 1]) {
      push.toUsers([n.user_id], messageFor(n.type, req.me, { postId: replyTo && n.type === 'reply' ? replyTo : postId, body }));
    }
    res.redirect(replyTo ? `/posts/${replyTo}#p${postId}` : '/');
  });

  app.get('/posts/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await feed.getPost(db, id, req.me.id);
    if (!post) return notFound(req, res, '投稿');
    const [parent, replies] = await Promise.all([
      post.reply_to ? feed.getPost(db, post.reply_to, req.me.id) : null,
      feed.getReplies(db, id, req.me.id),
    ]);
    render(req, res, '投稿', `
      ${parent ? `<div class="parent">${v.postCard(parent, req.me)}</div>` : ''}
      <div class="focus">${v.postCard(post, req.me, { linkThread: false })}
        <p class="hint who">${post.like_count ? `<a href="/posts/${id}/likes">いいねした人 (${post.like_count})</a>` : ''}
        ${post.repost_count ? `<a href="/posts/${id}/reposts">リポストした人 (${post.repost_count})</a>` : ''}</p></div>
      ${v.composer({ replyTo: post.id, placeholder: `@${post.username} に返信` })}
      <section class="timeline">${replies.map((r) => v.postCard(r, req.me)).join('') || '<p class="empty">返信はまだありません。</p>'}</section>`);
  });

  // いいねした人 / リポストした人
  for (const [kind, title, sql] of [
    ['likes', 'いいねした人', 'SELECT user_id FROM likes WHERE post_id = :id'],
    ['reposts', 'リポストした人', 'SELECT user_id FROM posts WHERE repost_of = :id'],
  ]) {
    app.get(`/posts/:id/${kind}`, async (req, res) => {
      const id = Number.parseInt(req.params.id, 10);
      const users = await db.all(`SELECT u.*,
          EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = u.id) AS following
        FROM users u WHERE u.is_active = 1 AND u.id IN (${sql}) ORDER BY u.username`, { me: req.me.id, id });
      render(req, res, title, `<p><a href="/posts/${id}">← 投稿に戻る</a></p><h1>${title}</h1>${v.userList(users, req.me)}`);
    });
  }

  // ---- いいね・リポスト・ブックマーク ----
  // ブラウザは押した後の状態 (on=1 / on=0) を送ってくる。それを1回の通信でまとめて反映する。
  // on が無い (JavaScript 無しのフォーム) ときは今の状態を調べて反転する。
  const TOGGLES = {
    like: {
      exists: 'SELECT 1 FROM likes WHERE user_id = :me AND post_id = :id',
      on: [
        'INSERT OR IGNORE INTO likes (user_id, post_id) SELECT :me, id FROM posts WHERE id = :id AND repost_of IS NULL',
        "INSERT INTO notifications (user_id, actor_id, type, post_id) SELECT user_id, :me, 'like', id FROM posts WHERE id = :id AND changes() > 0 AND user_id != :me",
      ],
      off: [
        'DELETE FROM likes WHERE user_id = :me AND post_id = :id',
        "DELETE FROM notifications WHERE actor_id = :me AND type = 'like' AND post_id = :id AND is_read = 0",
      ],
      count: 'SELECT COUNT(*) AS n FROM likes WHERE post_id = :id',
    },
    repost: {
      exists: 'SELECT 1 FROM posts WHERE user_id = :me AND repost_of = :id',
      on: [
        "INSERT OR IGNORE INTO posts (user_id, repost_of, body) SELECT :me, id, '' FROM posts WHERE id = :id AND repost_of IS NULL",
        "INSERT INTO notifications (user_id, actor_id, type, post_id) SELECT user_id, :me, 'repost', id FROM posts WHERE id = :id AND changes() > 0 AND user_id != :me",
      ],
      off: [
        'DELETE FROM posts WHERE user_id = :me AND repost_of = :id',
        "DELETE FROM notifications WHERE actor_id = :me AND type = 'repost' AND post_id = :id AND is_read = 0",
      ],
      count: 'SELECT COUNT(*) AS n FROM posts WHERE repost_of = :id',
    },
    bookmark: {
      exists: 'SELECT 1 FROM bookmarks WHERE user_id = :me AND post_id = :id',
      on: ['INSERT OR IGNORE INTO bookmarks (user_id, post_id) SELECT :me, id FROM posts WHERE id = :id AND repost_of IS NULL'],
      off: ['DELETE FROM bookmarks WHERE user_id = :me AND post_id = :id'],
      count: null,
    },
  };

  for (const [kind, t] of Object.entries(TOGGLES)) {
    app.post(`/posts/:id/${kind}`, async (req, res) => {
      const args = { me: req.me.id, id: Number.parseInt(req.params.id, 10) || 0 };
      let on;
      if (req.body.on === '1' || req.body.on === '0') on = req.body.on === '1';
      else on = !(await db.get(t.exists, args));
      const stmts = (on ? t.on : t.off).map((sql) => [sql, args]);
      // changes() = 直前の通知の追加件数 (SELECT では変わらない)。1 ならプッシュ通知も送る
      stmts.push(['SELECT id, user_id, body, changes() AS notified FROM posts WHERE id = :id AND repost_of IS NULL', args]);
      if (t.count) stmts.push([t.count, args]);
      const results = await db.batch(stmts);
      const found = results[(on ? t.on : t.off).length];
      if (!found.length) return notFound(req, res, '投稿');
      const post = found[0];
      if (on && kind !== 'bookmark' && post.notified > 0) {
        push.toUsers([post.user_id], messageFor(kind, req.me, { postId: post.id, body: post.body }));
      }
      const data = { on };
      if (t.count) data.count = results[results.length - 1][0].n;
      respondToggle(req, res, data, `/posts/${args.id}`);
    });
  }

  app.post('/posts/:id/delete', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await db.get('SELECT * FROM posts WHERE id = ?', [id]);
    if (!post || (post.user_id !== req.me.id && !req.me.is_admin)) return notFound(req, res, '投稿');
    await feed.deletePostTree(db, id);
    flash(res, 'ok', '投稿を削除しました。');
    res.redirect(post.reply_to ? `/posts/${post.reply_to}` : '/');
  });

  app.get('/bookmarks', async (req, res) => {
    const { posts, moreHref } = await feed.page(db, req, {
      joins: 'JOIN bookmarks bm ON bm.post_id = f.id AND bm.user_id = :me',
      where: 'AND f.repost_of IS NULL',
      cursor: 'bm.rowid',
      baseHref: '/bookmarks',
    });
    render(req, res, 'ブックマーク', `<h1>ブックマーク</h1>
      <section class="timeline">${v.postList(posts, req.me, moreHref, '☆ を押した投稿がここに並びます。')}</section>`);
  });

  // ---- 検索 (投稿の本文・ユーザー・#ハッシュタグ) ----
  app.get('/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const form = `<form method="get" action="/search" class="row-form search">
      <input name="q" value="${v.esc(q)}" placeholder="キーワード・#タグ・ユーザー名" autofocus><button>検索</button></form>`;
    if (!q) {
      const tags = await popularTags();
      return render(req, res, '検索', `${form}${tags.length ? `<section class="card"><h1>最近よく使われているタグ</h1>
        <p class="tags">${tags.map(([t, n]) => `<a href="/search?q=${encodeURIComponent(t)}">${v.esc(t)}</a> <span class="hint">${n}</span>`).join(' ')}</p></section>` : ''}`);
    }
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const users = q.startsWith('#') ? [] : await db.all(`SELECT u.*,
        EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = u.id) AS following
      FROM users u WHERE u.is_active = 1 AND (u.username LIKE :q ESCAPE '\\' OR u.display_name LIKE :q ESCAPE '\\')
      ORDER BY u.username LIMIT 10`, { me: req.me.id, q: like });
    const { posts, moreHref } = await feed.page(db, req, {
      where: "AND f.repost_of IS NULL AND p.body LIKE :q ESCAPE '\\'",
      params: { q: like },
      baseHref: `/search?q=${encodeURIComponent(q)}`,
    });
    render(req, res, `「${q}」の検索結果`, `${form}
      ${users.length ? `<h2>ユーザー</h2>${v.userList(users, req.me)}` : ''}
      <h2>投稿</h2><section class="timeline">${v.postList(posts, req.me, moreHref, '見つかりませんでした。')}</section>`);
  });

  // 直近 2 週間の投稿から多いタグ
  async function popularTags() {
    const rows = await db.all("SELECT body FROM posts WHERE repost_of IS NULL AND body LIKE '%#%' AND created_at > unixepoch() - 14 * 86400 ORDER BY id DESC LIMIT 500");
    const counts = new Map();
    for (const { body } of rows) {
      for (const m of body.matchAll(/(^|[^\w/&])(#[\p{L}\p{N}_]{1,50})/gu)) counts.set(m[2], (counts.get(m[2]) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 20);
  }

  // ---- 画像 (メンバーだけが見られる) ----
  app.get('/media/:id', async (req, res) => {
    const m = await db.get('SELECT mime, data FROM media WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!m) return res.status(404).send('Not Found');
    res.set({ 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.type(m.mime).send(Buffer.from(m.data));
  });
};
