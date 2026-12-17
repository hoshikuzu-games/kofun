// 通報: 荒らし・嫌がらせ・スパムを、管理者に知らせる
const { messageFor } = require('../push');

const REASONS = { spam: 'スパム・宣伝', abuse: '嫌がらせ・攻撃', inappropriate: '不適切な内容', impersonate: 'なりすまし', other: 'その他' };

module.exports = (app, { db, v, flash, render, notFound, push }) => {
  const form = (req, res, kind, id, label, back) => render(req, res, '通報', `
    <section class="card narrow">
      <h1>通報する</h1>
      <p class="hint">${label}を、管理者に知らせます。通報したことは相手には伝わりません。</p>
      <form method="post" action="/report" class="stack">
        <input type="hidden" name="kind" value="${kind}"><input type="hidden" name="target" value="${v.esc(id)}"><input type="hidden" name="back" value="${v.esc(back)}">
        <label>理由<select name="reason">${Object.entries(REASONS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <label>くわしく(任意)<textarea name="note" maxlength="200" rows="3"></textarea></label>
        <button>通報する</button> <a class="button secondary" href="${v.esc(back)}">やめる</a>
      </form>
    </section>`);

  app.get('/report/post/:id', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const p = await db.get('SELECT p.id, p.user_id, u.username FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?', [id]);
    if (!p || p.user_id === req.me.id) return notFound(req, res, 'はにわ');
    form(req, res, 'post', String(id), `@${v.esc(p.username)} さんのはにわ`, `/posts/${id}`);
  });
  app.get('/report/user/:name', async (req, res) => {
    const u = await db.get('SELECT id, username FROM users WHERE username = ?', [String(req.params.name).toLowerCase()]);
    if (!u || u.id === req.me.id) return notFound(req, res, 'ユーザー');
    form(req, res, 'user', u.username, `@${v.esc(u.username)} さん`, `/u/${u.username}`);
  });

  app.post('/report', async (req, res) => {
    const kind = req.body.kind === 'user' ? 'user' : 'post';
    const reason = REASONS[req.body.reason] ? String(req.body.reason) : 'other';
    const note = String(req.body.note || '').trim().slice(0, 200);
    let target; let owner; let back;
    if (kind === 'post') {
      const p = await db.get('SELECT id, user_id FROM posts WHERE id = ?', [Number.parseInt(req.body.target, 10)]);
      if (!p || p.user_id === req.me.id) return notFound(req, res, 'はにわ');
      target = String(p.id); owner = p.user_id; back = `/posts/${p.id}`;
    } else {
      const u = await db.get('SELECT id, username FROM users WHERE username = ?', [String(req.body.target || '').toLowerCase()]);
      if (!u || u.id === req.me.id) return notFound(req, res, 'ユーザー');
      target = String(u.id); owner = u.id; back = `/u/${u.username}`;
    }
    const dup = await db.get('SELECT id FROM reports WHERE reporter_id = ? AND kind = ? AND target = ?', [req.me.id, kind, target]);
    if (dup) { flash(res, 'ok', 'すでに通報しています。管理者が確認します。'); return res.redirect(back); }
    await db.run('INSERT INTO reports (reporter_id, kind, target, owner_id, reason, note) VALUES (?, ?, ?, ?, ?, ?)', [req.me.id, kind, target, owner, reason, note]);
    const admins = await db.all('SELECT id FROM users WHERE is_admin = 1 AND is_active = 1');
    if (admins.length) push.toUsers(admins.map((a) => a.id), messageFor('report', req.me, { url: '/admin#reports', body: REASONS[reason] }));
    flash(res, 'ok', '通報しました。管理者が確認します。');
    res.redirect(back);
  });

  // 管理者: 通報の一覧と対応
  app.post('/admin/reports/:id/done', async (req, res) => {
    if (!req.me.is_admin) return res.status(404).send('Not Found');
    await db.run("UPDATE reports SET status = 'done', handled_by = ?, handled_at = unixepoch() WHERE id = ?", [req.me.id, Number.parseInt(req.params.id, 10)]);
    res.redirect('/admin#reports');
  });
};
module.exports.REASONS = REASONS;
