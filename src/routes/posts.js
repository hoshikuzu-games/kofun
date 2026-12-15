// タイムライン・投稿・返信・いいね・リポスト・ブックマーク・検索・画像
const feed = require('../feed');
const { parseImages, saveMedia } = require('../media');

module.exports = (app, { db, v, flash, render, notFound, respondToggle }) => {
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
    const parent = replyTo ? await db.get('SELECT id, user_id FROM posts WHERE id = ? AND repost_of IS NULL', [replyTo]) : null;
    if (replyTo && !parent) return notFound(req, res, '返信先の投稿');

    const postId = await db.transaction(async (tx) => {
      const { lastInsertRowid: id } = await tx.run('INSERT INTO posts (user_id, reply_to, body) VALUES (?, ?, ?)', [req.me.id, replyTo, body]);
      for (const [i, img] of images.entries()) {
        const mediaId = await saveMedia(tx, req.me.id, img);
        await tx.run('INSERT INTO post_media (post_id, media_id, position) VALUES (?, ?, ?)', [id, mediaId, i]);
      }
      // 通知: 返信先の人と、@メンションされた人
      if (parent) await feed.notify(tx, { userId: parent.user_id, actorId: req.me.id, type: 'reply', postId: id });
      const names = feed.mentionedNames(body);
      if (names.length) {
        const users = await tx.all('SELECT id FROM users WHERE is_active = 1 AND lower(username) IN (SELECT value FROM json_each(?))', [JSON.stringify(names)]);
        for (const u of users) {
          if (u.id !== parent?.user_id) await feed.notify(tx, { userId: u.id, actorId: req.me.id, type: 'mention', postId: id });
        }
      }
      return id;
    });
    res.redirect(replyTo ? `/posts/${replyTo}#p${postId}` : '/');
  });

  app.get('/posts/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await feed.getPost(db, id, req.me.id);
    if (!post) return notFound(req, res, '投稿');
    const parent = post.reply_to ? await feed.getPost(db, post.reply_to, req.me.id) : null;
    const replies = await feed.getReplies(db, id, req.me.id);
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

  // ---- いいね・リポスト・ブックマーク (押すたびに ON/OFF) ----
  const originalPost = (id) => db.get('SELECT id, user_id FROM posts WHERE id = ? AND repost_of IS NULL', [id]);

  app.post('/posts/:id/like', async (req, res) => {
    const post = await originalPost(Number.parseInt(req.params.id, 10));
    if (!post) return notFound(req, res, '投稿');
    const del = await db.run('DELETE FROM likes WHERE user_id = ? AND post_id = ?', [req.me.id, post.id]);
    if (del.changes) {
      await feed.unnotify(db, { actorId: req.me.id, type: 'like', postId: post.id });
    } else {
      await db.run('INSERT OR IGNORE INTO likes (user_id, post_id) VALUES (?, ?)', [req.me.id, post.id]);
      await feed.notify(db, { userId: post.user_id, actorId: req.me.id, type: 'like', postId: post.id });
    }
    const { n } = await db.get('SELECT COUNT(*) AS n FROM likes WHERE post_id = ?', [post.id]);
    respondToggle(req, res, { on: !del.changes, count: n }, `/posts/${post.id}`);
  });

  app.post('/posts/:id/repost', async (req, res) => {
    const post = await originalPost(Number.parseInt(req.params.id, 10));
    if (!post) return notFound(req, res, '投稿');
    const del = await db.run('DELETE FROM posts WHERE user_id = ? AND repost_of = ?', [req.me.id, post.id]);
    if (del.changes) {
      await feed.unnotify(db, { actorId: req.me.id, type: 'repost', postId: post.id });
    } else {
      await db.run("INSERT OR IGNORE INTO posts (user_id, repost_of, body) VALUES (?, ?, '')", [req.me.id, post.id]);
      await feed.notify(db, { userId: post.user_id, actorId: req.me.id, type: 'repost', postId: post.id });
    }
    const { n } = await db.get('SELECT COUNT(*) AS n FROM posts WHERE repost_of = ?', [post.id]);
    respondToggle(req, res, { on: !del.changes, count: n }, `/posts/${post.id}`);
  });

  app.post('/posts/:id/bookmark', async (req, res) => {
    const post = await originalPost(Number.parseInt(req.params.id, 10));
    if (!post) return notFound(req, res, '投稿');
    const del = await db.run('DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?', [req.me.id, post.id]);
    if (!del.changes) await db.run('INSERT OR IGNORE INTO bookmarks (user_id, post_id) VALUES (?, ?)', [req.me.id, post.id]);
    respondToggle(req, res, { on: !del.changes }, `/posts/${post.id}`);
  });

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
