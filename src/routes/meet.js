// スワイプ交流: 参加している人どうしで「いいね」を送り合って、おたがいにいいねしたらマッチ(メッセージが送れる)
const { messageFor } = require('../push');
const { blockedWith, mutedBy } = require('../visibility');

module.exports = (app, { db, v, flash, render, push }) => {
  const joined = async (uid) => !!(await db.get('SELECT 1 FROM users WHERE id = ? AND swipe_on = 1', [uid]));
  app.get('/meet', async (req, res) => {
    const on = await joined(req.me.id);
    const n = (await db.get('SELECT COUNT(*) AS n FROM swipes a JOIN swipes b ON b.user_id = a.target_id AND b.target_id = a.user_id AND b.liked = 1 WHERE a.user_id = ? AND a.liked = 1', [req.me.id])).n;
    render(req, res, 'スワイプ交流', `
      <section class="card narrow meet-wrap">
        <h1>スワイプ交流</h1>
        ${on ? `
          <p class="hint">右にスワイプ(またはハート)で「いいね」、左にスワイプ(または×)で「パス」。おたがいにいいねすると、マッチしてメッセージが送れます。パスやいいねは、相手には伝わりません(マッチしたときだけ知らせます)。</p>
          <div class="meet" data-meet>
            <div class="meet-deck" data-deck></div>
            <p class="meet-empty hint" data-empty hidden>いまは新しい人がいません。あとでまた見に来てください。</p>
            <div class="meet-btns"><button type="button" class="meet-no" data-no aria-label="パス">&times;</button><button type="button" class="meet-yes" data-yes aria-label="いいね">${v.icon('heart')}</button></div>
            <div class="meet-hit" data-hit hidden><div><h2>マッチ！</h2><p data-hit-text></p><a class="button" data-hit-link href="#">メッセージを送る</a> <button type="button" class="secondary" data-hit-close>つづける</button></div></div>
          </div>
          <p><a href="/meet/matches">マッチした人${n ? ` (${n})` : ''}</a></p>
          <form method="post" action="/meet/reset" class="inline"><button class="secondary">パスした人をもう一度見る</button></form>
          <form method="post" action="/meet/leave" class="inline"><button class="secondary">参加をやめる</button></form>
          <script src="/meet.js?v=${v.ASSET_VERSION}" defer></script>` : `
          <p>参加しているメンバーのプロフィールカードを、右・左にスワイプして、気の合う人を見つけられます。おたがいに「いいね」するとマッチして、メッセージが送れます。</p>
          <ul class="hint"><li>参加した人だけが、カードに出ます(いつでもやめられます)。</li><li>カードに出るのは、名前・アイコン・自己紹介です。</li><li>ブロック・ミュートした人とは、出会いません。</li><li>困ったときは、プロフィールの「通報」から知らせてください。</li></ul>
          <form method="post" action="/meet/join" class="stack"><button>参加する</button></form>`}
      </section>`);
  });

  app.post('/meet/join', async (req, res) => { await db.run('UPDATE users SET swipe_on = 1 WHERE id = ?', [req.me.id]); res.redirect('/meet'); });
  app.post('/meet/leave', async (req, res) => { await db.run('UPDATE users SET swipe_on = 0 WHERE id = ?', [req.me.id]); flash(res, 'ok', 'スワイプ交流への参加をやめました。'); res.redirect('/meet'); });
  app.post('/meet/reset', async (req, res) => { await db.run('DELETE FROM swipes WHERE user_id = ? AND liked = 0', [req.me.id]); flash(res, 'ok', 'パスした人を、もう一度見られるようにしました。'); res.redirect('/meet'); });

  app.get('/meet/next', async (req, res) => {
    if (!(await joined(req.me.id))) return res.status(403).json({ ok: false, error: '参加していません。' });
    const rows = await db.all(`SELECT u.id, u.username, u.display_name, u.bio, u.avatar_media_id, u.verified,
        (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS posts
      FROM users u WHERE u.swipe_on = 1 AND u.is_active = 1 AND u.deleted_at IS NULL AND u.id != :me
        AND NOT ${blockedWith('u.id')} AND NOT ${mutedBy('u.id')}
        AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.user_id = :me AND s.target_id = u.id)
      ORDER BY RANDOM() LIMIT 8`, { me: req.me.id });
    res.json({ ok: true, users: rows.map((u) => ({ id: u.id, username: u.username, name: u.display_name, bio: u.bio, avatar: u.avatar_media_id ? `/media/${Number(u.avatar_media_id)}` : '/default-avatar.png', verified: !!u.verified, posts: u.posts })) });
  });

  app.post('/meet/swipe', async (req, res) => {
    const id = Number.parseInt(req.body.id, 10); const like = req.body.like === true || req.body.like === 1 || req.body.like === '1';
    if (!(await joined(req.me.id))) return res.status(403).json({ ok: false, error: '参加していません。' });
    const t = await db.get(`SELECT u.id, u.username, u.display_name FROM users u WHERE u.id = :id AND u.swipe_on = 1 AND u.is_active = 1 AND u.deleted_at IS NULL AND u.id != :me
      AND NOT ${blockedWith('u.id')}`, { id: id || 0, me: req.me.id });
    if (!t) return res.status(404).json({ ok: false, error: 'この人は見られません。' });
    await db.run('INSERT INTO swipes (user_id, target_id, liked) VALUES (?, ?, ?) ON CONFLICT(user_id, target_id) DO UPDATE SET liked = excluded.liked, created_at = unixepoch()', [req.me.id, t.id, like ? 1 : 0]);
    let match = false;
    if (like && (await db.get('SELECT 1 FROM swipes WHERE user_id = ? AND target_id = ? AND liked = 1', [t.id, req.me.id]))) {
      match = true;
      await db.batch([
        ["INSERT INTO notifications (user_id, actor_id, type) VALUES (?, ?, 'match')", [t.id, req.me.id]],
        ["INSERT INTO notifications (user_id, actor_id, type) VALUES (?, ?, 'match')", [req.me.id, t.id]],
      ]);
      push.toUsers([t.id], messageFor('match', req.me));
      push.toUsers([req.me.id], messageFor('match', t));
    }
    res.json({ ok: true, match, user: match ? { username: t.username, name: t.display_name } : null });
  });

  app.get('/meet/matches', async (req, res) => {
    const rows = await db.all(`SELECT u.id, u.username, u.display_name, u.avatar_media_id, u.verified FROM swipes a
      JOIN swipes b ON b.user_id = a.target_id AND b.target_id = a.user_id AND b.liked = 1
      JOIN users u ON u.id = a.target_id AND u.is_active = 1 AND u.deleted_at IS NULL AND NOT ${blockedWith('u.id')}
      WHERE a.user_id = :me AND a.liked = 1 ORDER BY a.created_at DESC`, { me: req.me.id });
    render(req, res, 'マッチした人', `
      <section class="card narrow"><h1>マッチした人</h1>
        ${rows.length ? rows.map((u) => `<div class="space-item">${v.avatarLink(u, 'small')}<span class="grow"><a href="/u/${v.esc(u.username)}"><b>${v.esc(u.display_name)}</b></a><br><span class="hint">@${v.esc(u.username)}</span></span><a class="button" href="/messages/${encodeURIComponent(u.username)}">メッセージ</a></div>`).join('') : '<p class="empty">まだマッチした人はいません。</p>'}
        <p><a href="/meet">スワイプに戻る</a></p></section>`);
  });
};
