// 検索・トレンド・ハッシュタグのページ
const feed = require('../feed');
const { normalizeTag } = require('../tags');

module.exports = (app, { db, v, render }) => {
  const RANGES = { day: ['24時間', 86400], week: ['1週間', 7 * 86400] };

  // 話題度: いいね 1点・返信 1点・リポスト 2点
  const SCORE = `(SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id)
    + (SELECT COUNT(*) FROM posts r WHERE r.repost_of = p.id OR r.quote_of = p.id) * 2
    + (SELECT COUNT(*) FROM posts r WHERE r.reply_to = p.id)`;
  const HAS_REACTION = `AND (EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id)
    OR EXISTS (SELECT 1 FROM posts r WHERE r.repost_of = p.id OR r.reply_to = p.id OR r.quote_of = p.id))`;

  // 反応の多い投稿 (期間内の元の投稿だけ)
  const hotPosts = (me, { secs, limit, joins = '', where = '', params = {} }) =>
    db.all(feed.feedSql({
      joins,
      where: `AND f.repost_of IS NULL AND f.reply_to IS NULL AND f.created_at > unixepoch() - :secs ${HAS_REACTION} ${where}`,
      orderBy: `(${SCORE}) DESC, f.id DESC`,
      limit: `LIMIT ${limit}`,
    }), { me, secs, ...params });

  // トレンドのタグ: 投稿した「人数」が多い順 (1人が連投しても上がらない)
  const trends = (secs, limit = 20) => db.all(`
    SELECT pt.tag, COUNT(*) AS posts, COUNT(DISTINCT p.user_id) AS people
    FROM post_tags pt JOIN posts p ON p.id = pt.post_id JOIN users u ON u.id = p.user_id
    WHERE p.created_at > unixepoch() - :secs AND u.is_active = 1 AND u.is_private = 0
    GROUP BY pt.tag ORDER BY people DESC, posts DESC, MAX(p.id) DESC LIMIT ${limit}`, { secs });

  const tagHref = (tag) => `/tags/${encodeURIComponent(tag)}`;
  const searchForm = (q = '') => `<form method="get" action="/search" class="row-form search">
    <input name="q" value="${v.esc(q)}" placeholder="キーワード・#タグ・ユーザー名" enterkeyhint="search"><button>検索</button></form>`;

  const trendList = (rows) => (rows.length
    ? `<ol class="trends">${rows.map((t, i) => `<li><a href="${tagHref(t.tag)}">
        <span class="rank">${i + 1}</span>
        <span class="grow"><b>#${v.esc(t.tag)}</b><span class="hint">${t.posts}件のはにわ · ${t.people}人</span></span></a></li>`).join('')}</ol>`
    : '<p class="empty">この期間にタグのついたはにわはまだありません。<br>はにわに <b>#タグ</b> をつけると、ここに並びます。</p>');

  // ---- 検索・トレンド ----
  app.get('/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);

    if (!q) {
      // トレンドは「ハッシュタグ」と「呟き (話題の投稿)」を別のタブに分ける。それぞれ 24時間 / 1週間
      const kind = req.query.trend === 'posts' ? 'posts' : 'tags';
      const range = req.query.range === 'week' ? 'week' : 'day';
      const url = (k, r) => `/search?${new URLSearchParams({ ...(k === 'posts' ? { trend: 'posts' } : {}), ...(r === 'week' ? { range: 'week' } : {}) })}`.replace(/\?$/, '');
      const kinds = v.tabs([['tags', 'ハッシュタグ', url('tags', range)], ['posts', 'はにわ', url('posts', range)]], kind);
      const ranges = v.tabs(Object.entries(RANGES).map(([k, [label]]) => [k, label, url(kind, k)]), range);
      let body;
      if (kind === 'tags') {
        body = `<div class="timeline">${trendList(await trends(RANGES[range][1]))}</div>`;
      } else {
        const hot = await hotPosts(req.me.id, { secs: RANGES[range][1], limit: 30 });
        body = `<section class="timeline">${v.postList(hot, req.me, null, 'この期間に反応のついたはにわはまだありません。')}</section>`;
      }
      return render(req, res, '検索', `${searchForm()}
        <h2>トレンド</h2>
        ${kinds}
        ${ranges}
        ${body}`);
    }

    // #タグ だけを入れたらタグのページへ
    if (/^[#＃][\p{L}\p{N}_]{1,50}$/u.test(q)) return res.redirect(tagHref(normalizeTag(q)));

    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const users = await db.all(`SELECT u.*,
        EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = u.id) AS following
      FROM users u WHERE u.is_active = 1 AND (u.username LIKE :q ESCAPE '\\' OR u.display_name LIKE :q ESCAPE '\\')
      ORDER BY u.username LIMIT 10`, { me: req.me.id, q: like });
    const { posts, moreHref } = await feed.page(db, req, {
      where: "AND f.repost_of IS NULL AND p.body LIKE :q ESCAPE '\\'",
      params: { q: like },
      baseHref: `/search?q=${encodeURIComponent(q)}`,
    });
    render(req, res, `「${q}」の検索結果`, `${searchForm(q)}
      ${users.length ? `<h2>ユーザー</h2>${v.userList(users, req.me)}` : ''}
      <h2>はにわ</h2><section class="timeline">${v.postList(posts, req.me, moreHref, '見つかりませんでした。')}</section>`);
  });

  // ---- 投稿するときのタグ候補 (JSON) ----
  app.get('/tags/suggest', async (req, res) => {
    const q = normalizeTag(String(req.query.q || '').slice(0, 50));
    const like = `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    // 鍵アカウントの投稿のタグは、候補にも出さない
    const rows = await db.all(`SELECT tag, COUNT(*) AS n FROM post_tags WHERE tag LIKE :q ESCAPE '\\'
      AND post_id IN (SELECT p.id FROM posts p JOIN users u ON u.id = p.user_id WHERE u.is_private = 0)
      GROUP BY tag ORDER BY n DESC, MAX(post_id) DESC LIMIT 6`, { q: like });
    res.set('Cache-Control', 'no-store').json(rows);
  });

  // ---- タグのページ (そのタグがついた投稿だけ) ----
  app.get('/tags/:tag', async (req, res) => {
    const tag = normalizeTag(req.params.tag).slice(0, 50);
    if (!tag) return res.redirect('/search');
    const base = tagHref(tag);
    const tab = req.query.tab === 'top' ? 'top' : 'latest';
    const joins = 'JOIN post_tags pt ON pt.post_id = f.id AND pt.tag = :tag';
    const { total, today } = await db.get(`SELECT COUNT(*) AS total,
        COALESCE(SUM(p.created_at > unixepoch() - 86400), 0) AS today
      FROM post_tags pt JOIN posts p ON p.id = pt.post_id JOIN users u ON u.id = p.user_id
      WHERE pt.tag = ? AND u.is_active = 1 AND u.is_private = 0`, [tag]);

    let posts; let moreHref = null;
    if (tab === 'top') {
      posts = await hotPosts(req.me.id, { secs: 365 * 86400, limit: 30, joins, params: { tag } });
    } else {
      ({ posts, moreHref } = await feed.page(db, req, { joins, where: 'AND f.repost_of IS NULL', params: { tag }, baseHref: base }));
    }
    render(req, res, `#${tag}`, `${searchForm()}
      <section class="card tag-head"><h1>#${v.esc(tag)}</h1>
        <p class="hint">${total}件のはにわ${today ? ` · 24時間で${today}件` : ''}</p></section>
      ${v.tabs([['latest', '最新', base], ['top', '話題', `${base}?tab=top`]], tab)}
      <section class="timeline">${v.postList(posts, req.me, moreHref, tab === 'top' ? 'まだ反応のついたはにわがありません。' : 'このタグのはにわはまだありません。')}</section>`);
  });
};
