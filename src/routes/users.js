// プロフィール・フォロー・メンバー一覧・設定
const feed = require('../feed');
const { decodeImage } = require('../media');

const { messageFor } = require('../push');

module.exports = (app, { db, v, auth, flash, render, notFound, setSessionCookie, respondToggle, push }) => {
  const USER_COLS = `u.*,
    EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = u.id) AS following,
    EXISTS (SELECT 1 FROM follows WHERE follower_id = u.id AND followee_id = :me) AS follows_me`;

  const findUser = (req) => db.get(`SELECT ${USER_COLS},
      (SELECT COUNT(*) FROM follows f JOIN users x ON x.id = f.followee_id WHERE f.follower_id = u.id AND x.is_active = 1) AS following_count,
      (SELECT COUNT(*) FROM follows f JOIN users x ON x.id = f.follower_id WHERE f.followee_id = u.id AND x.is_active = 1) AS follower_count,
      (SELECT COUNT(*) FROM posts WHERE user_id = u.id AND repost_of IS NULL) AS post_count
    FROM users u WHERE u.username = :name AND u.is_active = 1`, { me: req.me.id, name: req.params.username });

  // 誕生日の表示。年は「年も表示」にした人だけ
  const birthdayLine = (u) => {
    if (!u.birth_month || !u.birth_day) return '';
    return u.birth_show_year && u.birth_year ? `${u.birth_year}年${u.birth_month}月${u.birth_day}日` : `${u.birth_month}月${u.birth_day}日`;
  };

  const profileHeader = (user, me) => `
    <section class="card profile">
      ${v.avatar(user, 'big')}
      <div class="grow">
        <div class="profile-top">
          <div>
            <h1>${v.esc(user.display_name)}${v.check(user)}</h1>
            <p class="handle">@${v.esc(user.username)}${user.is_admin ? ' <span class="badge">管理者</span>' : ''}${user.follows_me ? ' <span class="badge">フォローされています</span>' : ''}</p>
          </div>
          <div class="profile-actions">
            ${user.id === me.id ? '<a class="button secondary" href="/settings">プロフィールを編集</a>'
              : `<a class="button secondary" href="/messages/${v.esc(user.username)}">メッセージ</a>${v.followButton(user, me)}`}
          </div>
        </div>
        ${user.bio ? `<p class="bio">${v.renderBody(user.bio)}</p>` : ''}
        ${birthdayLine(user) ? `<p class="birthday">${v.icon('cake')}${birthdayLine(user)}</p>` : ''}
        <p class="stats">
          <span><b>${user.post_count}</b> 投稿</span>
          <a href="/u/${v.esc(user.username)}/following"><b>${user.following_count}</b> フォロー</a>
          <a href="/u/${v.esc(user.username)}/followers"><b>${user.follower_count}</b> フォロワー</a>
          <span class="hint">${v.formatDate(user.created_at).slice(0, 10)} から参加</span>
        </p>
      </div>
    </section>`;

  app.get('/u/:username', async (req, res) => {
    const user = await findUser(req);
    if (!user) return notFound(req, res, 'ユーザー');
    const base = `/u/${encodeURIComponent(user.username)}`;
    const tab = ['replies', 'media', 'likes'].includes(req.query.tab) ? req.query.tab : 'posts';
    const opts = {
      posts: { where: 'AND f.user_id = :uid AND f.reply_to IS NULL', baseHref: base },
      replies: { where: 'AND f.user_id = :uid', baseHref: `${base}?tab=replies` },
      media: { where: 'AND f.user_id = :uid AND f.repost_of IS NULL AND EXISTS (SELECT 1 FROM post_media WHERE post_id = f.id)', baseHref: `${base}?tab=media` },
      likes: { joins: 'JOIN likes lk ON lk.post_id = f.id AND lk.user_id = :uid', where: 'AND f.repost_of IS NULL', cursor: 'lk.rowid', baseHref: `${base}?tab=likes` },
    }[tab];
    const { posts, moreHref } = await feed.page(db, req, { ...opts, params: { uid: user.id } });
    render(req, res, user.display_name, `
      ${profileHeader(user, req.me)}
      ${v.tabs([['posts', '投稿', base], ['replies', '返信も表示', `${base}?tab=replies`], ['media', 'メディア', `${base}?tab=media`], ['likes', 'いいね', `${base}?tab=likes`]], tab)}
      <section class="timeline">${v.postList(posts, req.me, moreHref)}</section>`);
  });

  for (const [kind, title, cond] of [
    ['following', 'フォロー', 'u.id IN (SELECT followee_id FROM follows WHERE follower_id = :uid)'],
    ['followers', 'フォロワー', 'u.id IN (SELECT follower_id FROM follows WHERE followee_id = :uid)'],
  ]) {
    app.get(`/u/:username/${kind}`, async (req, res) => {
      const user = await findUser(req);
      if (!user) return notFound(req, res, 'ユーザー');
      const users = await db.all(`SELECT ${USER_COLS} FROM users u WHERE u.is_active = 1 AND ${cond} ORDER BY u.username`, { me: req.me.id, uid: user.id });
      render(req, res, `${user.display_name} の${title}`, `
        <p><a href="/u/${v.esc(user.username)}">← ${v.esc(user.display_name)}</a></p>
        ${v.tabs([['following', 'フォロー', `/u/${user.username}/following`], ['followers', 'フォロワー', `/u/${user.username}/followers`]], kind)}
        ${v.userList(users, req.me)}`);
    });
  }

  app.post('/u/:username/follow', async (req, res) => {
    const args = { me: req.me.id, name: req.params.username };
    const target = '(SELECT id FROM users WHERE username = :name AND is_active = 1 AND id != :me)';
    let on;
    if (req.body.on === '1' || req.body.on === '0') on = req.body.on === '1';
    else on = !(await db.get(`SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = ${target}`, args));
    const stmts = on ? [
      [`INSERT OR IGNORE INTO follows (follower_id, followee_id) SELECT :me, id FROM users WHERE id = ${target}`, args],
      [`INSERT INTO notifications (user_id, actor_id, type) SELECT id, :me, 'follow' FROM users WHERE id = ${target} AND changes() > 0`, args],
    ] : [
      [`DELETE FROM follows WHERE follower_id = :me AND followee_id = ${target}`, args],
      [`DELETE FROM notifications WHERE actor_id = :me AND type = 'follow' AND is_read = 0 AND user_id = ${target}`, args],
    ];
    stmts.push([`SELECT id, username, changes() AS notified FROM users WHERE id = ${target}`, args]);
    const results = await db.batch(stmts);
    const user = results[results.length - 1][0];
    if (!user) return notFound(req, res, 'ユーザー');
    if (on && user.notified > 0) push.toUsers([user.id], messageFor('follow', req.me));
    respondToggle(req, res, { on }, `/u/${user.username}`);
  });

  app.get('/members', async (req, res) => {
    const users = await db.all(`SELECT ${USER_COLS} FROM users u WHERE u.is_active = 1 ORDER BY u.created_at ASC`, { me: req.me.id });
    render(req, res, 'メンバー', `<h1>メンバー (${users.length}人)</h1>${v.userList(users, req.me)}`);
  });

  // ---- 設定 ----
  const range = (a, b, sel) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
    .map((n) => `<option value="${n}"${n === sel ? ' selected' : ''}>${n}</option>`).join('');
  const years = (sel) => {
    const now = new Date().getFullYear();
    return Array.from({ length: now - 1920 + 1 }, (_, i) => now - i)
      .map((n) => `<option value="${n}"${n === sel ? ' selected' : ''}>${n}</option>`).join('');
  };

  app.get('/settings', (req, res) => {
    const me = req.me;
    render(req, res, '設定', `
      <section class="card narrow" id="push">
        <h1>スマホに通知</h1>
        <p class="hint">いいね・返信・メンション・フォロー・メッセージが来たら、この端末に通知します。端末ごとに設定します。</p>
        <div data-push-panel>
          <p data-push-status class="push-status">確認中…</p>
          <div class="row-form">
            <button type="button" data-push-on hidden>この端末で通知を受け取る</button>
            <button type="button" class="secondary" data-push-test hidden>テスト通知を送る</button>
            <button type="button" class="secondary" data-push-off hidden>この端末の通知をオフ</button>
          </div>
        </div>
        <div class="ios-help" data-push-ios hidden>
          <p><b>iPhone / iPad の場合</b>は、先にホーム画面に追加してください:</p>
          <ol>
            <li>Safari でこのサイトを開く</li>
            <li>下の共有ボタン (□↑) →「ホーム画面に追加」</li>
            <li>ホーム画面にできた <b>kofun</b> アイコンから開いてログイン</li>
            <li>設定 → このボタンで通知をオン</li>
          </ol>
        </div>
      </section>
      <section class="card narrow">
        <h1>アイコン</h1>
        <form method="post" action="/settings/avatar" class="avatar-form" data-avatar-form>
          <span data-avatar-preview>${v.avatar(me, 'big')}</span>
          <input type="hidden" name="avatar" data-avatar-value>
          <div class="stack">
            <label class="button secondary">画像を選ぶ<input type="file" accept="image/*" data-avatar-input hidden></label>
            <button data-avatar-save hidden>この画像にする</button>
          </div>
        </form>
        ${me.avatar_media_id ? '<form method="post" action="/settings/avatar/delete" data-confirm="アイコンを削除しますか？"><button class="link danger">アイコンを削除</button></form>' : ''}
      </section>
      <section class="card narrow">
        <h1>プロフィール</h1>
        <form method="post" action="/settings/profile" class="stack">
          <label>表示名<input name="display_name" maxlength="40" required value="${v.esc(me.display_name)}"></label>
          <label>自己紹介<textarea name="bio" maxlength="200" rows="3">${v.esc(me.bio)}</textarea></label>
          <fieldset class="birth">
            <legend>誕生日・生年月日</legend>
            <div class="row-form">
              <select name="birth_year" aria-label="年"><option value="">年</option>${years(me.birth_year)}</select>
              <select name="birth_month" aria-label="月"><option value="">月</option>${range(1, 12, me.birth_month)}</select>
              <select name="birth_day" aria-label="日"><option value="">日</option>${range(1, 31, me.birth_day)}</select>
            </div>
            <label class="check"><input type="checkbox" name="birth_show_year" value="1"${me.birth_show_year ? ' checked' : ''}> 生まれた年もプロフィールに表示する</label>
            <p class="hint">月と日を入れると、プロフィールに誕生日が出ます。年だけ入れて、表示しないこともできます。</p>
          </fieldset>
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

  // アイコンの差し替え (保存・付け替え・古い画像の削除を1回でまとめて行う)
  const replaceAvatar = async (userId, oldMediaId, img) => {
    const stmts = [];
    if (img) {
      stmts.push(['INSERT INTO media (user_id, mime, data) VALUES (?, ?, ?)', [userId, img.mime, img.data]]);
      stmts.push(['UPDATE users SET avatar_media_id = last_insert_rowid() WHERE id = ?', [userId]]);
    } else {
      stmts.push(['UPDATE users SET avatar_media_id = NULL WHERE id = ?', [userId]]);
    }
    if (oldMediaId) stmts.push(['DELETE FROM media WHERE id = ?', [oldMediaId]]);
    await db.batch(stmts);
  };

  app.post('/settings/avatar', async (req, res) => {
    const img = decodeImage(req.body.avatar);
    if (!img) { flash(res, 'error', '画像を読み込めませんでした。'); return res.redirect('/settings'); }
    await replaceAvatar(req.me.id, req.me.avatar_media_id, img);
    flash(res, 'ok', 'アイコンを変更しました。');
    res.redirect('/settings');
  });

  app.post('/settings/avatar/delete', async (req, res) => {
    await replaceAvatar(req.me.id, req.me.avatar_media_id, null);
    flash(res, 'ok', 'アイコンを削除しました。');
    res.redirect('/settings');
  });

  app.post('/settings/profile', async (req, res) => {
    const displayName = String(req.body.display_name || '').trim().slice(0, 40);
    const bio = String(req.body.bio || '').trim().slice(0, 200);
    if (!displayName) { flash(res, 'error', '表示名を入力してください。'); return res.redirect('/settings'); }
    // 誕生日: 月と日は両方そろったときだけ。存在しない日付 (2月30日など) は受け付けない
    const num = (x) => { const n = Number.parseInt(x, 10); return Number.isInteger(n) ? n : null; };
    let year = num(req.body.birth_year); const month = num(req.body.birth_month); const day = num(req.body.birth_day);
    if (year !== null && (year < 1900 || year > new Date().getFullYear())) year = null;
    if ((month === null) !== (day === null)) { flash(res, 'error', '誕生日は月と日の両方を選んでください。'); return res.redirect('/settings'); }
    if (month !== null) {
      const probe = new Date(Date.UTC(year ?? 2000, month - 1, day)); // 年なしは閏年として判定
      if (month < 1 || month > 12 || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
        flash(res, 'error', 'その日付は存在しません。'); return res.redirect('/settings');
      }
    }
    const showYear = req.body.birth_show_year ? 1 : 0;
    await db.run('UPDATE users SET display_name = ?, bio = ?, birth_year = ?, birth_month = ?, birth_day = ?, birth_show_year = ? WHERE id = ?',
      [displayName, bio, year, month, day, showYear, req.me.id]);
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
    await db.run('DELETE FROM sessions WHERE user_id = ?', [req.me.id]);
    await setSessionCookie(res, req.me.id);
    flash(res, 'ok', 'パスワードを変更しました。他の端末はログアウトされました。');
    res.redirect('/settings');
  });
};
