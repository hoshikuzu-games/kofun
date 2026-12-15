// 管理者: 招待コードとメンバー管理
const crypto = require('node:crypto');

module.exports = (app, { db, v, auth, flash, render, requireAdmin }) => {
  app.get('/admin', requireAdmin, async (req, res) => {
    const invites = await db.all(`
      SELECT i.*, u.username AS used_username FROM invites i LEFT JOIN users u ON u.id = i.used_by
      ORDER BY i.created_at DESC LIMIT 100`);
    const users = await db.all(`SELECT u.*, (SELECT COUNT(*) FROM posts WHERE user_id = u.id AND repost_of IS NULL) AS post_count
      FROM users u ORDER BY created_at ASC`);
    const now = Math.floor(Date.now() / 1000);
    const origin = `${req.protocol}://${req.get('host')}`;
    render(req, res, '管理', `
      <section class="card">
        <h1>招待コードを発行</h1>
        <form method="post" action="/admin/invites" class="row-form">
          <input name="note" maxlength="60" placeholder="メモ (誰に渡すか など)">
          <select name="days"><option value="1">1日有効</option><option value="7" selected>7日有効</option><option value="30">30日有効</option></select>
          <button>発行</button>
        </form>
        <table class="table">
          <thead><tr><th>コード</th><th>メモ</th><th>状態</th><th></th></tr></thead>
          <tbody>${invites.map((i) => {
            const open = !i.used_by && i.expires_at > now;
            const state = i.used_by ? `使用済み (@${v.esc(i.used_username)})` : open ? `未使用 · ${v.formatDate(i.expires_at)} まで` : '期限切れ';
            const link = `${origin}/register?code=${encodeURIComponent(i.code)}`;
            return `<tr class="${open ? '' : 'muted'}">
              <td><code>${v.esc(i.code)}</code>${open ? `<br><input class="copy" readonly value="${v.esc(link)}" title="クリックでコピー">` : ''}</td>
              <td>${v.esc(i.note)}</td><td>${state}</td>
              <td>${!i.used_by ? `<form method="post" action="/admin/invites/${encodeURIComponent(i.code)}/delete" class="inline"><button class="link danger">取消</button></form>` : ''}</td></tr>`;
          }).join('') || '<tr><td colspan="4" class="empty">まだありません</td></tr>'}</tbody>
        </table>
      </section>
      <section class="card">
        <h1>メンバー管理</h1>
        <table class="table">
          <thead><tr><th>ユーザー</th><th>投稿</th><th>状態</th><th></th></tr></thead>
          <tbody>${users.map((u) => `<tr class="${u.is_active ? '' : 'muted'}">
            <td><a href="/u/${v.esc(u.username)}">${v.esc(u.display_name)}${v.check(u)}</a> <span class="handle">@${v.esc(u.username)}</span>${u.is_admin ? ' <span class="badge">管理者</span>' : ''}
              <br><span class="hint">${v.formatDate(u.created_at)} 登録</span></td>
            <td>${u.post_count}</td>
            <td>${u.is_active ? '有効' : '停止中'}</td>
            <td class="nowrap">
              <form method="post" action="/admin/users/${u.id}/verify" class="inline"><button class="link">${u.verified ? 'チェックを外す' : '金チェックを付ける'}</button></form><br>
              ${u.id !== req.me.id ? `
              <form method="post" action="/admin/users/${u.id}/reset-password" class="inline" data-confirm="@${v.esc(u.username)} のパスワードを再設定しますか？"><button class="link">パスワード再設定</button></form><br>
              <form method="post" action="/admin/users/${u.id}/toggle" class="inline"><button class="link ${u.is_active ? 'danger' : ''}">${u.is_active ? '利用停止' : '再開'}</button></form>` : ''}</td>
          </tr>`).join('')}</tbody>
        </table>
      </section>`);
  });

  app.post('/admin/invites', requireAdmin, async (req, res) => {
    const days = [1, 7, 30].includes(Number(req.body.days)) ? Number(req.body.days) : 7;
    const note = String(req.body.note || '').trim().slice(0, 60);
    const code = auth.inviteCode();
    await db.run('INSERT INTO invites (code, created_by, note, expires_at) VALUES (?, ?, ?, unixepoch() + ?)', [code, req.me.id, note, days * 86400]);
    flash(res, 'ok', `招待コード ${code} を発行しました。登録リンクを相手に送ってください。`);
    res.redirect('/admin');
  });

  app.post('/admin/invites/:code/delete', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM invites WHERE code = ? AND used_by IS NULL', [req.params.code]);
    res.redirect('/admin');
  });

  app.post('/admin/users/:id/toggle', requireAdmin, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (id === req.me.id) return res.redirect('/admin');
    const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).send('Not Found');
    await db.run('UPDATE users SET is_active = ? WHERE id = ?', [user.is_active ? 0 : 1, id]);
    if (user.is_active) await db.run('DELETE FROM sessions WHERE user_id = ?', [id]); // 停止したら即ログアウト
    flash(res, 'ok', `@${user.username} を${user.is_active ? '利用停止' : '再開'}しました。`);
    res.redirect('/admin');
  });

  app.post('/admin/users/:id/verify', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user) return res.status(404).send('Not Found');
    await db.run('UPDATE users SET verified = ? WHERE id = ?', [user.verified ? 0 : 1, user.id]);
    flash(res, 'ok', `@${user.username} の金チェックを${user.verified ? '外しました' : '付けました'}。`);
    res.redirect('/admin');
  });

  // パスワードを忘れたメンバー用: 仮パスワードを発行して画面に1回だけ表示する
  app.post('/admin/users/:id/reset-password', requireAdmin, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user || id === req.me.id) return res.redirect('/admin');
    const temp = crypto.randomBytes(9).toString('base64url');
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [auth.hashPassword(temp), id]);
    await db.run('DELETE FROM sessions WHERE user_id = ?', [id]);
    flash(res, 'ok', `@${user.username} の仮パスワード: ${temp}  (この表示は1回だけです。本人に伝えて、ログイン後に設定から変えてもらってください)`);
    res.redirect('/admin');
  });
};
