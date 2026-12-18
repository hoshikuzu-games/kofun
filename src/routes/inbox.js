// 通知・メッセージ (DM)
const { messageFor } = require('../push');
const { parseImages } = require('../media');
const { canSee, blockedWith, actorVisible } = require('../visibility');

module.exports = (app, { db, v, flash, render, notFound, push, forgetSessions, normalizeUsername }) => {
  const LABELS = {
    like: 'があなたのはにわにいいねしました',
    repost: 'があなたのはにわを並べました',
    quote: 'があなたのはにわを引用しました',
    reply: 'があなたに返信しました',
    mention: 'があなたをメンションしました',
    follow: 'があなたをフォローしました',
    post: 'がはにわを立てました',
    follow_request: 'があなたにフォローリクエストを送りました',
    follow_accepted: 'があなたのフォローリクエストを承認しました',
    match: 'とマッチしました。メッセージを送ってみましょう',
  };
  const ICONS = { post: 'bell', like: 'heart', repost: 'repost', quote: 'quote', reply: 'reply', mention: 'at', follow: 'follow', follow_request: 'follow', follow_accepted: 'follow', match: 'heart' };

  app.get('/notifications', async (req, res) => {
    const before = Number.parseInt(req.query.before, 10) || null;
    const [rows] = await db.batch([[`
      SELECT n.*, a.username, a.display_name, a.avatar_media_id, a.verified,
        CASE WHEN p.id IS NOT NULL AND ${canSee('p.user_id', { mute: false })} THEN p.body END AS post_body
      FROM notifications n
      JOIN users a ON a.id = n.actor_id AND a.is_active = 1 AND ${actorVisible('a.id')}
      LEFT JOIN posts p ON p.id = n.post_id
      WHERE n.user_id = :me ${before ? 'AND n.id < :before' : ''}
      ORDER BY n.id DESC LIMIT 51`, { me: req.me.id, ...(before ? { before } : {}) }],
    ['UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.me.id]]]);
    const items = rows.slice(0, 50);
    forgetSessions(); // 既読にしたので、未読の数を覚え直す
    req.counts.notifications = 0;
    render(req, res, '通知', `<h1>通知</h1>
      <a href="/settings#push" class="card push-hint" data-push-hint hidden>${v.icon('bell')}スマホにも通知を届けるには、ここから設定してください</a>
      ${items.length ? `<ul class="notifications">${items.map((n) => {
        const href = n.type === 'follow_request' ? '/follow-requests' : n.type === 'match' ? `/messages/${v.esc(n.username)}` : n.post_id ? `/posts/${n.post_id}` : `/u/${v.esc(n.username)}`;
        const snippet = n.post_body ? [...n.post_body].slice(0, 80).join('') : '';
        return `<li class="${n.is_read ? '' : 'unread'}">
          <span class="n-icon n-${v.esc(n.type)}">${ICONS[n.type] ? v.icon(ICONS[n.type]) : ''}</span>
          <a href="/u/${v.esc(n.username)}">${v.avatar(n, 'small')}</a>
          <div class="grow">
            <a href="${href}" class="n-text"><b>${v.esc(n.display_name)}${v.check(n)}</b> ${LABELS[n.type] || ''}</a>
            ${snippet ? `<p class="snippet">${v.esc(snippet)}</p>` : ''}
            <span class="hint">${v.formatTime(n.created_at)}</span>
          </div></li>`;
      }).join('')}</ul>
      ${rows.length > 50 ? `<p class="more"><a href="/notifications?before=${items[items.length - 1].id}">もっと見る</a></p>` : ''}`
      : '<p class="empty">通知はまだありません。</p>'}`);
  });

  // ---- メッセージ ----
  app.get('/messages', async (req, res) => {
    const convos = await db.all(`
      WITH mine AS (
        SELECT id, CASE WHEN sender_id = :me THEN recipient_id ELSE sender_id END AS other_id
        FROM messages WHERE sender_id = :me OR recipient_id = :me
      ), latest AS (SELECT other_id, MAX(id) AS last_id FROM mine GROUP BY other_id)
      SELECT u.username, u.display_name, u.avatar_media_id, u.verified, m.body, m.created_at, m.sender_id, m.is_read,
        (SELECT COUNT(*) FROM messages x WHERE x.sender_id = u.id AND x.recipient_id = :me AND x.is_read = 0) AS unread
      FROM latest JOIN users u ON u.id = latest.other_id AND u.is_active = 1 AND NOT ${blockedWith('u.id')}
      JOIN messages m ON m.id = latest.last_id
      ORDER BY latest.last_id DESC`, { me: req.me.id });
    const members = await db.all(`SELECT username, display_name FROM users WHERE is_active = 1 AND id != :me AND NOT ${blockedWith('users.id')} ORDER BY display_name`, { me: req.me.id });
    render(req, res, 'メッセージ', `<h1>メッセージ</h1>
      <form method="get" action="/messages/new" class="row-form">
        <select name="to" required><option value="">新しいメッセージの相手を選ぶ…</option>
          ${members.map((m) => `<option value="${v.esc(m.username)}">${v.esc(m.display_name)} (@${v.esc(m.username)})</option>`).join('')}
        </select><button>開く</button>
      </form>
      ${convos.length ? `<ul class="members convos">${convos.map((c) => `
        <li class="${c.unread ? 'unread' : ''}"><a href="/messages/${v.esc(c.username)}" class="convo">
          ${v.avatar(c)}<div class="grow"><span class="name">${v.esc(c.display_name)}${v.check(c)}</span> <span class="handle">@${v.esc(c.username)}</span>
          <span class="hint right">${v.formatTime(c.created_at)}</span>
          <p class="snippet">${c.sender_id === req.me.id ? `<span class="read-mark${c.is_read ? ' on' : ''}">${c.is_read ? '既読' : '未読'}</span> あなた: ` : ''}${c.body ? v.esc([...c.body].slice(0, 60).join('')) : '(画像)'}</p></div>
          ${c.unread ? `<span class="count">${c.unread}</span>` : ''}</a></li>`).join('')}</ul>`
      : '<p class="empty">まだメッセージはありません。</p>'}`);
  });

  app.get('/messages/new', (req, res) => res.redirect(`/messages/${encodeURIComponent(String(req.query.to || ''))}`));

  // ブロックしている・されている相手とは、メッセージのやり取りができない
// 相手が自分をブロックしているなら、見つからないのではなく「ブロックされています」と出す
const blockedOrNotFound = async (req, res) => {
  const b = await db.get(`SELECT u.username FROM users u JOIN blocks k ON k.blocker_id = u.id AND k.blocked_id = :me
    WHERE u.username = :name AND u.is_active = 1`, { me: req.me.id, name: normalizeUsername(req.params.username) });
  if (!b) return notFound(req, res, '相手');
  return render(req, res, 'ブロックされています', `<section class="card narrow"><h1>ブロックされています</h1>
    <p class="empty">@${v.esc(b.username)} さんにブロックされているため、メッセージを送れません。</p><p><a href="/messages">メッセージ一覧へ</a></p></section>`, 403);
};
const partner = (req) => db.get(`SELECT * FROM users WHERE username = :name AND is_active = 1 AND id != :me AND NOT ${blockedWith('users.id')}`, { name: normalizeUsername(req.params.username), me: req.me.id });

  app.get('/messages/:username', async (req, res) => {
    const other = await partner(req);
    if (!other) return blockedOrNotFound(req, res);
    const [rows, , [{ n: unread }]] = await db.batch([
      [`SELECT * FROM messages
        WHERE (sender_id = :me AND recipient_id = :o) OR (sender_id = :o AND recipient_id = :me)
        ORDER BY id DESC LIMIT 200`, { me: req.me.id, o: other.id }],
      ['UPDATE messages SET is_read = 1 WHERE sender_id = ? AND recipient_id = ? AND is_read = 0', [other.id, req.me.id]],
      [`SELECT COUNT(*) AS n FROM messages m JOIN users x ON x.id = m.sender_id WHERE m.recipient_id = :me AND m.is_read = 0 AND x.is_active = 1 AND NOT ${blockedWith('x.id')}`, { me: req.me.id }],
    ]);
    const msgs = rows.reverse();
    const mm = msgs.length ? await db.all(`SELECT message_id, media_id FROM message_media WHERE message_id IN (${msgs.map(() => '?').join(',')}) ORDER BY position`, msgs.map((m) => m.id)) : [];
    const imgs = {}; for (const x of mm) (imgs[x.message_id] = imgs[x.message_id] || []).push(x.media_id);
    forgetSessions(); // 既読にしたので、未読の数を覚え直す
    req.counts.messages = unread;
    render(req, res, `${other.display_name} とのメッセージ`, `
      <p><a href="/messages">← メッセージ一覧</a></p>
      <div class="chat-head">${v.avatarLink(other)}<div><a href="/u/${v.esc(other.username)}" class="name">${v.esc(other.display_name)}${v.check(other)}</a> <span class="handle">@${v.esc(other.username)}</span></div></div>
      <section class="chat" data-chat>
        ${msgs.map((m) => `<div class="msg ${m.sender_id === req.me.id ? 'mine' : ''}">
          ${m.body ? `<div class="bubble">${v.renderBody(m.body)}</div>` : ''}${imgs[m.id] ? `<div class="dm-media">${v.mediaGrid(imgs[m.id].join(','))}</div>` : ''}<span class="hint">${m.sender_id === req.me.id ? `<span class="read-mark${m.is_read ? ' on' : ''}">${m.is_read ? '既読' : '未読'}</span> ` : ''}${v.formatTime(m.created_at)}</span></div>`).join('') || '<p class="empty">最初のメッセージを送ってみましょう。</p>'}
      </section>
      <form method="post" action="/messages/${v.esc(other.username)}" class="composer chat-form" data-composer>
        <div class="previews" data-previews></div>
        <textarea name="body" maxlength="1000" rows="2" placeholder="メッセージを入力 (Ctrl+Enter で送信)"></textarea>
        <div class="row"><label class="attach tool" title="画像を送る (4枚まで)">${v.icon('image')}<input type="file" accept="image/*" multiple data-images hidden></label><span class="hint">相手とあなただけが見られます</span><button>送信</button></div>
      </form>`);
  });

  app.post('/messages/:username', async (req, res) => {
    const other = await partner(req);
    if (!other) return blockedOrNotFound(req, res);
    const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim();
    const { images, error } = parseImages(req.body.images);
    if (error) flash(res, 'error', error);
    else if ((!body && !images.length) || [...body].length > 1000) {
      flash(res, 'error', images.length ? 'メッセージは 1000 文字までです。' : 'メッセージは 1〜1000 文字にしてください。');
    } else {
      const a = { me: req.me.id, to: other.id, body };
      const stmts = [['INSERT INTO messages (sender_id, recipient_id, body) VALUES (:me, :to, :body)', a]];
      images.forEach((img, i) => {
        stmts.push(['INSERT INTO media (user_id, mime, data) VALUES (:me, :mime, :data)', { me: a.me, mime: img.mime, data: img.data }]);
        stmts.push(['INSERT INTO message_media (message_id, media_id, position) VALUES ((SELECT MAX(id) FROM messages WHERE sender_id = :me), last_insert_rowid(), :i)', { me: a.me, i }]);
      });
      await db.batch(stmts);
      push.toUsers([other.id], messageFor('dm', req.me, { body: body || '画像を送りました' }));
    }
    res.redirect(`/messages/${encodeURIComponent(other.username)}`);
  });
};
