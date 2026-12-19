// タイムライン・投稿・返信・いいね・リポスト・ブックマーク・検索・画像
const feed = require('../feed');
const { parseImages, CHUNK, MAX_VIDEO_BYTES, MAX_POSTER_BYTES, sniffVideo } = require('../media');
const { extractTags } = require('../tags');
const newyear = require('../newyear');
const milestone = require('../milestone');
const { canSee, isShareable, blockedWith } = require('../visibility');

const { messageFor } = require('../push');

module.exports = (app, { db, v, flash, render, notFound, respondToggle, push, spaces, drawing, forgetSessions, kofun }) => {
  const FOLLOWING = 'AND (f.user_id = :me OR f.user_id IN (SELECT followee_id FROM follows WHERE follower_id = :me))';

  // ホームには返信を出さない。リポストは3割ほどだけ出す (行ごとに決まっているので、ページをめくっても変わらない)
  const HOME = 'AND f.reply_to IS NULL AND (f.repost_of IS NULL OR (f.id * 7919) % 10 < 3)';

  // ライブ中のスペースがあれば、ホームの上に出す
  const liveSpaces = () => {
    const live = spaces.live().slice(0, 3);
    const draws = drawing.live().slice(0, 3);
    if (!live.length && !draws.length) return '';
    return `<div class="card live-spaces">${live.map((s) => `<a class="space-item" href="/spaces/${s.id}"><span class="live">LIVE</span>
      <span class="grow"><b>${v.esc(s.title)}</b><br><span class="hint">${v.esc(s.hostName || '')} ・ ${s.count}人が参加中</span></span></a>`).join('')}${draws.map((r) => `<a class="space-item" href="/draw/${r.id}"><span class="live draw-badge">絵チャ</span>
      <span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${v.esc(r.hostName || '')} ・ ${r.count}人が参加中</span></span></a>`).join('')}</div>`;
  };

  app.get('/milestones', async (req, res) => render(req, res, 'キリ番', await milestone.listPage(db, v, req.me, feed, canSee)));

  app.get('/', async (req, res) => {
    const tab = ['following', 'random'].includes(req.query.tab) ? req.query.tab : 'all';
    const tabs = v.tabs([['all', 'みんな', '/'], ['random', 'おすすめ', '/?tab=random'], ['following', 'フォロー中', '/?tab=following']], tab);
    const kp = req.me.kp || 0;
    const growth = require('../kofun').progress(kp);
    const homeTools = (winner, rank, led) => `
      <a class="world-art home-mound" href="/kofun">
        <strong>マイ古墳 <span>Lv. ${growth.level}</span> ${v.icon('back')}</strong>
        <progress aria-label="古墳の成長" max="1" value="${growth.ratio}"></progress>
        <small>${kp} KP　${growth.next ? '次まで ' + (growth.next - kp) + ' KP' : '最高レベル'}</small>
      </a>
      <details class="feed-extra">
        <summary>${v.icon('mound')}古墳ワールド<span>イベント・キリ番</span>${v.icon('back')}</summary>
        ${newyear.banner(v, winner, undefined, rank)}
        ${led}
      </details>
      ${tabs}
      ${liveSpaces()}`;
    const winnerP = newyear.findWinner(db);
    const ledP = milestone.ticker(db, v);
    const rankP = newyear.ranking(db, req.me.id);

    if (tab === 'random') {
      // 並びはURLの s (シャッフル番号) で決まる。戻るボタンで戻っても同じ並びになり、位置も戻せる
      const seed = Number.parseInt(req.query.s, 10);
      if (!Number.isInteger(seed) || seed < 0 || seed > 1e9) return res.redirect(`/?tab=random&s=${Math.floor(Math.random() * 1e9)}`);
      // おすすめ: 全員の元の投稿 (返信・リポストを除く) から完全ランダムに。開くたびに変わる
      const posts = await db.all(feed.feedSql({
        where: 'AND f.repost_of IS NULL AND f.reply_to IS NULL AND f.user_id != :me',
        orderBy: '((f.id * 2654435761 + :seed * 40503) % 4294967291)', limit: `LIMIT ${feed.PAGE_SIZE}`,
      }), { me: req.me.id, seed });
      return render(req, res, 'ホーム', `
        ${homeTools(await winnerP, await rankP, await ledP)}
        <section class="timeline">${v.postList(posts, req.me, null, 'まだはにわがありません。')}
        <p class="more"><a href="/?tab=random&s=${Math.floor(Math.random() * 1e9)}">もう一度シャッフル</a></p></section>`);
    }

    const [winner, rank, led, { posts, moreHref }] = await Promise.all([winnerP, rankP, ledP, feed.page(db, req, {
      where: `${HOME} ${tab === 'following' ? FOLLOWING : ''}`,
      baseHref: tab === 'following' ? '/?tab=following' : '/',
    })]);
    render(req, res, 'ホーム', `
      ${homeTools(winner, rank, led)}
      <section class="timeline">${v.postList(posts, req.me, moreHref,
        tab === 'following' ? 'フォロー中の人のはにわはまだありません。メンバー一覧からフォローしてみましょう。' : 'まだはにわがありません。')}</section>`);
  });

  app.post('/posts', async (req, res) => {
    const receivedMs = Date.now(); // 順位は、サーバーがリクエストを受け取った瞬間で決める
    const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim();
    const quoteOf = Number.parseInt(req.body.quote_of, 10) || null;
    const replyTo = quoteOf ? null : Number.parseInt(req.body.reply_to, 10) || null;
    const back = quoteOf ? `/posts/${quoteOf}/quote` : replyTo ? `/compose?reply=${replyTo}` : req.body.from === 'compose' ? '/compose' : '/';
    const { images, error } = parseImages(req.body.images);
    if (error) { flash(res, 'error', error); return res.redirect(back); }
    // 添付する動画 (先に /media/video で送ってある。自分が送った、まだどこにも付いていないもの)
    const videoId = Number.parseInt(req.body.video, 10) || null;
    const video = videoId && await db.get(`SELECT id FROM media WHERE id = ? AND user_id = ? AND mime LIKE 'video/%'
      AND NOT EXISTS (SELECT 1 FROM post_media WHERE media_id = media.id)`, [videoId, req.me.id]);
    if (videoId && !video) { flash(res, 'error', '動画を読み込めませんでした。もう一度選んでください。'); return res.redirect(back); }
    if (video && images.length) { flash(res, 'error', '動画と画像は同時に付けられません。'); return res.redirect(back); }
    if ((!body && !images.length && !video) || [...body].length > 20000) {
      flash(res, 'error', 'はにわが長すぎます (2万文字まで) (文字か画像のどちらかが必要です)。');
      return res.redirect(back);
    }
    // 荒らし対策: 同じ文章を続けて投稿することはできない
    if (body && !req.body.schedule_at && await db.get('SELECT id FROM posts WHERE user_id = ? AND body = ? AND repost_of IS NULL AND created_at > unixepoch() - 600 LIMIT 1', [req.me.id, body])) {
      flash(res, 'error', '同じ内容を続けて投稿することはできません。');
      return res.redirect(back);
    }
    // 投票 (新しい投稿だけ。2〜4個の選択肢)
    const options = [].concat(req.body.poll_opt || []).map((o) => String(o).trim().slice(0, 25)).filter(Boolean).slice(0, 4);
    const hours = [1, 24, 72, 168].includes(Number(req.body.poll_hours)) ? Number(req.body.poll_hours) : 24;
    const hasPoll = options.length > 0 && !replyTo && !quoteOf;
    if (hasPoll && (options.length < 2 || !body || images.length || video)) {
      flash(res, 'error', options.length < 2 ? '投票の選択肢は 2 つ以上必要です。' : !body ? '投票には質問の文章が必要です。' : '投票と画像は同時に付けられません。');
      return res.redirect(back);
    }
    // 予約投稿: 時刻を指定されたら、いま投稿せずに予約として預かる
    if (req.body.schedule_at) {
      const sch = require('../scheduled');
      const at = sch.parseJst(req.body.schedule_at);
      const now = Math.floor(Date.now() / 1000);
      const fail = (msg) => { flash(res, 'error', msg); return res.redirect(back); };
      if (replyTo || quoteOf || hasPoll || video) return fail('予約できるのは、文字と画像だけの新しいはにわです (返信・引用・投票・動画は予約できません)。');
      if (!at || at < now + 30) return fail('予約する日時は、いまより後にしてください。');
      if (at > now + sch.MAX_DAYS * 86400) return fail(`予約できるのは ${sch.MAX_DAYS} 日先までです。`);
      if ((await db.get('SELECT COUNT(*) AS n FROM scheduled_posts WHERE user_id = ?', [req.me.id])).n >= sch.MAX_PENDING) return fail(`予約できるのは ${sch.MAX_PENDING} 件までです。`);
      const stmts = [['INSERT INTO scheduled_posts (user_id, body, publish_at) VALUES (:me, :body, :at)', { me: req.me.id, body, at }]];
      images.forEach((img, i) => stmts.push(['INSERT INTO scheduled_media (sched_id, position, mime, data) VALUES ((SELECT MAX(id) FROM scheduled_posts WHERE user_id = :me), :i, :mime, :data)', { me: req.me.id, i, mime: img.mime, data: img.data }]));
      await db.batch(stmts);
      flash(res, 'ok', `${sch.fmtJst(at)} に投稿するよう予約しました。`);
      return res.redirect('/scheduled');
    }
    const VIS = canSee('posts.user_id', { mute: false });
    if (replyTo && !(await db.get(`SELECT 1 FROM posts WHERE id = :id AND repost_of IS NULL AND ${VIS}`, { me: req.me.id, id: replyTo }))) {
      return notFound(req, res, '返信先のはにわ');
    }

    // 引用できるのは、見える投稿で、鍵アカウントではない人 (または自分) の投稿だけ
    if (quoteOf && !(await db.get(`SELECT 1 FROM posts JOIN users u ON u.id = posts.user_id
        WHERE posts.id = :id AND posts.repost_of IS NULL AND u.is_active = 1 AND ${VIS} AND ${isShareable('posts.user_id')}`, { me: req.me.id, id: quoteOf }))) {
      return notFound(req, res, '引用するはにわ');
    }

    // 投稿・画像・通知を1回の通信でまとめて保存する
    const a = { me: req.me.id, reply: replyTo, quote: quoteOf, ms: receivedMs, sec: Math.floor(receivedMs / 1000), body, names: JSON.stringify(feed.mentionedNames(body)) };
    const NEW = '(SELECT MAX(id) FROM posts WHERE user_id = :me)'; // 今作った投稿 (トランザクション内なので確実)
    const stmts = [['INSERT INTO posts (user_id, reply_to, quote_of, body, created_at, created_ms) VALUES (:me, :reply, :quote, :body, :sec, :ms)', a]];
    images.forEach((img, i) => {
      stmts.push(['INSERT INTO media (user_id, mime, data) VALUES (:me, :mime, :data)', { me: a.me, mime: img.mime, data: img.data }]);
      stmts.push([`INSERT INTO post_media (post_id, media_id, position) VALUES (${NEW}, last_insert_rowid(), :i)`, { me: a.me, i }]);
    });
    if (video) stmts.push([`INSERT INTO post_media (post_id, media_id, position) VALUES (${NEW}, :vid, 0)`, { me: a.me, vid: video.id }]);
    if (hasPoll) {
      stmts.push([`INSERT INTO polls (post_id, ends_at) VALUES (${NEW}, :ends)`, { me: a.me, ends: a.sec + hours * 3600 }]);
      options.forEach((label, i) => stmts.push([`INSERT INTO poll_options (post_id, position, label) VALUES (${NEW}, :i, :label)`, { me: a.me, i, label }]));
    }
    for (const tag of extractTags(body)) {
      stmts.push([`INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (${NEW}, :tag)`, { me: a.me, tag }]);
    }
    // 通知: 返信先の人と、@メンションされた人 (返信先の人には二重に送らない)
    stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
      SELECT user_id, :me, 'reply', ${NEW} FROM posts WHERE id = :reply AND user_id != :me`, a]);
    stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
      SELECT user_id, :me, 'quote', ${NEW} FROM posts WHERE id = :quote AND user_id != :me`, a]);
    stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
      SELECT id, :me, 'mention', ${NEW} FROM users
      WHERE is_active = 1 AND id != :me AND lower(username) IN (SELECT value FROM json_each(:names))
        AND id IS NOT (SELECT user_id FROM posts WHERE id = COALESCE(:reply, :quote))`, a]);
    // ベルをつけてくれた人 (フォロー中の人だけ) に、新しい投稿を知らせる。返信は対象外。すでに通知した人には重ねて送らない
    if (!replyTo) {
      stmts.push([`INSERT INTO notifications (user_id, actor_id, type, post_id)
        SELECT al.user_id, :me, 'post', ${NEW} FROM post_alerts al
        JOIN follows f ON f.follower_id = al.user_id AND f.followee_id = :me
        JOIN users u ON u.id = al.user_id AND u.is_active = 1
        WHERE al.target_id = :me
          AND al.user_id NOT IN (SELECT user_id FROM notifications WHERE actor_id = :me AND post_id = ${NEW})`, a]);
    }
    stmts.push([`SELECT ${NEW} AS id`, a]);
    stmts.push([`SELECT user_id, type FROM notifications WHERE actor_id = :me AND post_id = ${NEW}`, a]);
    const results = await db.batch(stmts);
    const postId = results[results.length - 2][0].id;
    kofun.award(req.me.id, 'post').catch(() => {}); // 古墳ポイント
    milestone.check(db).catch(() => {}); // キリ番
    for (const n of results[results.length - 1]) {
      push.toUsers([n.user_id], messageFor(n.type, req.me, { postId: replyTo && n.type === 'reply' ? replyTo : postId, body: req.me.is_private ? '' : body })); // 鍵アカウントの投稿は、通知に本文を出さない
    }
    res.redirect(replyTo ? `/posts/${replyTo}#p${postId}` : '/');
  });

  app.get('/posts/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    // 投稿と返信は同時に取る (返信先の投稿だけ、投稿が分かってから)
    const [post, replies] = await Promise.all([feed.getPost(db, id, req.me.id), feed.getReplies(db, id, req.me.id)]);
    if (!post) {
      // 書いた人にブロックされているなら、見つからないのではなく「ブロックされています」と出す
      const b = await db.get(`SELECT u.username FROM posts p JOIN users u ON u.id = p.user_id JOIN blocks k ON k.blocker_id = p.user_id AND k.blocked_id = :me
        WHERE p.id = :id`, { me: req.me.id, id });
      if (b) return render(req, res, 'ブロックされています', `<section class="card narrow"><h1>ブロックされています</h1><p class="empty">@${v.esc(b.username)} さんにブロックされているため、このはにわは見られません。</p></section>`, 403);
      return notFound(req, res, 'はにわ');
    }
    const parent = post.reply_to ? await feed.getPost(db, post.reply_to, req.me.id) : null;
    render(req, res, 'はにわ', `
      ${parent ? `<div class="parent">${v.postCard(parent, req.me)}</div>` : ''}
      <div class="focus">${v.postCard(post, req.me, { linkThread: false })}
        <p class="hint who">${post.like_count ? `<a href="/posts/${id}/likes">いいねした人 (${post.like_count})</a>` : ''}
        ${post.repost_count ? `<a href="/posts/${id}/reposts">並べた人 (${post.repost_count})</a>` : ''}
        ${post.quote_count ? `<a href="/posts/${id}/quotes">引用 (${post.quote_count})</a>` : ''}</p></div>
      <section class="timeline">${replies.map((r) => v.postCard(r, req.me)).join('') || '<p class="empty">返信はまだありません。</p>'}</section>`);
  });

  // 投票する。1人1票・自分の投稿には投票できない・締め切り後は不可
  // 管理者だけ: だれがどれに投票したか (投票の「○票」を長押しで開く)
  app.get('/posts/:id/voters', async (req, res) => {
    if (!req.me?.is_admin) return res.status(404).send('Not Found');
    const id = Number.parseInt(req.params.id, 10);
    const opts = await db.all('SELECT id, label FROM poll_options WHERE post_id = ? ORDER BY position', [id]);
    if (!opts.length) return res.status(404).send('Not Found');
    const votes = await db.all('SELECT o.id AS oid, u.username, u.display_name FROM poll_votes pv JOIN poll_options o ON o.id = pv.option_id JOIN users u ON u.id = pv.user_id WHERE pv.post_id = ? ORDER BY pv.rowid', [id]);
    res.type('html').send(opts.map((o) => { const vs = votes.filter((x) => x.oid === o.id); return `<p><b>${v.esc(o.label)}</b> <span class="hint">${vs.length}票</span></p>${vs.length ? `<ul class="user-list">${vs.map((x) => `<li><a href="/u/${v.esc(x.username)}">${v.esc(x.display_name)} <span class="hint">@${v.esc(x.username)}</span></a></li>`).join('')}</ul>` : ''}`; }).join(''));
  });

  app.post('/posts/:id/vote', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await feed.getPost(db, id, req.me.id);
    if (!post || !post.poll_json) return notFound(req, res, '投票');
    const poll = JSON.parse(post.poll_json);
    const option = Number.parseInt(req.body.option, 10);
    if (poll.ends > Math.floor(Date.now() / 1000) && post.user_id !== req.me.id && !poll.mine && poll.opts.some((o) => o.id === option)) {
      await db.run('INSERT OR IGNORE INTO poll_votes (post_id, user_id, option_id) VALUES (?, ?, ?)', [id, req.me.id, option]);
    }
    if (req.get('x-requested-with') === 'fetch') {
      const fresh = await feed.getPost(db, id, req.me.id);
      return res.json({ html: v.pollBlock(fresh, req.me) });
    }
    res.redirect(`/posts/${id}`);
  });

  // 投稿画面 (ホームとは別のページ)
  app.get('/compose', async (req, res) => {
    const replyId = Number.parseInt(req.query.reply, 10);
    if (!replyId) {
      // 他のアプリの「共有」から来たとき (title / text / url) は、その内容を入力欄に入れておく
      const q = (k) => (typeof req.query[k] === 'string' ? req.query[k].trim() : '');
      const text = q('text'); const url = q('url'); const title = q('title');
      const parts = [text || title, url && !text.includes(url) ? url : ''].filter(Boolean);
      const shared = [...parts.join('\n')].slice(0, 20000).join('');
      return render(req, res, 'はにわ', v.composeScreen(req.me, null, shared));
    }
    const post = await feed.getPost(db, replyId, req.me.id);
    if (!post) return notFound(req, res, '返信先のはにわ');
    render(req, res, '返信', v.composeScreen(req.me, post));
  });

  // 引用投稿の作成画面
  app.get('/posts/:id/quote', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await feed.getPost(db, id, req.me.id);
    if (!post || post.reposted_by_username || (post.is_private && post.user_id !== req.me.id)) return notFound(req, res, 'はにわ');
    render(req, res, '引用', `<p><a href="/posts/${id}">← 戻る</a></p><h1>引用してはにわる</h1>
      ${v.composer({ quoteOf: id, placeholder: 'コメントを追加' })}
      ${v.quoteEmbed({ quote_of: id, quote_username: post.username, quote_display_name: post.display_name,
        quote_avatar_media_id: post.avatar_media_id, quote_verified: post.verified, quote_body: post.body,
        quote_created_at: post.created_at, quote_media_id: (String(post.media_ids || '').split(',')[0] || '').endsWith('v') ? null : String(post.media_ids || '').split(',')[0] || null })}`);
  });

  // この投稿を引用した投稿
  app.get('/posts/:id/quotes', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const { posts, moreHref } = await feed.page(db, req, {
      where: 'AND f.repost_of IS NULL AND f.quote_of = :id', params: { id }, baseHref: `/posts/${id}/quotes`,
    });
    render(req, res, '引用', `<p><a href="/posts/${id}">← はにわに戻る</a></p><h1>引用したはにわ</h1>
      <section class="timeline">${v.postList(posts, req.me, moreHref, 'まだ引用はありません。')}</section>`);
  });

  // いいねした人 / リポストした人
  for (const [kind, title, sql] of [
    ['likes', 'いいねした人', 'SELECT user_id FROM likes WHERE post_id = :id'],
    ['reposts', '並べた人', 'SELECT user_id FROM posts WHERE repost_of = :id'],
  ]) {
    app.get(`/posts/:id/${kind}`, async (req, res) => {
      const id = Number.parseInt(req.params.id, 10);
      if (!(await feed.getPost(db, id, req.me.id))) return notFound(req, res, 'はにわ'); // 見えない投稿の「いいねした人」も見せない
      const users = await db.all(`SELECT u.*,
          EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = u.id) AS following,
          EXISTS (SELECT 1 FROM follow_requests WHERE requester_id = :me AND target_id = u.id) AS requested
        FROM users u WHERE u.is_active = 1 AND u.id IN (${sql}) AND NOT ${blockedWith('u.id')} ORDER BY u.username`, { me: req.me.id, id });
      if (req.query.sheet) return res.type('html').send(require('../skin').localize(v.userList(users, req.me), Number(req.me.helsinki) === 2)); // 長押しで開くシート用 (一覧だけ)
      render(req, res, title, `<p><a href="/posts/${id}">← はにわに戻る</a></p><h1>${title}</h1>${v.userList(users, req.me)}`);
    });
  }

  // ---- いいね・リポスト・ブックマーク ----
  // ブラウザは押した後の状態 (on=1 / on=0) を送ってくる。それを1回の通信でまとめて反映する。
  // on が無い (JavaScript 無しのフォーム) ときは今の状態を調べて反転する。
  const TOGGLES = {
    like: {
      exists: 'SELECT 1 FROM likes WHERE user_id = :me AND post_id = :id',
      on: [
        `INSERT OR IGNORE INTO likes (user_id, post_id) SELECT :me, id FROM posts WHERE id = :id AND repost_of IS NULL AND ${canSee('posts.user_id', { mute: false })}`,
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
        `INSERT OR IGNORE INTO posts (user_id, repost_of, body) SELECT :me, id, '' FROM posts WHERE id = :id AND repost_of IS NULL
          AND ${canSee('posts.user_id', { mute: false })} AND ${isShareable('posts.user_id')}`,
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
      on: [`INSERT OR IGNORE INTO bookmarks (user_id, post_id) SELECT :me, id FROM posts WHERE id = :id AND repost_of IS NULL AND ${canSee('posts.user_id', { mute: false })}`],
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
      stmts.push([`SELECT id, user_id, body, changes() AS notified FROM posts WHERE id = :id AND repost_of IS NULL AND ${canSee('posts.user_id', { mute: false })}`, args]);
      if (t.count) stmts.push([t.count, args]);
      const results = await db.batch(stmts);
      const found = results[(on ? t.on : t.off).length];
      if (!found.length) return notFound(req, res, 'はにわ');
      const post = found[0];
      if (on && kind === 'like' && post.user_id !== req.me.id) kofun.award(post.user_id, 'react').catch(() => {});
      if (on && kind !== 'bookmark' && post.notified > 0) {
        push.toUsers([post.user_id], messageFor(kind, req.me, { postId: post.id, body: post.body }));
      }
      const data = { on };
      if (t.count) data.count = results[results.length - 1][0].n;
      respondToggle(req, res, data, `/posts/${args.id}`);
    });
  }

  // ---- 絵文字リアクション ----
  // 絵文字1つだけ (肌の色・家族・国旗・数字のキーキャップもOK)。ほかの文字は受け付けない
  const EMOJI_RE = /^(?:\p{Regional_Indicator}{2}|(?:\p{Extended_Pictographic}|[#*0-9]\uFE0F?\u20E3)(?:\uFE0F|\p{Emoji_Modifier})?[\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)$/u;
  const MAX_MINE = 10; const MAX_KINDS = 30;
  const reactionsFor = async (ids, me) => {
    const out = Object.fromEntries(ids.map((i) => [i, []]));
    if (!ids.length) return out;
    const args = { me }; const ph = ids.map((id, i) => { args[`i${i}`] = id; return `:i${i}`; });
    const rows = await db.all(`SELECT r.post_id, r.emoji, COUNT(*) AS n, MAX(r.user_id = :me) AS mine, MIN(r.rowid) AS ord
      FROM reactions r JOIN posts p ON p.id = r.post_id
      WHERE r.post_id IN (${ph.join(',')}) AND ${canSee('p.user_id', { mute: false })}
      GROUP BY r.post_id, r.emoji ORDER BY ord`, args);
    for (const r of rows) out[r.post_id].push({ e: r.emoji, n: r.n, mine: !!r.mine });
    return out;
  };
  app.get('/reactions', async (req, res) => {
    const ids = [...new Set(String(req.query.ids || '').split(',').map((x) => Number.parseInt(x, 10)).filter((x) => x > 0))].slice(0, 60);
    res.set('Cache-Control', 'private, no-store').json({ ok: true, map: await reactionsFor(ids, req.me.id) });
  });
  // 長押しで「誰がつけたか」を見る (投稿が見えない・ブロック関係の人は出さない)
  app.get('/posts/:id/reactors', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const emoji = String(req.query.emoji || '');
    res.set('Cache-Control', 'private, no-store');
    if (!(id > 0) || !emoji) return res.status(400).json({ ok: false });
    const post = await db.get(`SELECT p.id FROM posts p WHERE p.id = :id AND ${canSee('p.user_id', { mute: false })}`, { id, me: req.me.id });
    if (!post) return res.status(404).json({ ok: false });
    const users = await db.all(`SELECT u.username, u.display_name, u.avatar_media_id FROM reactions r JOIN users u ON u.id = r.user_id
      WHERE r.post_id = :id AND r.emoji = :emoji AND ${canSee('r.user_id', { mute: false })} ORDER BY r.rowid LIMIT 200`, { id, emoji, me: req.me.id });
    res.json({ ok: true, users });
  });
  app.post('/posts/:id/react', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10) || 0; const emoji = String(req.body?.emoji || '');
    if (!emoji || emoji.length > 24 || !EMOJI_RE.test(emoji)) return res.status(400).json({ ok: false, error: '絵文字を1つだけ選んでください。' });
    const post = await db.get(`SELECT id FROM posts WHERE id = :id AND repost_of IS NULL AND ${canSee('posts.user_id', { mute: false })}`, { id, me: req.me.id });
    if (!post) return res.status(404).json({ ok: false, error: 'はにわが見つかりません。' });
    const mine = await db.get('SELECT 1 AS x FROM reactions WHERE post_id = ? AND user_id = ? AND emoji = ?', [id, req.me.id, emoji]);
    if (mine) await db.run('DELETE FROM reactions WHERE post_id = ? AND user_id = ? AND emoji = ?', [id, req.me.id, emoji]);
    else {
      if ((await db.get('SELECT COUNT(*) AS n FROM reactions WHERE post_id = ? AND user_id = ?', [id, req.me.id])).n >= MAX_MINE) return res.status(400).json({ ok: false, error: `1つのはにわにつけられるのは ${MAX_MINE} 個までです。` });
      const known = await db.get('SELECT 1 AS x FROM reactions WHERE post_id = ? AND emoji = ? LIMIT 1', [id, emoji]);
      if (!known && (await db.get('SELECT COUNT(DISTINCT emoji) AS n FROM reactions WHERE post_id = ?', [id])).n >= MAX_KINDS) return res.status(400).json({ ok: false, error: `このはにわには、これ以上ちがう絵文字を増やせません (${MAX_KINDS} 種類まで)。` });
      await db.run('INSERT OR IGNORE INTO reactions (post_id, user_id, emoji) VALUES (?, ?, ?)', [id, req.me.id, emoji]);
      const au = await db.get('SELECT user_id FROM posts WHERE id = ?', [id]); if (au && au.user_id !== req.me.id) kofun.award(au.user_id, 'react').catch(() => {});
    }
    res.json({ ok: true, list: (await reactionsFor([id], req.me.id))[id] });
  });

  // ---- 編集 (投稿から1時間以内だけ。本文の文字だけ) ----
  const EDIT_SECONDS = 3600;
  const editable = async (req) => {
    const post = await db.get('SELECT * FROM posts WHERE id = ? AND user_id = ? AND repost_of IS NULL', [Number.parseInt(req.params.id, 10) || 0, req.me.id]);
    return post || null;
  };
  app.get('/posts/:id/edit', async (req, res) => {
    const post = await editable(req);
    if (!post) return notFound(req, res, 'はにわ');
    const left = post.created_at + EDIT_SECONDS - Math.floor(Date.now() / 1000);
    if (left <= 0) { flash(res, 'error', '編集できるのは、投稿から1時間以内です。'); return res.redirect(`/posts/${post.id}`); }
    render(req, res, 'はにわを編集', `<section class="card narrow"><h1>はにわを編集</h1>
      <form method="post" action="/posts/${post.id}/edit" class="stack">
        <textarea name="body" rows="6" required autofocus>${v.esc(post.body)}</textarea>
        <p class="hint">投稿から1時間以内だけ編集できます (あと約${Math.max(1, Math.ceil(left / 60))}分)。編集すると「編集済み」と表示されます。画像・動画・投票は変えられません。</p>
        <div class="row"><a href="/posts/${post.id}">キャンセル</a><button>保存</button></div>
      </form></section>`);
  });
  // 翻訳: 読む人の言語に訳して返す (見られる投稿だけ。一度訳したものは保存してある)
  app.post('/posts/:id/translate', async (req, res) => {
    const tr = require('../translate');
    const post = await feed.getPost(db, Number.parseInt(req.params.id, 10) || 0, req.me.id);
    if (!post || !post.body) {
      console.warn('translate: not found', req.params.id, 'me', req.me.id, post ? 'no body' : 'no post');
      return res.status(404).json({ error: 'この投稿は翻訳できません。' });
    }
    const to = tr.readerLang(req);
    const guess = tr.guessLang(post.body);
    if (!guess) return res.status(400).json({ error: '翻訳する文章がありません。' });
    if (guess === to) return res.status(400).json({ error: `この投稿は、もう${tr.nameOf(to)}です。` });
    try {
      const r = await tr.translatePost(db, post, to);
      if (r.from === to) return res.status(400).json({ error: `この投稿は、もう${tr.nameOf(to)}です。` });
      res.json({ html: v.renderBody(r.text), from: r.from ? tr.nameOf(r.from) : '', to: tr.nameOf(to) });
    } catch (e) {
      // サーバーで訳せない (無料の回数切れ・通信の失敗) ときは、見ている人の端末から直接訳してもらう
      if (!(e instanceof tr.QuotaError)) console.error('translate', e.message);
      res.json({ fallback: true, text: post.body, src: guess, to, toName: tr.nameOf(to), names: { ja: '日本語', en: '英語', ko: '韓国語', 'zh-CN': '中国語', zh: '中国語', ru: 'ロシア語', th: 'タイ語', ar: 'アラビア語', fr: 'フランス語', de: 'ドイツ語', es: 'スペイン語', it: 'イタリア語', pt: 'ポルトガル語', vi: 'ベトナム語', id: 'インドネシア語' } });
    }
  });

  app.post('/posts/:id/edit', async (req, res) => {
    const post = await editable(req);
    if (!post) return notFound(req, res, 'はにわ');
    const back = `/posts/${post.id}/edit`;
    if (Math.floor(Date.now() / 1000) - post.created_at >= EDIT_SECONDS) { flash(res, 'error', '編集できるのは、投稿から1時間以内です。'); return res.redirect(`/posts/${post.id}`); }
    const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim();
    const hasMedia = await db.get('SELECT 1 FROM post_media WHERE post_id = ?', [post.id]);
    if ((!body && !hasMedia) || [...body].length > 20000) { flash(res, 'error', 'はにわが長すぎます (2万文字まで) (文字か画像のどちらかが必要です)。'); return res.redirect(back); }
    if (body === post.body) return res.redirect(`/posts/${post.id}`);
    const stmts = [
      ['UPDATE posts SET body = :body, edited_at = unixepoch(), orig_body = COALESCE(orig_body, body) WHERE id = :id', { body, id: post.id }],
      ['DELETE FROM post_tags WHERE post_id = ?', [post.id]],
      ...extractTags(body).map((tag) => ['INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (:id, :tag)', { id: post.id, tag }]),
    ];
    await db.batch(stmts);
    flash(res, 'ok', 'はにわを編集しました。');
    res.redirect(`/posts/${post.id}`);
  });

  app.post('/posts/:id/pin', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await db.get('SELECT id, user_id, reply_to, repost_of FROM posts WHERE id = ?', [id]);
    if (!post || post.user_id !== req.me.id || post.reply_to || post.repost_of) return notFound(req, res, 'はにわ');
    const pinned = req.me.pinned_post_id === id;
    await db.run('UPDATE users SET pinned_post_id = ? WHERE id = ?', [pinned ? null : id, req.me.id]);
    forgetSessions();
    flash(res, 'ok', pinned ? '固定を外しました。' : 'プロフィールに固定しました。');
    res.redirect(`/u/${encodeURIComponent(req.me.username)}`);
  });

  app.post('/posts/:id/delete', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const post = await db.get('SELECT * FROM posts WHERE id = ?', [id]);
    if (!post || (post.user_id !== req.me.id && !req.me.is_admin)) return notFound(req, res, 'はにわ');
    await feed.deletePostTree(db, id);
    flash(res, 'ok', 'はにわを削除しました。');
    res.redirect(post.reply_to ? `/posts/${post.reply_to}` : '/');
  });

  app.get('/bookmarks', async (req, res) => {
    const folders = await db.all(`SELECT f.id, f.name, (SELECT COUNT(*) FROM bookmarks b WHERE b.folder_id = f.id AND b.user_id = f.user_id) AS n
      FROM bookmark_folders f WHERE f.user_id = ? ORDER BY f.id`, [req.me.id]);
    const q = String(req.query.folder || '');
    const cur = q === 'none' ? folders.find(() => false) : folders.find((f) => String(f.id) === q);
    const which = q === 'none' ? 'none' : cur ? String(cur.id) : 'all';
    const { posts, moreHref } = await feed.page(db, req, {
      joins: 'JOIN bookmarks bm ON bm.post_id = f.id AND bm.user_id = :me',
      where: `AND f.repost_of IS NULL${which === 'none' ? ' AND bm.folder_id IS NULL' : cur ? ' AND bm.folder_id = :folder' : ''}`,
      params: cur ? { folder: cur.id } : {},
      cursor: 'bm.rowid',
      baseHref: which === 'all' ? '/bookmarks' : `/bookmarks?folder=${which}`,
    });
    const chip = (key, label) => `<a href="${key === 'all' ? '/bookmarks' : `/bookmarks?folder=${key}`}" class="chip${which === key ? ' on' : ''}">${v.esc(label)}</a>`;
    render(req, res, 'ブックマーク', `<h1>ブックマーク</h1>
      <nav class="chips" aria-label="フォルダ">${chip('all', 'すべて')}${chip('none', '未分類')}${folders.map((f) => chip(String(f.id), `${f.name} (${f.n})`)).join('')}
        <a href="/bookmarks/folders" class="chip chip-edit">${v.icon('folder')}フォルダを管理</a></nav>
      <section class="timeline">${v.postList(posts, req.me, moreHref, which === 'all' ? 'ブックマークを押したはにわがここに並びます。' : 'このフォルダにはまだありません。はにわの「…」→「ブックマークのフォルダ」で入れられます。')}</section>`);
  });

  // ---- 画像 (メンバーだけが見られる) ----
  // 動画のアップロード: 2MBずつ /media/video/<upload>/<番号> に送り、最後に /finish で1本にまとめる
  const UPLOAD_RE = /^[a-f0-9-]{36}$/;
  const MAX_CHUNKS = Math.ceil(MAX_VIDEO_BYTES / CHUNK);
  app.post('/media/video/:upload/finish', async (req, res) => {
    const { upload } = req.params; const n = Number.parseInt(req.query.n, 10);
    if (!UPLOAD_RE.test(upload) || !(n >= 1 && n <= MAX_CHUNKS)) return res.status(400).json({ ok: false, error: '動画の送り方が正しくありません。' });
    const rows = await db.all('SELECT idx, user_id, length(data) AS len, media_id FROM media_chunks WHERE upload = ? ORDER BY idx', [upload]);
    if (rows.length !== n || rows.some((r, i) => r.idx !== i || r.user_id !== req.me.id || r.media_id)
      || rows.slice(0, -1).some((r) => r.len !== CHUNK) || rows[n - 1].len > CHUNK) {
      return res.status(400).json({ ok: false, error: '動画が最後まで届きませんでした。もう一度送ってください。' });
    }
    const size = rows.reduce((t, r) => t + r.len, 0);
    if (size > MAX_VIDEO_BYTES) return res.status(413).json({ ok: false, error: `動画は ${MAX_VIDEO_BYTES / 1024 / 1024}MB までです。` });
    const first = await db.get('SELECT substr(data, 1, 16) AS head FROM media_chunks WHERE upload = ? AND idx = 0', [upload]);
    const mime = sniffVideo(Buffer.from(first.head));
    if (!mime) return res.status(400).json({ ok: false, error: '動画を読み込めませんでした (MP4 / MOV / WebM)。' });
    const id = await db.transaction(async (tx) => {
      const { lastInsertRowid } = await tx.run('INSERT INTO media (user_id, mime, data, size) VALUES (?, ?, ?, ?)', [req.me.id, mime, Buffer.alloc(0), size]);
      await tx.run('UPDATE media_chunks SET media_id = ? WHERE upload = ?', [lastInsertRowid, upload]);
      return Number(lastInsertRowid);
    });
    res.json({ ok: true, id });
  });

  app.post('/media/video/:upload/:idx', async (req, res) => {
    const { upload } = req.params; const idx = Number.parseInt(req.params.idx, 10);
    const data = Buffer.isBuffer(req.body) ? req.body : null;
    if (!UPLOAD_RE.test(upload) || !(idx >= 0 && idx < MAX_CHUNKS) || !data || !data.length) return res.status(400).json({ ok: false, error: '動画の送り方が正しくありません。' });
    if (data.length > CHUNK) return res.status(413).json({ ok: false, error: '1回に送れる大きさを超えています。' });
    const head = await db.get('SELECT user_id, media_id FROM media_chunks WHERE upload = ? AND idx = 0', [upload]);
    if (idx === 0) {
      if (!sniffVideo(data)) return res.status(400).json({ ok: false, error: '動画を読み込めませんでした (MP4 / MOV / WebM)。' });
      if (!head) { // 新しい動画を送りはじめるときだけ、送りすぎを調べる
        const { n } = await db.get('SELECT COUNT(DISTINCT upload) AS n FROM media_chunks WHERE user_id = ? AND created_at > unixepoch() - 3600', [req.me.id]);
        if (n >= 10) return res.status(429).json({ ok: false, error: '短い時間にたくさん送りすぎです。しばらくしてからにしてください。' });
      }
    } else if (!head) return res.status(400).json({ ok: false, error: '動画の最初の部分がまだ届いていません。' });
    if (head && (head.user_id !== req.me.id || head.media_id)) return res.status(403).json({ ok: false, error: 'この動画には送れません。' });
    await db.run('INSERT OR REPLACE INTO media_chunks (upload, idx, user_id, data) VALUES (?, ?, ?, ?)', [upload, idx, req.me.id, data]);
    res.json({ ok: true });
  });

  // 見てよい人にだけ返す条件 (鍵アカウントの投稿、DMの画像・動画)。動画は、投稿に付いたもの(か、送った本人)だけ
  const ACCESS_SQL = `AND (mime NOT LIKE 'video/%' OR user_id = :me OR EXISTS (SELECT 1 FROM post_media WHERE media_id = media.id))
        AND NOT EXISTS (SELECT 1 FROM message_media mm JOIN messages ms ON ms.id = mm.message_id WHERE mm.media_id = media.id AND ms.sender_id != :me AND ms.recipient_id != :me)
        AND NOT EXISTS (
        SELECT 1 FROM post_media pm JOIN posts p ON p.id = pm.post_id
        WHERE pm.media_id = media.id AND NOT ${canSee('p.user_id', { mute: false })})`;
  // 動画の表紙 (JPEG)。送った本人が、動画を送り終えたあとに1回だけ付ける
  app.post('/m/:id/poster', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10) || 0; const data = Buffer.isBuffer(req.body) ? req.body : null;
    if (!data || !data.length || data.length > MAX_POSTER_BYTES || data[0] !== 0xff || data[1] !== 0xd8) return res.status(400).json({ ok: false, error: '表紙を読み込めませんでした。' });
    const r = await db.run("UPDATE media SET poster = ? WHERE id = ? AND user_id = ? AND mime LIKE 'video/%' AND poster IS NULL", [data, id, req.me.id]);
    res.json({ ok: r.changes > 0 });
  });
  const PLACEHOLDER = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#2b2b2b"/><circle cx="8" cy="4.5" r="2" fill="#ffffff" fill-opacity=".85"/><path d="M7.4 3.6v1.8l1.6-.9z" fill="#2b2b2b"/></svg>');
  app.get('/m/:id/poster', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10) || 0;
    const m = await db.get(`SELECT poster FROM media WHERE id = :id AND mime LIKE 'video/%' ${ACCESS_SQL}`, { id, me: req.me.id });
    if (!m) return res.status(404).send('Not Found');
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    if (!m.poster) return res.set('Cache-Control', 'private, no-cache').type('image/svg+xml').send(PLACEHOLDER); // 表紙がない(古い)動画は、再生ボタンだけの絵
    const etag = `"p${id}-${m.poster.byteLength}"`;
    res.set({ 'Cache-Control': 'private, no-cache', ETag: etag });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.type('image/jpeg').send(Buffer.from(m.poster));
  });
  // 画像の番号は、消したあとに別の人の画像で使い回されることがある。
  // 古い /media/ は1年キャッシュされて別人の画像が出てしまうので、新しい /m/ では、毎回「変わっていないか」確認する(ETag)
  app.get(['/media/:id', '/m/:id'], async (req, res) => {
    // 鍵アカウントの投稿の画像などは、見られる人だけに返す (アイコンは誰でも)
    const m = await db.get(`SELECT mime, CASE WHEN mime LIKE 'video/%' THEN NULL ELSE data END AS data, COALESCE(size, length(data)) AS size, size IS NOT NULL AS chunked FROM media WHERE id = :id ${ACCESS_SQL}`,
    { id: Number.parseInt(req.params.id, 10) || 0, me: req.me.id });
    if (!m) return res.status(404).send('Not Found');
    const meta = await db.get('SELECT user_id, created_at FROM media WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    const etag = `"${req.params.id}-${meta.user_id}-${meta.created_at}-${m.size}"`;
    const fresh = req.path.startsWith('/m/');
    res.set({ 'Cache-Control': fresh ? 'private, no-cache' : 'private, no-store', ETag: etag, 'Content-Security-Policy': "default-src 'none'; sandbox" });
    if (fresh && req.headers['if-none-match'] === etag) return res.status(304).end();
    if (m.mime.startsWith('video/')) { // Safari などは動画を部分ごとに (Range) 要求する
      const id = Number.parseInt(req.params.id, 10);
      res.set('Accept-Ranges', 'bytes');
      const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      let start = 0; let end = m.size - 1; let partial = false;
      if (rg && (rg[1] || rg[2])) {
        if (rg[1]) { start = Number(rg[1]); if (rg[2]) end = Math.min(Number(rg[2]), end); } else { start = Math.max(0, m.size - Number(rg[2])); }
        if (start > end || start >= m.size) return res.status(416).set('Content-Range', `bytes */${m.size}`).end();
        partial = true;
      }
      res.status(partial ? 206 : 200).type(m.mime).set('Content-Length', String(end - start + 1));
      if (partial) res.set('Content-Range', `bytes ${start}-${end}/${m.size}`);
      if (!m.chunked) { // 1つにまとめて保存してある古い動画
        const one = await db.get('SELECT substr(data, ?, ?) AS d FROM media WHERE id = ?', [start + 1, end - start + 1, id]);
        return res.send(Buffer.from(one.d));
      }
      for (let i = Math.floor(start / CHUNK); i <= Math.floor(end / CHUNK); i++) { // 必要なかたまりだけ読んで順に返す
        const row = await db.get('SELECT data FROM media_chunks WHERE media_id = ? AND idx = ?', [id, i]);
        if (!row) { res.destroy(); return; }
        const buf = Buffer.from(row.data);
        const from = Math.max(start - i * CHUNK, 0); const to = Math.min(end - i * CHUNK + 1, buf.length);
        if (!res.write(buf.subarray(from, to))) await new Promise((ok) => res.once('drain', ok));
      }
      return res.end();
    }
    res.type(m.mime).send(Buffer.from(m.data));
  });
};
