// プロフィール・フォロー・メンバー一覧・設定
const feed = require('../feed');
const { decodeImage } = require('../media');

const { messageFor } = require('../push');

const { blockedWith } = require('../visibility');

const { DECOR, sets, valid, pick: pickDecor } = require('../decor');
const K = require('../kofun');
// プロフィール上部の動く飾り (点を CSS で漂わせる)
const fxLayer = (fx) => {
  const k = pickDecor('fx', fx);
  if (sets.some(([name]) => name === k)) return `<span class="relic-sky sky-${k}" aria-hidden="true">${'<i></i>'.repeat(8)}<canvas data-sky="${k}"></canvas></span>`;
  return k ? `<canvas class="fx-canvas" data-fx="${k}" aria-hidden="true"></canvas>` : '';
};
// 設定の「飾り」: 見本を見ながら選ぶ
const decorSection = (me, v, fx3d) => { const lv = me.is_admin ? 99 : K.level(me.kp || 0); return `<div>
        <form method="post" action="/settings/decor" class="decor-form">
          <div class="fitting" aria-label="プレビュー">
            <button type="button" class="inspect-jewel" hidden>${v.icon('search')} 拡大</button><div class="fitting-cover">${me.header_media_id ? `<img src="/media/${Number(me.header_media_id)}" alt="" loading="lazy">` : ''}<span data-preview-fx></span></div>
            <div class="fitting-id"><span data-preview-avatar></span><div><b>${v.esc(me.display_name)}${v.check(me)}</b><small>@${v.esc(me.username)}</small></div></div>
          </div>
          <div class="outfits">${sets.map(([k, name]) => `<button type="button" class="secondary" data-outfit="${k}">${v.avatar({...me,deco:k})}${name}</button>`).join('')}</div>
          <div class="decor-tools"><button type="reset" class="secondary">元に戻す</button><button>保存する</button></div>
          <div class="decor-tabs">${['アイコン','背景','外枠','名前'].map((title,i) => `<button type="button" data-part="${i}" aria-pressed="${i===0}">${title}</button>`).join('')}</div>
          ${Object.entries(DECOR).map(([kind, g]) => `<fieldset><legend>${g.title}</legend><p class="hint">${g.note}</p><div class="decor-opts">
            ${g.items.map(([k, t]) => `<label class="decor-opt${lv < K.unlockLevel(kind, k) && (me[kind] || '') !== k ? ' locked' : ''}"><input type="radio" name="${kind}" value="${k}"${(pickDecor(kind, me[kind]) || '') === k ? ' checked' : ''}${lv < K.unlockLevel(kind, k) && (me[kind] || '') !== k ? ' disabled' : ''}><span class="decor-sw sw-${kind}${kind === 'frame' && k ? ` frame-${k}` : ''}">${kind === 'deco' ? v.avatar({ ...me, deco: k }) : kind === 'fx' ? (k ? fxLayer(k) : '') : kind === 'plate' ? `<span class="${k ? `plate plate-${k}` : ''}">なまえ</span>` : ''}</span><span class="decor-name">${t}${lv < K.unlockLevel(kind, k) && (me[kind] || '') !== k ? `<small class="need-lv">Lv.${K.unlockLevel(kind, k)}で解放</small>` : ''}</span></label>`).join('')}
          </div></fieldset>`).join('')}
        </form>
        <form method="post" action="/settings/fx3d" class="theme-choice">
          ${[['1', '3D'], ['0', '2D']].map(([k, t]) => `<button name="mode" value="${k}" class="secondary${(fx3d ? '1' : '0') === k ? ' on' : ''}">${t}</button>`).join('')}
        </form>
        <p class="hint">飾りの見え方を、3D(奥行き・光の反射あり)か2D(軽い)から選べます。この設定は、この端末だけに保存されます。飾りを付ける人が3Dか2Dかではなく、見る人の設定で変わります。</p>
      </div>`;};
module.exports = (app, { db, v, auth, flash, render, notFound, setSessionCookie, respondToggle, push, normalizeUsername, forgetSessions, USERNAME_RE }) => {
  const { dayStart } = require('../newyear');
  const MAX_RENAMES_PER_DAY = 3;
  // 今日 (日本時間) にあと何回 ID を変えられるか
  const renamesLeft = async (userId) => {
    const { n } = await db.get('SELECT COUNT(*) AS n FROM username_changes WHERE user_id = ? AND changed_at >= ?', [userId, dayStart()]);
    return Math.max(0, MAX_RENAMES_PER_DAY - n);
  };
  const USER_COLS = `u.*,
    EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = u.id) AS following,
    EXISTS (SELECT 1 FROM follows WHERE follower_id = u.id AND followee_id = :me) AS follows_me,
    EXISTS (SELECT 1 FROM follow_requests WHERE requester_id = :me AND target_id = u.id) AS requested,
    EXISTS (SELECT 1 FROM blocks WHERE blocker_id = :me AND blocked_id = u.id) AS i_blocked,
    EXISTS (SELECT 1 FROM blocks WHERE blocker_id = u.id AND blocked_id = :me) AS blocked_me,
    EXISTS (SELECT 1 FROM mutes WHERE muter_id = :me AND muted_id = u.id) AS i_muted,
    EXISTS (SELECT 1 FROM post_alerts WHERE user_id = :me AND target_id = u.id) AS alerting`;

  const findUser = (req) => db.get(`SELECT ${USER_COLS},
      (SELECT COUNT(*) FROM follows f JOIN users x ON x.id = f.followee_id WHERE f.follower_id = u.id AND x.is_active = 1) AS following_count,
      (SELECT COUNT(*) FROM follows f JOIN users x ON x.id = f.follower_id WHERE f.followee_id = u.id AND x.is_active = 1) + u.follower_bonus AS follower_count,
      (SELECT COUNT(*) FROM posts WHERE user_id = u.id AND repost_of IS NULL) AS post_count
    FROM users u WHERE u.username = :name AND u.is_active = 1`, { me: req.me.id, name: normalizeUsername(req.params.username) });

  // 誕生日の表示。年は「年も表示」にした人だけ
  const birthdayLine = (u) => {
    if (!u.birth_month || !u.birth_day) return '';
    return u.birth_show_year && u.birth_year ? `${u.birth_year}年${u.birth_month}月${u.birth_day}日` : `${u.birth_month}月${u.birth_day}日`;
  };

  // プロフィールの右上のボタン
  const actions = (user, me) => {
    if (user.id === me.id) return `<a class="button secondary" href="/settings#decor" aria-label="プロフィールの飾り">${v.icon('mound')} 飾り</a><a class="button secondary" href="/settings">プロフィールを編集</a>`;
    const name = v.esc(user.username);
    const more = `<details class="more-menu"><summary class="button secondary" aria-label="その他">${v.icon('more')}</summary>
      <div class="more-pop">
        <form method="post" action="/u/${name}/mute"><input type="hidden" name="on" value="${user.i_muted ? 0 : 1}"><button class="pop-item">${v.icon(user.i_muted ? 'mic' : 'micoff')}${user.i_muted ? 'ミュートを解除' : 'ミュートする'}</button></form>
        <form method="post" action="/u/${name}/block" data-confirm="${user.i_blocked ? '' : `@${v.esc(user.username)} をブロックしますか？お互いのはにわが見えなくなり、フォローも外れます。`}"><input type="hidden" name="on" value="${user.i_blocked ? 0 : 1}"><button class="pop-item danger">${v.icon('block')}${user.i_blocked ? 'ブロックを解除' : 'ブロックする'}</button></form>
        <a class="pop-item" href="/report/user/${name}">${v.icon('flag')}通報</a>
      </div></details>`;
    if (user.i_blocked) return `<form method="post" action="/u/${name}/block"><input type="hidden" name="on" value="0"><button class="secondary">ブロック解除</button></form>`;
    if (user.blocked_me) return '<span class="blocked-badge">ブロックされています</span>';
    const bell = user.following ? `<form method="post" action="/u/${name}/alerts" class="inline" data-toggle="alert">
      <button class="button secondary bell${user.alerting ? ' on' : ''}" title="${user.alerting ? 'はにわの通知をオフにする' : 'はにわを通知する'}" aria-pressed="${user.alerting ? 'true' : 'false'}">${v.icon('bell')}</button></form>` : '';
    return `<a class="button secondary" href="/messages/${name}">メッセージ</a>${bell}${v.followButton(user, me)}${more}`;
  };

  // プロフィールの下に出す、見られない理由
  const hiddenNotice = (user, me) => {
    if (user.i_blocked) return `<p class="empty">@${v.esc(user.username)} さんをブロックしています。</p>`;
    if (user.blocked_me) return `<p class="empty">@${v.esc(user.username)} さんにブロックされています。はにわは見られず、フォローやメッセージもできません。</p>`;
    if (user.is_private && user.id !== me.id && !user.following) {
      return `<p class="empty">${v.icon('lock')} このアカウントは非公開です。${user.requested ? 'フォローリクエストを送信済みです。承認されるとはにわを見られます。' : 'フォローをリクエストして、承認されるとはにわを見られます。'}</p>`;
    }
    return '';
  };

  const profileHeader = (user, me) => `
    <section class="card profile${pickDecor('frame', user.frame) ? ` frame-${pickDecor('frame', user.frame)}` : ''}">
      <div class="banner">${fxLayer(user.fx)}${user.header_media_id ? `<a href="/m/${user.header_media_id}" data-zoom aria-label="ヘッダー画像を拡大"><img src="/media/${user.header_media_id}" alt=""></a>` : ''}</div>
      <div class="profile-row">
        <a href="${user.avatar_media_id ? `/m/${user.avatar_media_id}` : v.haniwaAvatar(user.username)}" data-zoom="round" class="avatar-zoom" aria-label="アイコンを拡大">${v.avatar(user, 'big')}</a>
        <div class="profile-actions">${actions(user, me)}</div>
      </div>
      <div class="profile-info">
        <h1>${pickDecor('plate', user.plate) ? `<span class="plate plate-${pickDecor('plate', user.plate)}">${v.esc(user.display_name)}${v.check(user)}</span>` : `${v.esc(user.display_name)}${v.check(user)}`}${v.lockBadge(user)}</h1>
        <p class="handle">@${v.esc(user.username)}${user.is_admin ? ' <span class="badge">管理者</span>' : ''}${user.follows_me ? ' <span class="badge">フォローされています</span>' : ''}${user.i_muted ? ' <span class="badge">ミュート中</span>' : ''}</p>
        ${user.roles?.length ? `<p class="roles">${user.roles.map((r) => `<span class="role" style="--rc:${v.esc(r.color)}">${v.esc(r.name)}</span>`).join('')}</p>` : ''}
        ${user.bio ? `<p class="bio">${v.renderBody(user.bio)}</p>` : ''}
        ${birthdayLine(user) ? `<p class="birthday">${v.icon('cake')}${birthdayLine(user)}</p>` : ''}
        <p class="stats">
          <span><b>${v.compactCount(user.post_count)}</b> はにわ</span>
          <a href="/u/${v.esc(user.username)}/following"><b>${v.compactCount(user.following_count)}</b> フォロー</a>
          <a href="/u/${v.esc(user.username)}/followers"><b>${v.compactCount(user.follower_count)}</b> フォロワー</a>
          <span class="hint">${v.formatDate(user.created_at).slice(0, 10)} から参加</span>
        </p>
      </div>
    </section>`;

  app.get('/u/:username', async (req, res) => {
    const user = await findUser(req);
    if (!user) {
      // 凍結されたアカウント: 誰が開いても「凍結されています」と出す (名前・アイコン・投稿は見せない)
      const frozen = await db.get('SELECT username FROM users WHERE username = ? AND frozen_at IS NOT NULL', [normalizeUsername(req.params.username)]);
      if (frozen) {
        return render(req, res, 'アカウントは凍結されています', `
          <section class="card profile frozen-profile">
            <div class="banner frozen-banner"></div>
            <div class="profile-row"><span class="frozen-avatar" aria-hidden="true"></span></div>
            <div class="profile-info"><h1>@${v.esc(frozen.username)}</h1></div>
          </section>
          <section class="card frozen-notice">
            <h2>アカウントは凍結されています</h2>
            <p>${v.esc(v.SITE_NAME)} では、ルールに違反したアカウントを凍結しています。このアカウントのはにわは表示できません。</p>
          </section>`, 404);
      }
      return notFound(req, res, 'ユーザー');
    }
    const base = `/u/${encodeURIComponent(user.username)}`;
    const mine = user.id === req.me.id; // いいね欄は本人だけ
    const tab = ['replies', 'media', ...(mine ? ['likes'] : [])].includes(req.query.tab) ? req.query.tab : 'posts';
    const opts = {
      posts: { where: 'AND f.user_id = :uid AND f.reply_to IS NULL', baseHref: base },
      replies: { where: 'AND f.user_id = :uid', baseHref: `${base}?tab=replies` },
      media: { where: 'AND f.user_id = :uid AND f.repost_of IS NULL AND EXISTS (SELECT 1 FROM post_media WHERE post_id = f.id)', baseHref: `${base}?tab=media` },
      likes: { joins: 'JOIN likes lk ON lk.post_id = f.id AND lk.user_id = :uid', where: 'AND f.repost_of IS NULL', cursor: 'lk.rowid', baseHref: `${base}?tab=likes` },
    }[tab];
    user.roles = await db.all('SELECT r.name, r.color FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? ORDER BY r.id', [user.id]);
    const notice = hiddenNotice(user, req.me);
    if (notice) return render(req, res, user.display_name, `${profileHeader(user, req.me)}<section class="card">${notice}</section>`);
    // 自分がミュートしている人でも、その人のプロフィールでは投稿を見せる
    const { posts, moreHref } = await feed.page(db, req, { ...opts, params: { uid: user.id }, mute: false });
    let list = posts; let pinnedHtml = '';
    if (tab === 'posts' && user.pinned_post_id) {
      const pin = await feed.getPost(db, user.pinned_post_id, req.me.id);
      if (pin && pin.user_id === user.id) {
        list = posts.filter((p) => p.id !== pin.id);
        pinnedHtml = `<p class="pin-label">${v.icon('pin')}固定されたはにわ</p>${v.postList([pin], req.me)}`;
      }
    }
    render(req, res, user.display_name, `
      ${profileHeader(user, req.me)}
      ${v.tabs([['posts', 'はにわ', base], ['replies', '返信も表示', `${base}?tab=replies`], ['media', 'メディア', `${base}?tab=media`], ...(mine ? [['likes', 'いいね', `${base}?tab=likes`]] : [])], tab)}
      <section class="timeline">${pinnedHtml}${v.postList(list, req.me, moreHref)}</section>`);
  });

  for (const [kind, title, cond] of [
    ['following', 'フォロー', 'u.id IN (SELECT followee_id FROM follows WHERE follower_id = :uid)'],
    ['followers', 'フォロワー', 'u.id IN (SELECT follower_id FROM follows WHERE followee_id = :uid)'],
  ]) {
    app.get(`/u/:username/${kind}`, async (req, res) => {
      const user = await findUser(req);
      if (!user) return notFound(req, res, 'ユーザー');
      const notice = hiddenNotice(user, req.me);
      const users = notice ? [] : await db.all(`SELECT ${USER_COLS} FROM users u WHERE u.is_active = 1 AND ${cond} AND NOT ${blockedWith('u.id')} ORDER BY u.username`, { me: req.me.id, uid: user.id });
      render(req, res, `${user.display_name} の${title}`, `
        <p><a href="/u/${v.esc(user.username)}">← ${v.esc(user.display_name)}</a></p>
        ${v.tabs([['following', 'フォロー', `/u/${user.username}/following`], ['followers', 'フォロワー', `/u/${user.username}/followers`]], kind)}
        ${notice || v.userList(users, req.me)}`);
    });
  }

  // 相手の状態を調べる (フォロー・ブロック・鍵)
  const targetOf = (req) => db.get(`SELECT u.id, u.username, u.is_private,
      EXISTS (SELECT 1 FROM follows WHERE follower_id = :me AND followee_id = u.id) AS following,
      EXISTS (SELECT 1 FROM follow_requests WHERE requester_id = :me AND target_id = u.id) AS requested,
      ${blockedWith('u.id')} AS blocked
    FROM users u WHERE u.username = :name AND u.is_active = 1 AND u.id != :me`, { me: req.me.id, name: normalizeUsername(req.params.username) });

  const wantOn = (req, current) => (req.body.on === '1' || req.body.on === '0' ? req.body.on === '1' : !current);

  // フォロー。鍵アカウントには「フォローリクエスト」になり、承認されるとフォローになる
  app.post('/u/:username/follow', async (req, res) => {
    const t = await targetOf(req);
    if (!t) return notFound(req, res, 'ユーザー');
    const args = { me: req.me.id, id: t.id };
    const on = wantOn(req, t.following || t.requested);
    if (on && t.blocked) return res.status(403).json({ on: false, error: 'blocked' });
    let notified = null;
    if (on && !t.following && !t.requested) {
      if (t.is_private) {
        await db.batch([
          ['INSERT OR IGNORE INTO follow_requests (requester_id, target_id) VALUES (:me, :id)', args],
          ["INSERT INTO notifications (user_id, actor_id, type) VALUES (:id, :me, 'follow_request')", args],
        ]);
        notified = 'follow_request';
      } else {
        await db.batch([
          ['INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (:me, :id)', args],
          ["INSERT INTO notifications (user_id, actor_id, type) VALUES (:id, :me, 'follow')", args],
        ]);
        notified = 'follow';
      }
    } else if (!on) {
      await db.batch([
        ['DELETE FROM follows WHERE follower_id = :me AND followee_id = :id', args],
        ['DELETE FROM follow_requests WHERE requester_id = :me AND target_id = :id', args],
        ['DELETE FROM post_alerts WHERE user_id = :me AND target_id = :id', args],
        ["DELETE FROM notifications WHERE actor_id = :me AND type IN ('follow', 'follow_request') AND is_read = 0 AND user_id = :id", args],
      ]);
    }
    if (notified) push.toUsers([t.id], messageFor(notified, req.me));
    respondToggle(req, res, on && t.is_private ? { on, requested: true } : { on }, `/u/${t.username}`);
  });

  // 投稿の通知 (ベル)。フォローしている人にだけ付けられる
  app.post('/u/:username/alerts', async (req, res) => {
    const t = await targetOf(req);
    if (!t) return notFound(req, res, 'ユーザー');
    if (!t.following) return res.status(403).json({ on: false, error: 'not-following' });
    const args = { me: req.me.id, id: t.id };
    const on = wantOn(req, await db.get('SELECT 1 FROM post_alerts WHERE user_id = :me AND target_id = :id', args));
    if (on) await db.run('INSERT OR IGNORE INTO post_alerts (user_id, target_id) VALUES (:me, :id)', args);
    else await db.run('DELETE FROM post_alerts WHERE user_id = :me AND target_id = :id', args);
    flash(res, 'ok', on ? `@${t.username} のはにわを通知します。` : `@${t.username} のはにわ通知をオフにしました。`);
    respondToggle(req, res, { on }, `/u/${t.username}`);
  });

  // ブロック: お互いの投稿が見えなくなり、フォローも外れる。ミュート: 自分にだけ見えなくなる (相手には分からない)
  app.post('/u/:username/block', async (req, res) => {
    const t = await targetOf(req);
    if (!t) return notFound(req, res, 'ユーザー');
    const args = { me: req.me.id, id: t.id };
    const on = wantOn(req, t.blocked && (await db.get('SELECT 1 FROM blocks WHERE blocker_id = :me AND blocked_id = :id', args)));
    if (on) {
      await db.batch([
        ['INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (:me, :id)', args],
        ['DELETE FROM follows WHERE (follower_id = :me AND followee_id = :id) OR (follower_id = :id AND followee_id = :me)', args],
        ['DELETE FROM follow_requests WHERE (requester_id = :me AND target_id = :id) OR (requester_id = :id AND target_id = :me)', args],
        ['DELETE FROM post_alerts WHERE (user_id = :me AND target_id = :id) OR (user_id = :id AND target_id = :me)', args],
        ["DELETE FROM notifications WHERE type IN ('follow_request', 'follow_accepted') AND ((actor_id = :me AND user_id = :id) OR (actor_id = :id AND user_id = :me))", args],
      ]);
    } else {
      await db.run('DELETE FROM blocks WHERE blocker_id = :me AND blocked_id = :id', args);
    }
    flash(res, 'ok', on ? `@${t.username} をブロックしました。` : `@${t.username} のブロックを解除しました。`);
    respondToggle(req, res, { on }, `/u/${t.username}`);
  });

  app.post('/u/:username/mute', async (req, res) => {
    const t = await targetOf(req);
    if (!t) return notFound(req, res, 'ユーザー');
    const args = { me: req.me.id, id: t.id };
    const on = wantOn(req, await db.get('SELECT 1 FROM mutes WHERE muter_id = :me AND muted_id = :id', args));
    if (on) await db.run('INSERT OR IGNORE INTO mutes (muter_id, muted_id) VALUES (:me, :id)', args);
    else await db.run('DELETE FROM mutes WHERE muter_id = :me AND muted_id = :id', args);
    flash(res, 'ok', on ? `@${t.username} をミュートしました。はにわや通知が表示されなくなります (相手には分かりません)。` : `@${t.username} のミュートを解除しました。`);
    respondToggle(req, res, { on }, `/u/${t.username}`);
  });

  // ブロック・ミュートの一覧
  app.get('/settings/blocks', async (req, res) => {
    const [blocked, muted] = await Promise.all([
      db.all('SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC', [req.me.id]),
      db.all('SELECT u.* FROM mutes m JOIN users u ON u.id = m.muted_id WHERE m.muter_id = ? ORDER BY m.created_at DESC', [req.me.id]),
    ]);
    const list = (users, kind, label) => (users.length ? `<ul class="members">${users.map((x) => `
      <li>${v.avatarLink(x)}<div class="grow"><a href="/u/${v.esc(x.username)}" class="name">${v.esc(x.display_name)}</a> <span class="handle">@${v.esc(x.username)}</span></div>
        <form method="post" action="/u/${v.esc(x.username)}/${kind}"><input type="hidden" name="on" value="0"><button class="secondary">${label}</button></form></li>`).join('')}</ul>`
      : '<p class="empty">いません。</p>');
    render(req, res, 'ブロック・ミュート', `<p><a href="/settings">← 設定</a></p>
      <section class="card narrow"><h1>ブロック中</h1>
        <p class="hint">お互いのはにわが見えなくなり、フォロー・メッセージもできません。相手には通知されません。</p>${list(blocked, 'block', '解除')}</section>
      <section class="card narrow"><h1>ミュート中</h1>
        <p class="hint">あなたのタイムラインと通知に出なくなります。相手には分かりません。</p>${list(muted, 'mute', '解除')}</section>`);
  });

  // フォローリクエスト (鍵アカウント)
  app.get('/follow-requests', async (req, res) => {
    const users = await db.all(`SELECT u.* FROM follow_requests r JOIN users u ON u.id = r.requester_id
      WHERE r.target_id = ? AND u.is_active = 1 ORDER BY r.created_at DESC`, [req.me.id]);
    render(req, res, 'フォローリクエスト', `<h1>フォローリクエスト</h1>
      ${users.length ? `<ul class="members">${users.map((x) => `
        <li>${v.avatarLink(x)}<div class="grow"><a href="/u/${v.esc(x.username)}" class="name">${v.esc(x.display_name)}${v.check(x)}</a> <span class="handle">@${v.esc(x.username)}</span>
          ${x.bio ? `<p class="bio">${v.esc(x.bio)}</p>` : ''}</div>
          <form method="post" action="/follow-requests/${x.id}/accept"><button>承認</button></form>
          <form method="post" action="/follow-requests/${x.id}/decline"><button class="secondary">削除</button></form></li>`).join('')}</ul>`
      : '<p class="empty">フォローリクエストはありません。</p>'}`);
  });

  app.post('/follow-requests/:id/:action', async (req, res) => {
    const rid = Number.parseInt(req.params.id, 10) || 0;
    const accept = req.params.action === 'accept';
    if (!accept && req.params.action !== 'decline') return notFound(req, res);
    const args = { me: req.me.id, rid };
    const [found] = await db.batch([
      ['SELECT 1 AS ok FROM follow_requests WHERE requester_id = :rid AND target_id = :me', args],
      ...(accept ? [
        [`INSERT OR IGNORE INTO follows (follower_id, followee_id)
          SELECT :rid, :me WHERE EXISTS (SELECT 1 FROM follow_requests WHERE requester_id = :rid AND target_id = :me)`, args],
        [`INSERT INTO notifications (user_id, actor_id, type)
          SELECT :rid, :me, 'follow_accepted' WHERE EXISTS (SELECT 1 FROM follow_requests WHERE requester_id = :rid AND target_id = :me)`, args],
      ] : []),
      ['DELETE FROM follow_requests WHERE requester_id = :rid AND target_id = :me', args],
      ["DELETE FROM notifications WHERE type = 'follow_request' AND actor_id = :rid AND user_id = :me", args],
    ]);
    if (found.length && accept) push.toUsers([rid], messageFor('follow_accepted', req.me));
    res.redirect('/follow-requests');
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

  app.get('/settings', async (req, res) => {
    const me = req.me;
    render(req, res, '設定', `
      <div class="control-center">
      <h1>設定</h1>
      <p class="center-sub">${v.avatar(me, 'small')}<span class="handle">@${v.esc(me.username)}</span><a href="/u/${v.esc(me.username)}">プロフィールを見る</a></p>
      <label class="pref-find" hidden>${v.icon('search')}<input type="search" aria-label="設定項目を検索" placeholder="設定項目を検索" autocomplete="off"></label>
      <p class="empty" data-no-pref hidden>一致する項目がありません。</p>
      <section class="pref-group"><h2>プロフィールと表示</h2>
      <details class="pref" id="profile">
        <summary>${v.icon('user')}<span><b>プロフィール</b><small>アイコン・ヘッダー画像・名前・自己紹介・誕生日</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <div class="set-sub"><h2>アイコン</h2>
        <form method="post" action="/settings/avatar" class="avatar-form" data-avatar-form>
          <span data-avatar-preview>${v.avatar(me, 'big')}</span>
          <input type="hidden" name="avatar" data-avatar-value>
          <div class="stack">
            <label class="button secondary">画像を選ぶ<input type="file" accept="image/*" data-avatar-input hidden></label>
            <button data-avatar-save hidden>この画像にする</button>
          </div>
        </form>
        ${me.avatar_media_id ? '<form method="post" action="/settings/avatar/delete" data-confirm="アイコンを削除しますか？"><button class="link danger">アイコンを削除</button></form>' : ''}
        </div>
        <div class="set-sub"><h2>ヘッダー画像</h2>
        <form method="post" action="/settings/header" class="stack" data-header-form>
          <div class="banner preview" data-header-preview>${me.header_media_id ? `<img src="/m/${me.header_media_id}" alt="">` : ''}</div>
          <input type="hidden" name="header" data-header-value>
          <label class="button secondary">画像を選ぶ<input type="file" accept="image/*" data-header-input hidden></label>
          <button data-header-save hidden>この画像にする</button>
        </form>
        ${me.header_media_id ? '<form method="post" action="/settings/header/delete" data-confirm="ヘッダー画像を削除しますか？"><button class="link danger">ヘッダー画像を削除</button></form>' : ''}
        </div>
        <div class="set-sub"><h2>名前・自己紹介・誕生日</h2>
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
        </div>
        </div>
      </details>
      <details class="pref" id="theme">
        <summary>${v.icon('image')}<span><b>見た目</b><small>ライト・ダーク・システムに従う</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/settings/theme" class="theme-choice">
          ${[['auto', 'システムに従う'], ['light', 'ライト'], ['dark', 'ダーク']].map(([k, t]) => `<button name="theme" value="${k}" class="secondary${(req.cookies?.kofun_theme || 'auto') === k ? ' on' : ''}">${t}</button>`).join('')}
        </form>
        <p class="hint">「システムに従う」は、端末のライト・ダークの設定に合わせて自動で切り替わります。この設定は、この端末だけに保存されます。</p>
        </div>
      </details>
      <details class="pref" id="decor">
        <summary>${v.icon('pen')}<span><b>プロフィールの飾り</b><small>着せ替えセット・個別編集・3D</small></span>${v.icon('back')}</summary>
        <div class="pref-body">${decorSection(me, v, req.cookies?.kofun_fx3d !== '0')}
        </div>
      </details>
      <details class="pref" id="like-word">
        <summary>${v.icon('mound')}<span><b>いいねの呼び方</b><small>古墳といいねの表示を切り替え</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/settings/like-word" class="theme-choice">
          ${[['kofun', '古墳'], ['plain', 'いいね']].map(([k, t]) => `<button name="mode" value="${k}" class="secondary${(Number(me.like_word) === 1 ? 'plain' : 'kofun') === k ? ' on' : ''}">${t}</button>`).join('')}
        </form>
        <p class="hint">ボタンの名前と、押したときの絵・通知の言葉が変わります。「いいね」にすると、ハートのままになります。あなたの画面だけの設定です。Helsinki スキンのときは、スキンの言葉が優先されます。</p>
        </div>
      </details>
      ${me.helsinki ? `<details class="pref" id="skin">
        <summary>${v.icon('gear')}<span><b>スキン</b><small>Helsinki に切り替え</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/settings/skin" class="theme-choice">
          ${[['kofun', 'ko&#8203;fun'], ['helsinki', 'Helsinki']].map(([k, t]) => `<button name="skin" value="${k}" class="secondary${(Number(me.helsinki) === 2 ? 'helsinki' : 'kofun') === k ? ' on' : ''}">${t}</button>`).join('')}
        </form>
        <p class="hint">Helsinki を解放しました。ロゴ・色・バッジ・初期アイコンが Helsinki になります。このアカウントに保存され、どの端末でも同じです。</p>
        </div>
      </details>` : ''}
      </section>
      <section class="pref-group"><h2>通知と公開範囲</h2>
      <details class="pref" id="push">
        <summary>${v.icon('bell')}<span><b>スマホに通知</b><small>プッシュ通知の設定・テスト通知</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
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
        </div>
      </details>
      <details class="pref" id="privacy">
        <summary>${v.icon('lock')}<span><b>プライバシー</b><small>非公開・フォローリクエスト・ブロック・ミュート</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/settings/privacy" class="stack">
          <label class="check"><input type="checkbox" name="private" value="1"${me.is_private ? ' checked' : ''}> 非公開アカウント (鍵)にする</label>
          <p class="hint">オンにすると、フォローが承認された人だけがあなたのはにわを見られます。フォローは「リクエスト」になり、あなたが承認します。今のフォロワーはそのままです。オフに戻すと、リクエストはすべて承認されます。</p>
          <button>保存</button>
        </form>
        <p><a href="/follow-requests">フォローリクエスト${me.pending_requests ? ` (${me.pending_requests})` : ''}</a> ・ <a href="/settings/blocks">ブロック・ミュート</a></p>
        </div>
      </details>
      </section>
      <section class="pref-group"><h2>アカウント</h2>
      <details class="pref" id="username">
        <summary>${v.icon('hash')}<span><b>ID (ユーザー名)</b><small>プロフィールのURLを変更</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/settings/username" class="stack">
          <label>新しいID <span class="hint">(どの言語の文字・数字・_ が使えます。1〜20文字)</span>
            <input name="username" maxlength="20" required autocomplete="off" value="${v.esc(me.username)}"></label>
          <p class="hint">1日(日本時間)に ${MAX_RENAMES_PER_DAY} 回まで変えられます。今日はあと <b>${await renamesLeft(me.id)}</b> 回です。
            変えると、古いプロフィールのURLは使えなくなり、過去のはにわの @${v.esc(me.username)} はあなたを指さなくなります。</p>
          <button>IDを変更</button>
        </form>
        </div>
      </details>
      <details class="pref" id="password">
        <summary>${v.icon('shield')}<span><b>パスワード変更</b><small>現在のパスワードと新しいパスワード</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/settings/password" class="stack">
          <label>現在のパスワード<input name="current" type="password" required autocomplete="current-password"></label>
          <label>新しいパスワード<input name="next" type="password" minlength="8" required autocomplete="new-password"></label>
          <button>変更</button>
        </form>
        </div>
      </details>
      <details class="pref" id="delete">
        <summary>${v.icon('trash')}<span><b>アカウントを削除</b><small>削除と復活の条件を確認</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/settings/delete" class="stack" data-confirm="アカウントを削除しますか？ すぐにログアウトされ、プロフィールや投稿が見えなくなります。">
          <p class="hint">削除すると、プロフィールも投稿も見えなくなります。<b>30日以内</b>なら、ログイン画面の「削除したアカウントを復活」から、アカウントID (@${v.esc(me.username)}) とパスワードで元に戻せます。30日たつと、投稿やメッセージも含めて完全に消えます。</p>
          ${me.is_admin ? '<p class="hint">管理者のアカウントは削除できません。</p>' : `<label>パスワード<input name="password" type="password" autocomplete="current-password" required></label>
          <button class="danger">アカウントを削除</button>`}
        </form>
        </div>
      </details>
      </section>
    </div>`);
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

  app.post('/settings/delete', async (req, res) => {
    if (req.me.is_admin) { flash(res, 'error', '管理者のアカウントは削除できません。'); return res.redirect('/settings'); }
    if (!auth.verifyPassword(String(req.body.password || ''), req.me.password_hash)) {
      flash(res, 'error', 'パスワードが違います。');
      return res.redirect('/settings');
    }
    await require('../accountdelete').softDelete(db, req.me.id);
    forgetSessions();
    res.clearCookie('kofun_session', { httpOnly: true, sameSite: 'lax' });
    flash(res, 'ok', 'アカウントを削除しました。30日以内なら、ログイン画面の「削除したアカウントを復活」から戻せます。');
    res.redirect('/login');
  });

  app.post('/settings/theme', (req, res) => {
    const theme = ['light', 'dark'].includes(req.body.theme) ? req.body.theme : 'auto';
    if (theme === 'auto') res.clearCookie('kofun_theme', { sameSite: 'lax' });
    else res.cookie('kofun_theme', theme, { sameSite: 'lax', maxAge: 365 * 24 * 3600 * 1000 });
    res.redirect('/settings');
  });

  // 隠し要素: ロゴを10回タップすると、くるりと回って Helsinki スキンになる (設定からも切り替えられる)
  app.post('/settings/helsinki/unlock', async (req, res) => {
    // はじめて → そのまま Helsinki になる。解放済みなら、もう一度10回タップするたびに kofun ⇄ Helsinki を切り替える
    const cur = Number(req.me.helsinki); const next = cur === 2 ? 1 : 2;
    await db.run('UPDATE users SET helsinki = ? WHERE id = ?', [next, req.me.id]);
    res.set('Cache-Control', 'no-store').json({ ok: true, fresh: cur === 0, skin: next === 2 ? 'helsinki' : 'kofun' });
  });
  // プロフィールの飾り (アイコンの輪・エフェクト・フレーム・ネームプレート)
  app.post('/settings/fx3d', (req, res) => {
    res.cookie('kofun_fx3d', req.body?.mode === '0' ? '0' : '1', { sameSite: 'lax', maxAge: 365 * 24 * 3600 * 1000 });
    res.redirect('/settings');
  });

  app.post('/settings/decor', async (req, res) => {
    const lv = req.me.is_admin ? 99 : K.level((await db.get('SELECT kp FROM users WHERE id = ?', [req.me.id])).kp || 0);
    // 解放前のものは選べない (すでに選んでいるものは、そのまま使える)
    const get = (k) => { const x = String(req.body?.[k] || ''); return valid(k, x) && (lv >= K.unlockLevel(k, x) || x === req.me[k]) ? x : req.me[k] || ''; };
    await db.run('UPDATE users SET deco = ?, fx = ?, frame = ?, plate = ? WHERE id = ?', [get('deco'), get('fx'), get('frame'), get('plate'), req.me.id]);
    flash(res, 'ok', 'プロフィールの飾りを保存しました。');
    res.redirect('/settings');
  });

  app.post('/settings/like-word', async (req, res) => {
    await db.run('UPDATE users SET like_word = ? WHERE id = ?', [req.body?.mode === 'plain' ? 1 : 0, req.me.id]);
    res.redirect('/settings');
  });

  app.post('/settings/skin', async (req, res) => {
    if (!req.me.helsinki) return res.redirect('/settings');
    await db.run('UPDATE users SET helsinki = ? WHERE id = ?', [req.body?.skin === 'helsinki' ? 2 : 1, req.me.id]);
    res.redirect('/settings');
  });

  app.post('/settings/avatar', async (req, res) => {
    const img = decodeImage(req.body.avatar);
    if (!img) { flash(res, 'error', '画像を読み込めませんでした。'); return res.redirect('/settings'); }
    await replaceAvatar(req.me.id, req.me.avatar_media_id, img);
    flash(res, 'ok', 'アイコンを変更しました。');
    res.redirect('/settings');
  });

  app.post('/settings/username', async (req, res) => {
    const back = (msg) => { flash(res, 'error', msg); return res.redirect('/settings'); };
    const username = normalizeUsername(req.body.username);
    if (!USERNAME_RE.test(username)) return back('ユーザー名は、文字・数字・_ で 1〜20 文字にしてください。');
    if (username === req.me.username) return back('いまと同じIDです。');
    const result = await db.transaction(async (tx) => {
      const { n } = await tx.get('SELECT COUNT(*) AS n FROM username_changes WHERE user_id = ? AND changed_at >= ?', [req.me.id, dayStart()]);
      if (n >= MAX_RENAMES_PER_DAY) return { error: 'limit' };
      const lower = username.toLowerCase();
      // 自分の名前の大文字小文字だけを変えるのはOK。ほかの人と同じ名前はだめ
      if ((await tx.all('SELECT username FROM users WHERE id != ?', [req.me.id])).some((u) => u.username.toLowerCase() === lower)) return { error: 'taken' };
      await tx.run('INSERT INTO username_changes (user_id, old_name) VALUES (?, ?)', [req.me.id, req.me.username]);
      await tx.run('UPDATE users SET username = ? WHERE id = ?', [username, req.me.id]);
      return {};
    });
    if (result.error === 'limit') return back(`IDを変えられるのは、1日 ${MAX_RENAMES_PER_DAY} 回までです。明日(日本時間0時以降)にまた変えられます。`);
    if (result.error === 'taken') return back('そのIDはすでに使われています。');
    flash(res, 'ok', `IDを @${username} に変更しました。`);
    res.redirect('/settings');
  });

  const replaceHeader = async (userId, oldMediaId, img) => {
    const stmts = [];
    if (img) {
      stmts.push(['INSERT INTO media (user_id, mime, data) VALUES (?, ?, ?)', [userId, img.mime, img.data]]);
      stmts.push(['UPDATE users SET header_media_id = last_insert_rowid() WHERE id = ?', [userId]]);
    } else {
      stmts.push(['UPDATE users SET header_media_id = NULL WHERE id = ?', [userId]]);
    }
    if (oldMediaId) stmts.push(['DELETE FROM media WHERE id = ?', [oldMediaId]]);
    await db.batch(stmts);
  };
  app.post('/settings/header', async (req, res) => {
    const img = decodeImage(req.body.header);
    if (!img) { flash(res, 'error', '画像を読み込めませんでした。'); return res.redirect('/settings'); }
    await replaceHeader(req.me.id, req.me.header_media_id, img);
    flash(res, 'ok', 'ヘッダー画像を変更しました。');
    res.redirect('/settings');
  });
  app.post('/settings/header/delete', async (req, res) => {
    await replaceHeader(req.me.id, req.me.header_media_id, null);
    flash(res, 'ok', 'ヘッダー画像を削除しました。');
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

  app.post('/settings/privacy', async (req, res) => {
    const priv = req.body.private === '1' ? 1 : 0;
    const args = { me: req.me.id };
    const stmts = [['UPDATE users SET is_private = :p WHERE id = :me', { ...args, p: priv }]];
    if (!priv) { // 公開に戻したら、待っていたリクエストはそのまま承認する
      stmts.push(['INSERT OR IGNORE INTO follows (follower_id, followee_id) SELECT requester_id, target_id FROM follow_requests WHERE target_id = :me', args]);
      stmts.push(["DELETE FROM notifications WHERE type = 'follow_request' AND user_id = :me", args]);
      stmts.push(['DELETE FROM follow_requests WHERE target_id = :me', args]);
    }
    await db.batch(stmts);
    flash(res, 'ok', priv ? '非公開アカウントにしました。' : '公開アカウントにしました。');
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
