// アカウントの凍結: 管理者が凍結すると、ログインも復活もできない。
// 本人はログイン画面から「申し立て」を送れ、管理者が認めたときだけ元に戻る。
const crypto = require('node:crypto');

const APPEAL_MAX = 1000;
const RETRY_SECONDS = 24 * 3600; // 認められなかったあと、次の申し立てまで
const TOKEN_SECONDS = 30 * 60; // ログインで本人と確かめてから、申し立てを送れる時間
const tokens = new Map(); // 申し立て用の一時的な鍵 → { userId, exp } (再起動で消えたら、もう一度ログインすればよい)

function issueToken(userId) {
  const now = Date.now();
  for (const [k, t] of tokens) if (t.exp < now) tokens.delete(k);
  const token = crypto.randomBytes(24).toString('base64url');
  tokens.set(token, { userId, exp: now + TOKEN_SECONDS * 1000 });
  return token;
}
function takeUser(token) {
  const t = tokens.get(String(token || ''));
  if (!t || t.exp < Date.now()) return null;
  return t.userId;
}

// 凍結中のアカウントでログインしようとしたときの画面
function frozenPage(v, user, token) {
  const now = Math.floor(Date.now() / 1000);
  const pending = !!user.appeal_at;
  const wait = user.appeal_rejected_at ? user.appeal_rejected_at + RETRY_SECONDS - now : 0;
  const form = pending ? `<p><b>申し立てを受け付けました。</b>管理者の確認を待っています (${v.formatDate(user.appeal_at)} に送信)。</p>
      <blockquote class="frozen-appeal">${v.esc(user.appeal)}</blockquote>`
    : wait > 0 ? `<p>前の申し立ては認められませんでした。あと約 ${Math.ceil(wait / 3600)} 時間たつと、もう一度送れます。</p>`
    : `${user.appeal_rejected_at ? '<p>前の申し立ては認められませんでした。もう一度送ることができます。</p>' : ''}
      <form method="post" action="/frozen/appeal" class="stack">
        <input type="hidden" name="token" value="${v.esc(token)}">
        <label>申し立て <span class="hint">(凍結を解いてほしい理由。${APPEAL_MAX}文字まで)</span>
          <textarea name="appeal" maxlength="${APPEAL_MAX}" rows="5" required></textarea></label>
        <button>管理者に送る</button>
      </form>`;
  return `<section class="card narrow frozen">
      <h1>このアカウントは凍結されています</h1>
      <p>@${v.esc(user.username)} は ${v.formatDate(user.frozen_at)} に管理者によって凍結されました。管理者が認めるまで、ログインも復活もできません。</p>
      ${user.freeze_reason ? `<p class="hint">理由: ${v.esc(user.freeze_reason)}</p>` : ''}
      ${form}
      <p class="hint"><a href="/login">ログイン画面に戻る</a></p>
    </section>`;
}

module.exports = (app, { db, v, flash, render, requireAdmin, logAccess }) => {
  // 本人: 申し立てを送る (ログイン時に渡した一時的な鍵で本人と確かめる)
  app.post('/frozen/appeal', async (req, res) => {
    const userId = takeUser(req.body?.token);
    const user = userId && await db.get('SELECT * FROM users WHERE id = ?', [userId]);
    if (!user || !user.frozen_at) { flash(res, 'error', 'もう一度ログインしてから送ってください。'); return res.redirect('/login'); }
    const text = String(req.body?.appeal || '').replace(/\r\n/g, '\n').trim().slice(0, APPEAL_MAX);
    const now = Math.floor(Date.now() / 1000);
    if (!user.appeal_at && text && !(user.appeal_rejected_at && user.appeal_rejected_at + RETRY_SECONDS > now)) {
      await db.run('UPDATE users SET appeal = ?, appeal_at = ? WHERE id = ? AND appeal_at IS NULL', [text, now, user.id]);
      await logAccess(req, user.id, '凍結の申し立て');
    }
    const fresh = await db.get('SELECT * FROM users WHERE id = ?', [user.id]);
    render(req, res, 'アカウントの凍結', frozenPage(v, fresh, req.body.token));
  });

  // 管理者: 凍結する (同じ人の他のアカウントもまとめて凍結できる)
  app.post('/admin/users/:id/freeze', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user) return res.status(404).send('Not Found');
    if (user.id === req.me.id || user.is_admin) { flash(res, 'error', '管理者のアカウントは凍結できません。'); return res.redirect(`/admin/users/${user.id}`); }
    if (user.purged_at) { flash(res, 'error', '完全に削除されたアカウントは凍結できません。'); return res.redirect(`/admin/users/${user.id}`); }
    const reason = String(req.body?.reason || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
    const now = Math.floor(Date.now() / 1000);
    const ids = req.body?.group ? (await db.all('SELECT id FROM users WHERE COALESCE(group_id, id) = COALESCE(?, ?) AND is_admin = 0 AND purged_at IS NULL', [user.group_id, user.id])).map((r) => r.id) : [user.id];
    for (const id of ids) {
      await db.batch([
        ['UPDATE users SET is_active = 0, deleted_at = NULL, frozen_at = ?, freeze_reason = ?, appeal = NULL, appeal_at = NULL, appeal_rejected_at = NULL WHERE id = ?', [now, reason, id]],
        ['DELETE FROM sessions WHERE user_id = ?', [id]], // すぐにログアウトさせる
      ]);
    }
    flash(res, 'ok', `@${user.username} を凍結しました${ids.length > 1 ? ` (同じ人のアカウント ${ids.length}つ)` : ''}。`);
    res.redirect(`/admin/users/${user.id}`);
  });

  // 管理者: 認める (凍結を解く)。一緒に凍結した同じ人のアカウントも戻す
  app.post('/admin/users/:id/unfreeze', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user || !user.frozen_at) return res.redirect('/admin');
    const rows = await db.all('SELECT id FROM users WHERE COALESCE(group_id, id) = COALESCE(?, ?) AND frozen_at = ?', [user.group_id, user.id, user.frozen_at]);
    for (const { id } of rows) {
      await db.run('UPDATE users SET is_active = 1, frozen_at = NULL, freeze_reason = NULL, appeal = NULL, appeal_at = NULL, appeal_rejected_at = NULL WHERE id = ?', [id]);
    }
    flash(res, 'ok', `@${user.username} の凍結を解きました${rows.length > 1 ? ` (同じ人のアカウント ${rows.length}つ)` : ''}。`);
    res.redirect(req.body?.back === 'list' ? '/admin#frozen' : `/admin/users/${user.id}`);
  });

  // 管理者: 申し立てを認めない (凍結はそのまま。24時間たつと本人はもう一度送れる)
  app.post('/admin/users/:id/reject-appeal', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user || !user.frozen_at) return res.redirect('/admin');
    await db.run('UPDATE users SET appeal = NULL, appeal_at = NULL, appeal_rejected_at = ? WHERE id = ?', [Math.floor(Date.now() / 1000), user.id]);
    flash(res, 'ok', `@${user.username} の申し立てを認めませんでした。`);
    res.redirect(req.body?.back === 'list' ? '/admin#frozen' : `/admin/users/${user.id}`);
  });
};
module.exports.frozenPage = frozenPage;
module.exports.issueToken = issueToken;
