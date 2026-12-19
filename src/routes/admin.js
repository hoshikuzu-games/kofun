// 管理者: 招待コードとメンバー管理
const crypto = require('node:crypto');
const { describeUA, reverseHost } = require('../device');
const { ipDebug } = require('../clientip');

module.exports = (app, { db, v, auth, flash, render, requireAdmin }) => {
  app.get('/admin', requireAdmin, async (req, res) => {
    const invites = await db.all(`
      SELECT i.*,
        (SELECT group_concat(username, ' @') FROM users u WHERE u.invite_code = i.code OR (u.invite_code IS NULL AND u.id = i.used_by)) AS used_names
      FROM invites i ORDER BY i.created_at DESC LIMIT 100`);
    const recent = await db.all(`SELECT l.*, u.username FROM login_log l JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 30`);
    const users = await db.all(`SELECT u.*, (SELECT COUNT(*) FROM posts WHERE user_id = u.id AND repost_of IS NULL) AS post_count,
      (SELECT COUNT(*) FROM users x WHERE COALESCE(x.group_id, x.id) = COALESCE(u.group_id, u.id)) AS same_person,
      (SELECT username FROM users g WHERE g.id = u.group_id AND u.group_id <> u.id) AS made_by
      FROM users u ORDER BY created_at ASC`);
    const reports = await db.all(`SELECT r.*, ru.username AS reporter, ou.username AS owner,
      (SELECT body FROM posts WHERE r.kind = 'post' AND id = CAST(r.target AS INTEGER)) AS post_body
      FROM reports r JOIN users ru ON ru.id = r.reporter_id JOIN users ou ON ou.id = r.owner_id
      WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 100`);
    const appeals = users.filter((u) => u.frozen_at && u.appeal_at).sort((a, b) => a.appeal_at - b.appeal_at);
    const { REASONS } = require('./reports');
    const now = Math.floor(Date.now() / 1000);
    const origin = `${req.protocol}://${req.get('host')}`;
    render(req, res, '管理', `
      <div class="control-center">
      <h1>管理</h1>
      <p class="center-sub"><b>${users.length}</b> メンバー <span>未対応の通報 <b>${reports.length}${reports.length === 100 ? '以上' : ''}</b> 件</span>${appeals.length ? ` <span>凍結の申し立て <b>${appeals.length}</b> 件</span>` : ''}</p>
      ${appeals.length ? `<section class="card" id="frozen"><h2>凍結の申し立て</h2>
        <ul class="dev-list">${appeals.map((u) => `<li><b>${v.esc(u.display_name)}</b> <span class="handle">@${v.esc(u.username)}</span> <span class="hint">${v.formatDate(u.appeal_at)} · 凍結の理由: ${v.esc(u.freeze_reason || 'なし')}</span>
          <blockquote class="frozen-appeal">${v.esc(u.appeal)}</blockquote>
          <form method="post" action="/admin/users/${u.id}/unfreeze" class="inline" data-confirm="@${v.esc(u.username)} の凍結を解きますか？"><input type="hidden" name="back" value="list"><button>認める (凍結を解く)</button></form>
          <form method="post" action="/admin/users/${u.id}/reject-appeal" class="inline"><input type="hidden" name="back" value="list"><button class="secondary">認めない</button></form></li>`).join('')}</ul></section>` : ''}
      <label class="pref-find" hidden>${v.icon('search')}<input type="search" aria-label="管理項目を検索" placeholder="管理項目を検索" autocomplete="off"></label>
      <p class="empty" data-no-pref hidden>一致する項目がありません。</p>
      <section class="pref-group"><h2>コミュニティ</h2>
      <details class="pref" id="members">
        <summary>${v.icon('users')}<span><b>メンバー管理</b><small>名前・IDの検索、バッジ、利用停止、端末の確認</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <input type="search" data-member-filter hidden placeholder="名前・IDでメンバーを検索" aria-label="名前・IDでメンバーを検索">
        <p class="empty" data-no-member hidden>該当するメンバーがいません。</p>
        <table class="table">
          <thead><tr><th>ユーザー</th><th>はにわ</th><th>状態</th><th></th></tr></thead>
          <tbody>${users.map((u) => `<tr class="${u.is_active ? '' : 'muted'}">
            <td><a href="/u/${v.esc(u.username)}">${v.esc(u.display_name)}${v.check(u)}</a> <span class="handle">@${v.esc(u.username)}</span>${u.is_admin ? ' <span class="badge">管理者</span>' : ''}${u.same_person > 1 ? ` <span class="badge">同じ人のアカウント ${u.same_person}つ</span>` : ''}${u.is_private ? ' <span class="badge">鍵</span>' : ''}
              <br><span class="hint">${v.formatDate(u.created_at)} 登録${u.made_by ? ` · 作成元: <a href="/u/${v.esc(u.made_by)}">@${v.esc(u.made_by)}</a> (1つ目のアカウント)` : ''}</span></td>
            <td data-label="はにわ">${u.post_count}</td>
            <td data-label="状態">${u.frozen_at ? (u.appeal_at ? '<b>凍結中 (申し立てあり)</b>' : '凍結中') : u.is_active ? '有効' : u.purged_at ? '削除済み(完全)' : u.deleted_at ? '本人が削除' : '停止中'}</td>
            <td class="nowrap"><a href="/admin/users/${u.id}">操作・バッジ</a><br><a href="/admin/users/${u.id}/devices">端末・ログイン</a></td>
          </tr>`).join('')}</tbody>
        </table>
        </div>
      </details>
      <details class="pref" id="invites">
        <summary>${v.icon('follow')}<span><b>招待コードを発行</b><small>招待リンクの作成・コピー・停止</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <form method="post" action="/admin/invites" class="row-form">
          <input aria-label="招待メモ" name="note" maxlength="60" placeholder="メモ (どこに貼るか など)">
          <select aria-label="利用人数" name="uses"><option value="0" selected>何人でも使える</option><option value="1">1人だけ</option></select>
          <select aria-label="有効期間" name="days"><option value="1">1日有効</option><option value="7" selected>7日有効</option><option value="30">30日有効</option><option value="0">無期限</option></select>
          <button>発行</button>
        </form>
        <p class="hint">「何人でも使える」コードは、有効期限まで何人でも登録できます。リンクを広めすぎないように注意してください。止めたいときは「停止」を押します。</p>
        <table class="table">
          <thead><tr><th>コード</th><th>メモ</th><th>状態</th><th></th></tr></thead>
          <tbody>${invites.map((i) => {
            const full = i.max_uses !== null && i.use_count >= i.max_uses;
            const open = !full && i.expires_at > now;
            const limit = i.max_uses === null ? '何人でも' : `${i.max_uses}人まで`;
            const until = i.expires_at > now + 50 * 365 * 86400 ? '無期限' : `${v.formatDate(i.expires_at)} まで`;
            const state = open ? `有効 · ${limit} · ${until}` : full ? '使用済み' : '停止 / 期限切れ';
            const link = `${origin}/register?code=${encodeURIComponent(i.code)}`;
            return `<tr class="${open ? '' : 'muted'}">
              <td><code>${v.esc(i.code)}</code>${open ? `<br><input class="copy" readonly value="${v.esc(link)}" title="クリックでコピー">` : ''}</td>
              <td>${v.esc(i.note)}</td>
              <td>${state}<br><span class="hint">${i.use_count}人が登録${i.used_names ? `: @${v.esc(i.used_names)}` : ''}</span></td>
              <td>${open ? `<form method="post" action="/admin/invites/${encodeURIComponent(i.code)}/delete" class="inline" data-confirm="この招待コードを停止しますか？ (登録済みの人はそのまま使えます)"><button class="link danger">停止</button></form>` : ''}</td></tr>`;
          }).join('') || '<tr><td colspan="4" class="empty">まだありません</td></tr>'}</tbody>
        </table>
        </div>
      </details>
      <details class="pref" id="reports">
        <summary>${v.icon('shield')}<span><b>通報${reports.length ? ` (${reports.length})` : ''}</b><small>未対応の通報を確認・対応</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        ${reports.length ? reports.map((r) => `<div class="report-item">
          <p><b>${v.esc(REASONS[r.reason] || r.reason)}</b> ・ @${v.esc(r.reporter)} さんが、@${v.esc(r.owner)} さんの${r.kind === 'post' ? `<a href="/posts/${v.esc(r.target)}">はにわ</a>` : `<a href="/u/${v.esc(r.owner)}">アカウント</a>`}を通報 <span class="hint">${v.formatDate(r.created_at)}</span></p>
          ${r.post_body ? `<blockquote class="hint">${v.esc(r.post_body.slice(0, 120))}</blockquote>` : ''}${r.note ? `<p class="hint">${v.esc(r.note)}</p>` : ''}
          <div class="draw-row"><form method="post" action="/admin/reports/${r.id}/done" class="inline"><button class="secondary">対応済みにする</button></form>
          ${r.kind === 'post' ? `<form method="post" action="/posts/${v.esc(r.target)}/delete" class="inline" data-confirm="このはにわを削除しますか？"><button class="secondary danger">はにわを削除</button></form>` : ''}</div></div>`).join('') : '<p class="empty">未対応の通報はありません。</p>'}
        </div>
      </details>
      <a class="pref-link" href="/admin/roles">${v.icon('user')}<span><b>ロール(肩書き)</b><small>ロールを作成・削除</small></span>${v.icon('back')}</a>
      </section>
      <section class="pref-group"><h2>ログインとアクセス</h2>
      <details class="pref" id="recent">
        <summary>${v.icon('clock')}<span><b>最近のログイン</b><small>端末・ブラウザ・IPアドレスの記録</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <p class="hint">いつ・どのアカウントが・どの端末とブラウザ・どのIPから入ったか (新しい順 30件)。身元の分からない人は、ここやメンバー管理の「端末を見る」で調べられます。</p>
        <ul class="dev-list">${recent.map((l) => { const d = describeUA(l.ua); return `<li><b>${v.esc(d.device)}</b> <span class="hint">${v.esc(d.browser)}</span>
          <div><a href="/admin/users/${l.user_id}/devices">@${v.esc(l.username)}</a> · ${v.esc(l.kind)} · <code>${v.esc(l.ip || '不明')}</code></div>
          <div class="hint">${v.formatDate(l.created_at)}</div></li>`; }).join('') || '<li class="empty">まだ記録がありません (この機能の導入後のログインから記録されます)</li>'}</ul>
        </div>
      </details>
      <a class="pref-link" href="/admin/ips">${v.icon('block')}<span><b>禁止しているIP</b><small>一覧の確認・禁止の解除</small></span>${v.icon('back')}</a>
      <details class="pref" id="ip-debug">
        <summary>${v.icon('gear')}<span><b>IPの取れ方 (確認用)</b><small>自分の接続情報を確認</small></span>${v.icon('back')}</summary>
        <div class="pref-body">
        <p class="hint">いまあなたの端末がこのサーバーにどう見えているか。「使われるIP」があなたの回線のIPなら、正しく取れています。全員が同じIPなら、中継サーバーのIPが表示されている可能性があります。</p>
        <ul class="dev-list">${Object.entries(ipDebug(req)).map(([k, val]) => `<li><b>${v.esc(k)}</b><div><code>${v.esc(val || '(なし)')}</code></div></li>`).join('')}</ul>
        </div>
      </details>
      </section>
    </div>`);
  });

  // メンバー1人ぶんの操作 (バッジ・表示フォロワー・パスワード再設定・利用停止)。一覧は狭い画面で崩れるので、ここに分けた
  // ロール (肩書き): 管理者が作って、メンバーに付ける。プロフィールに色つきで出る
  const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  app.get('/admin/roles', requireAdmin, async (req, res) => {
    const rows = await db.all('SELECT r.*, (SELECT COUNT(*) FROM user_roles WHERE role_id = r.id) AS n FROM roles r ORDER BY r.id');
    render(req, res, 'ロール', `<section class="card narrow"><h1>ロール</h1><p><a href="/admin">← 管理に戻る</a></p>
      <p class="hint">メンバーに付ける肩書きです。プロフィールに色つきで表示されます。付けるのは、各メンバーの「操作・バッジ」の画面からです。</p>
      <ul class="dev-list">${rows.map((r) => `<li><span class="role" style="--rc:${v.esc(r.color)}">${v.esc(r.name)}</span> <span class="hint">${r.n}人</span>
        <form method="post" action="/admin/roles/${r.id}/delete" class="inline" data-confirm="ロール「${v.esc(r.name)}」を削除しますか？ 付いている人からも外れます。"><button class="link danger">削除</button></form></li>`).join('') || '<li class="hint">まだありません。</li>'}</ul>
      <form method="post" action="/admin/roles" class="stack"><label>ロールの名前<input name="name" maxlength="16" required placeholder="例: 長老"></label><label>色<input name="color" type="color" value="#7a5c3e"></label><button>ロールを作る</button></form></section>`);
  });
  app.post('/admin/roles', requireAdmin, async (req, res) => {
    const name = [...String(req.body?.name || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').trim()].slice(0, 16).join('');
    const color = COLOR_RE.test(req.body?.color || '') ? req.body.color : '#7a5c3e';
    if (!name) flash(res, 'error', 'ロールの名前を入れてください。');
    else if ((await db.run('INSERT OR IGNORE INTO roles (name, color) VALUES (?, ?)', [name, color])).changes) flash(res, 'ok', `ロール「${name}」を作りました。`);
    else flash(res, 'error', '同じ名前のロールがあります。');
    res.redirect('/admin/roles');
  });
  app.post('/admin/roles/:id/delete', requireAdmin, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    await db.batch([['DELETE FROM user_roles WHERE role_id = ?', [id]], ['DELETE FROM roles WHERE id = ?', [id]]]);
    flash(res, 'ok', 'ロールを削除しました。'); res.redirect('/admin/roles');
  });
  app.post('/admin/users/:id/roles', requireAdmin, async (req, res) => {
    const uid = Number.parseInt(req.params.id, 10); if (!(await db.get('SELECT 1 FROM users WHERE id = ?', [uid]))) return res.status(404).send('Not Found');
    const want = [].concat(req.body?.role || []).map((x) => Number.parseInt(x, 10)).filter(Number.isInteger);
    const valid = (await db.all('SELECT id FROM roles')).map((r) => r.id).filter((id) => want.includes(id));
    await db.batch([['DELETE FROM user_roles WHERE user_id = ?', [uid]], ...valid.map((id) => ['INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [uid, id]])]);
    flash(res, 'ok', 'ロールを保存しました。'); res.redirect(`/admin/users/${uid}`);
  });

  app.get('/admin/users/:id', requireAdmin, async (req, res) => {
    const u = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!u) return res.status(404).send('Not Found');
    const allRoles = await db.all('SELECT * FROM roles ORDER BY id'); const mine = new Set((await db.all('SELECT role_id FROM user_roles WHERE user_id = ?', [u.id])).map((r) => r.role_id));
    const roleForm = `<form method="post" action="/admin/users/${u.id}/roles" class="stack"><b>ロール</b>${allRoles.map((r) => `<label class="check"><input type="checkbox" name="role" value="${r.id}"${mine.has(r.id) ? ' checked' : ''}> <span class="role" style="--rc:${v.esc(r.color)}">${v.esc(r.name)}</span></label>`).join('') || '<span class="hint">ロールがまだありません。</span>'}<button>ロールを保存</button> <a href="/admin/roles">ロールを作る・消す</a></form>`;
    render(req, res, 'メンバーの操作', `
      <section class="card manage">
        <h1>${v.esc(u.display_name)}${v.check(u)} <span class="handle">@${v.esc(u.username)}</span></h1>
        <p><a href="/admin">← 管理にもどる</a> · <a href="/admin/users/${u.id}/devices">端末・ログインを見る</a></p>
        ${roleForm}
        <h2>バッジ</h2><div class="manage-list">
              <form method="post" action="/admin/users/${u.id}/verify" class="inline"><input type="hidden" name="back" value="1"><button class="link">${u.verified % 10 === 1 ? '金チェックを外す' : '金チェックを付ける'}</button></form>
          <form method="post" action="/admin/users/${u.id}/verify" class="inline"><input type="hidden" name="back" value="1"><input type="hidden" name="kind" value="kofun"><button class="link">${u.verified % 10 === 2 ? '古墳バッジを外す' : '古墳バッジ(緑)を付ける'}</button></form>
          <form method="post" action="/admin/users/${u.id}/verify" class="inline"><input type="hidden" name="back" value="1"><input type="hidden" name="kind" value="blue"><button class="link">${u.verified % 10 === 3 ? '青チェックを外す' : '青チェックを付ける'}</button></form>
          <form method="post" action="/admin/users/${u.id}/verify" class="inline"><input type="hidden" name="back" value="1"><input type="hidden" name="kind" value="ai"><button class="link">${u.verified % 10 === 4 ? 'AIバッジを外す' : 'AIバッジを付ける'}</button></form>
          <form method="post" action="/admin/users/${u.id}/verify" class="inline"><input type="hidden" name="back" value="1"><select name="kind" aria-label="2つ目のバッジ"><option value="+0">2つ目: なし</option><option value="+1">2つ目: 金</option><option value="+2">2つ目: 古墳</option><option value="+3">2つ目: 青</option><option value="+4">2つ目: AI</option></select><button class="link">2つ目を設定</button></form>
          <h2>表示フォロワー数</h2>
          <form method="post" action="/admin/users/${u.id}/follower-bonus" class="inline"><input type="hidden" name="back" value="1"><input type="number" name="n" min="-1000000000" max="1000000000" value="${u.follower_bonus || 0}" style="width:7em" aria-label="表示だけ足すフォロワー数"><button class="link">表示を足す</button></form>
          ${u.id !== req.me.id ? `
          <h2>アカウントの管理</h2>
          <form method="post" action="/admin/users/${u.id}/reset-password" class="inline" data-confirm="@${v.esc(u.username)} のパスワードを再設定しますか？"><button class="link">パスワード再設定</button></form>
          ${u.frozen_at ? '' : `<form method="post" action="/admin/users/${u.id}/toggle" class="inline"><input type="hidden" name="back" value="1"><button class="link ${u.is_active ? 'danger' : ''}">${u.is_active ? '利用停止' : '再開'}</button></form>`}
          <h2>凍結</h2>
          ${u.frozen_at ? `<p><b>凍結中</b> (${v.formatDate(u.frozen_at)}〜)${u.freeze_reason ? ` · 理由: ${v.esc(u.freeze_reason)}` : ''}</p>
            ${u.appeal_at ? `<p>申し立て (${v.formatDate(u.appeal_at)}):</p><blockquote class="frozen-appeal">${v.esc(u.appeal)}</blockquote>
              <form method="post" action="/admin/users/${u.id}/reject-appeal" class="inline"><button class="link">申し立てを認めない</button></form>` : `<p class="hint">${u.appeal_rejected_at ? `前の申し立ては ${v.formatDate(u.appeal_rejected_at)} に認めませんでした。` : 'まだ申し立てはありません。'}</p>`}
            <form method="post" action="/admin/users/${u.id}/unfreeze" class="inline" data-confirm="@${v.esc(u.username)} の凍結を解きますか？"><button class="link">認める (凍結を解く)</button></form>`
          : u.is_admin ? '<p class="hint">管理者のアカウントは凍結できません。</p>' : `<p class="hint">凍結すると、すぐにログアウトされ、ログインも「削除したアカウントを復活」もできなくなります。本人はログイン画面から申し立てを送れ、管理者が認めるまで戻りません。</p>
            <form method="post" action="/admin/users/${u.id}/freeze" class="stack" data-confirm="@${v.esc(u.username)} を凍結しますか？">
              <label>理由 (本人に見せます。任意)<input name="reason" maxlength="200"></label>
              <label class="check"><input type="checkbox" name="group" value="1" checked> 同じ人の他のアカウントもまとめて凍結</label>
              <button class="danger">凍結する</button></form>`}` : ''}
        </div>
      </section>`);
  });

  // そのアカウントに入っている端末 (いまログイン中のもの) と、ログインの記録
  app.get('/admin/users/:id/devices', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user) return res.status(404).send('Not Found');
    const [sessions, log] = await Promise.all([
      db.all('SELECT rowid AS rid, ip, ua, created_at, last_seen, expires_at FROM sessions WHERE user_id = ? AND expires_at > unixepoch() ORDER BY COALESCE(last_seen, 0) DESC', [user.id]),
      db.all('SELECT * FROM login_log WHERE user_id = ? ORDER BY id DESC LIMIT 100', [user.id]),
    ]);
    // 同じIPから入ったことのある、ほかのアカウント (同じ家・同じ人かの手がかり)
    const ips = [...new Set([...sessions, ...log].map((r) => r.ip).filter(Boolean))].slice(0, 20);
    const others = {};
    for (const ip of ips) {
      const rows = await db.all(`SELECT DISTINCT u.username FROM (SELECT user_id FROM login_log WHERE ip = :ip UNION SELECT user_id FROM sessions WHERE ip = :ip) x JOIN users u ON u.id = x.user_id WHERE u.id <> :id`, { ip, id: user.id });
      others[ip] = rows.map((r) => r.username);
    }
    const ipCell = (ip) => `<code>${v.esc(ip || '不明')}</code>${others[ip]?.length ? `<br><span class="hint">同じIP: ${others[ip].map((n) => `@${v.esc(n)}`).join(' ')}</span>` : ''}`;
    // ---- 身元の手がかり ----
    const JST = 9 * 3600;
    const [inv, names, group, hours, span, follows, followers, dms, langs, ipStats] = await Promise.all([
      db.get(`SELECT i.code, i.note, i.created_at, c.username AS issuer FROM invites i LEFT JOIN users c ON c.id = i.created_by
        WHERE i.code = (SELECT invite_code FROM users WHERE id = :id) OR i.used_by = :id LIMIT 1`, { id: user.id }),
      db.all('SELECT old_name, changed_at FROM username_changes WHERE user_id = ? ORDER BY changed_at', [user.id]),
      db.all('SELECT id, username FROM users WHERE COALESCE(group_id, id) = COALESCE(?, ?) AND id <> ?', [user.group_id, user.id, user.id]),
      db.all(`SELECT CAST((t + ${JST}) % 86400 / 3600 AS INTEGER) AS h, COUNT(*) AS n FROM (
          SELECT created_at AS t FROM posts WHERE user_id = :id UNION ALL SELECT created_at FROM login_log WHERE user_id = :id AND kind NOT LIKE 'ログイン失敗%'
          UNION ALL SELECT created_at FROM messages WHERE sender_id = :id) GROUP BY h`, { id: user.id }),
      db.get('SELECT MIN(created_at) AS first_post, MAX(created_at) AS last_post, COUNT(*) AS n FROM posts WHERE user_id = ? AND repost_of IS NULL', [user.id]),
      db.all('SELECT u.username FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? ORDER BY f.created_at LIMIT 40', [user.id]),
      db.all('SELECT u.username FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? ORDER BY f.created_at LIMIT 40', [user.id]),
      db.all(`SELECT u.username, COUNT(*) AS n FROM (SELECT CASE WHEN sender_id = :id THEN recipient_id ELSE sender_id END AS o FROM messages
        WHERE sender_id = :id OR recipient_id = :id) m JOIN users u ON u.id = m.o GROUP BY m.o ORDER BY n DESC LIMIT 10`, { id: user.id }),
      db.all("SELECT lang, COUNT(*) AS n FROM login_log WHERE user_id = ? AND lang IS NOT NULL GROUP BY lang ORDER BY n DESC LIMIT 5", [user.id]),
      db.all('SELECT ip, COUNT(*) AS n, MIN(created_at) AS first, MAX(created_at) AS last FROM login_log WHERE user_id = ? AND ip IS NOT NULL GROUP BY ip ORDER BY last DESC LIMIT 15', [user.id]),
    ]);
    const hosts = {};
    await Promise.all(ipStats.map(async (r) => { hosts[r.ip] = await reverseHost(r.ip); }));
    const hmap = Object.fromEntries(hours.map((r) => [r.h, r.n])); const hmax = Math.max(1, ...hours.map((r) => r.n));
    const bars = Array.from({ length: 24 }, (_, h) => `<div class="hr" title="${h}時台: ${hmap[h] || 0}件"><i style="height:${Math.round(((hmap[h] || 0) / hmax) * 100)}%"></i><span>${h % 6 === 0 ? h : ''}</span></div>`).join('');
    const links = (ip) => { const p = String(ip).replace(/^::ffff:/, ''); return `<a href="https://ipinfo.io/${encodeURIComponent(p)}" target="_blank" rel="noopener noreferrer">調べる</a>`; };
        const profile = `
      <section class="card">
        <h1>身元の手がかり</h1>
        <ul class="dev-list">
          <li><b>登録</b><div class="hint">${v.formatDate(user.created_at)} に登録${inv ? ` ・ 招待コードのメモ「${v.esc(inv.note || '(なし)')}」 ・ コードを発行した人: ${inv.issuer ? `@${v.esc(inv.issuer)}` : '不明'} (${v.formatDate(inv.created_at)} 発行)` : ' ・ 招待コードの記録なし (管理者が作ったか、古い登録)'}</div>
            ${group.length ? `<div class="hint">同じ人のアカウント: ${group.map((g) => `@${v.esc(g.username)}`).join(' ')}</div>` : ''}</li>
          <li><b>名前の履歴</b><div class="hint">いまの表示名: ${v.esc(user.display_name)} / ID: @${v.esc(user.username)}${names.length ? ` ・ 以前のID: ${names.map((n) => `@${v.esc(n.old_name)} (${v.formatDate(n.changed_at)} まで)`).join('、')}` : ' ・ IDの変更履歴なし'}</div></li>
          <li><b>投稿</b><div class="hint">${span.n}件 ・ 最初 ${span.first_post ? v.formatDate(span.first_post) : '—'} ・ 最後 ${span.last_post ? v.formatDate(span.last_post) : '—'}</div></li>
          <li><b>活動している時間帯 (日本時間)</b><div class="hours">${bars}</div><div class="hint">投稿・ログイン・メッセージ送信の時刻から。生活リズム (学生か社会人か、海外か) の手がかり。</div></li>
          <li><b>つながり</b><div class="hint">フォロー中 (${follows.length}${follows.length >= 40 ? '+' : ''}): ${follows.map((f) => `@${v.esc(f.username)}`).join(' ') || 'なし'}</div>
            <div class="hint">フォロワー (${followers.length}${followers.length >= 40 ? '+' : ''}): ${followers.map((f) => `@${v.esc(f.username)}`).join(' ') || 'なし'}</div>
            <div class="hint">メッセージのやり取りが多い相手 (通数だけ。中身は見ません): ${dms.map((d) => `@${v.esc(d.username)} ${d.n}通`).join(' ・ ') || 'なし'}</div></li>
          <li><b>端末の言語設定</b><div class="hint">${langs.map((l) => `${v.esc(l.lang)} (${l.n}回)`).join(' ・ ') || '記録なし'}</div></li>
        </ul>
      </section>
      <section class="card">
        <h1>IPアドレスごとのまとめ</h1>
        <form method="post" action="/admin/users/${user.id}/ban-ips" data-confirm="このアカウントが使ったIPをすべて禁止します。同じ回線の別の人も入れなくなることがあります。"><button class="danger">このアカウントのIPからのログインをすべて禁止</button> <a href="/admin/ips">禁止中の一覧</a></form>
        <p class="hint">「回線」は IP を逆引きした名前です (携帯会社・プロバイダー・会社・学校・VPN などの手がかり)。「調べる」を押すと、外部の IP 情報サイト (ipinfo.io) をあなたのブラウザで開きます。</p>
        <ul class="dev-list">${ipStats.map((r) => `<li><code>${v.esc(r.ip)}</code> ・ ${r.n}回 ・ ${v.formatDate(r.first)} 〜 ${v.formatDate(r.last)}
          <div class="hint">回線: ${v.esc(hosts[r.ip] || '逆引きできませんでした')} ・ ${links(r.ip)}</div>${others[r.ip]?.length ? `<div class="hint">同じIPから入った別アカウント: ${others[r.ip].map((n) => `@${v.esc(n)}`).join(' ')}</div>` : ''}</li>`).join('') || '<li class="empty">記録はまだありません</li>'}</ul>
      </section>`;
    render(req, res, '端末・ログイン', `
      ${profile}
      <section class="card">
        <h1>@${v.esc(user.username)} の端末とログイン</h1>
        <p><a href="/admin">← 管理に戻る</a></p>
        <p class="hint">いまログインしたままの端末です。身に覚えのない端末は「ログアウトさせる」で締め出せます (パスワードの再設定もあわせてどうぞ)。IPは回線の住所のようなもので、同じIPなら同じ家・同じ回線の可能性があります。</p>
        <ul class="dev-list">${sessions.map((s) => { const d = describeUA(s.ua); return `<li><b>${v.esc(d.device)}</b> <span class="hint">${v.esc(d.browser)}</span>
          <div>${ipCell(s.ip)}</div>
          <div class="hint">最後に使った: ${s.last_seen ? v.formatDate(s.last_seen) : '記録なし'} ・ 最初のログイン: ${s.created_at ? v.formatDate(s.created_at) : '記録なし'}</div>
          <form method="post" action="/admin/users/${user.id}/devices/${s.rid}/logout" class="inline" data-confirm="この端末をログアウトさせますか？"><button class="link danger">ログアウトさせる</button></form></li>`; }).join('') || '<li class="empty">ログイン中の端末はありません</li>'}</ul>
      </section>
      <section class="card">
        <h1>ログインの記録 (新しい順 100件)</h1>
        <ul class="dev-list">${log.map((l) => { const d = describeUA(l.ua); return `<li><b>${v.esc(d.device)}</b> <span class="hint">${v.esc(d.browser)}</span>
          <div>${ipCell(l.ip)}</div><div class="hint">${v.formatDate(l.created_at)} ・ ${v.esc(l.kind)}</div></li>`; }).join('') || '<li class="empty">記録はまだありません</li>'}</ul>
        <p class="hint">この機能の導入より前のログインは記録されていません。</p>
      </section>`);
  });
  app.post('/admin/users/:id/devices/:rid/logout', requireAdmin, async (req, res) => {
    const uid = Number.parseInt(req.params.id, 10);
    await db.run('DELETE FROM sessions WHERE rowid = ? AND user_id = ?', [Number.parseInt(req.params.rid, 10), uid]);
    flash(res, 'ok', 'その端末をログアウトさせました。');
    res.redirect(`/admin/users/${uid}/devices`);
  });

  app.post('/admin/invites', requireAdmin, async (req, res) => {
    const days = [0, 1, 7, 30].includes(Number(req.body.days)) ? Number(req.body.days) : 7;
    const seconds = (days || 100 * 365) * 86400; // 無期限 = 100年
    const maxUses = String(req.body.uses) === '1' ? 1 : null;
    const note = String(req.body.note || '').trim().slice(0, 60);
    const code = auth.inviteCode();
    await db.run('INSERT INTO invites (code, created_by, note, expires_at, max_uses) VALUES (?, ?, ?, unixepoch() + ?, ?)',
      [code, req.me.id, note, seconds, maxUses]);
    flash(res, 'ok', `招待コード ${code} を発行しました。${maxUses ? '1人だけ' : '何人でも'}使えます。登録リンクを送ってください。`);
    res.redirect('/admin');
  });

  // 停止: 期限を今にする (登録済みの人の記録は残す)
  app.post('/admin/invites/:code/delete', requireAdmin, async (req, res) => {
    await db.run('UPDATE invites SET expires_at = unixepoch() WHERE code = ? AND expires_at > unixepoch()', [req.params.code]);
    flash(res, 'ok', '招待コードを停止しました。');
    res.redirect('/admin');
  });

  app.post('/admin/users/:id/toggle', requireAdmin, async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    if (id === req.me.id) return res.redirect('/admin');
    const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).send('Not Found');
    if (user.purged_at) { flash(res, 'error', '完全に削除されたアカウントは戻せません。'); return res.redirect('/admin'); }
    if (user.frozen_at) { flash(res, 'error', '凍結中のアカウントは、「凍結」の欄から解いてください。'); return res.redirect(`/admin/users/${id}`); }
    await db.run('UPDATE users SET is_active = ?, deleted_at = NULL WHERE id = ?', [user.is_active ? 0 : 1, id]);
    if (user.is_active) await db.run('DELETE FROM sessions WHERE user_id = ?', [id]); // 停止したら即ログアウト
    flash(res, 'ok', `@${user.username} を${user.is_active ? '利用停止' : '再開'}しました。`);
    res.redirect('/admin');
  });

  // 冗談用: プロフィールに出るフォロワー数に、数字を足す (実際のフォローは増えない)
  app.post('/admin/users/:id/follower-bonus', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT id, username FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user) return res.status(404).send('Not Found');
    const n = Math.min(1_000_000_000, Math.max(-1_000_000_000, Number.parseInt(req.body?.n, 10) || 0));
    await db.run('UPDATE users SET follower_bonus = ? WHERE id = ?', [n, user.id]);
    flash(res, 'ok', `@${user.username} のフォロワー表示に ${n} を足しました。`);
    res.redirect(req.body?.back ? `/admin/users/${user.id}` : '/admin');
  });

  // IPアドレスの禁止: そのIPからはログイン・登録ができなくなる (管理者のアカウントは除く)
  const IP_RE = /^[0-9a-fA-F:.]{3,64}$/;
  const adminIps = async () => new Set((await db.all('SELECT DISTINCT l.ip FROM login_log l JOIN users u ON u.id = l.user_id WHERE u.is_admin = 1 AND l.ip IS NOT NULL')).map((r) => r.ip));
  async function banIps(req, ips, note) {
    const safe = await adminIps(); const mine = require('../clientip').clientIp(req); let n = 0; const skipped = [];
    for (const ip of ips) {
      if (!IP_RE.test(ip)) continue;
      if (safe.has(ip) || ip === mine) { skipped.push(ip); continue; }
      n += (await db.run('INSERT OR IGNORE INTO banned_ips (ip, note) VALUES (?, ?)', [ip, note])).changes;
    }
    return { n, skipped };
  }
  app.post('/admin/users/:id/ban-ips', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user) return res.status(404).send('Not Found');
    const rows = await db.all('SELECT ip FROM login_log WHERE user_id = ? AND ip IS NOT NULL UNION SELECT ip FROM sessions WHERE user_id = ? AND ip IS NOT NULL', [user.id, user.id]);
    const { n, skipped } = await banIps(req, rows.map((r) => r.ip), `@${user.username} のIP`);
    flash(res, 'ok', `${n}個のIPを禁止しました。${skipped.length ? `(管理者も使っているIPは禁止しませんでした: ${skipped.join(', ')})` : ''}`);
    res.redirect(`/admin/users/${user.id}/devices`);
  });
  app.post('/admin/ban-ip', requireAdmin, async (req, res) => {
    const ip = String(req.body?.ip || '').trim().replace(/^::ffff:/, ''); const { n, skipped } = await banIps(req, [ip], String(req.body?.note || '').slice(0, 60));
    flash(res, n ? 'ok' : 'error', n ? `${ip} を禁止しました。` : skipped.length ? '管理者が使っているIPは禁止できません。' : 'IPアドレスの形がちがうか、すでに禁止済みです。');
    res.redirect('/admin/ips');
  });
  app.post('/admin/unban-ip', requireAdmin, async (req, res) => {
    await db.run('DELETE FROM banned_ips WHERE ip = ?', [String(req.body?.ip || '')]); flash(res, 'ok', '禁止を解きました。'); res.redirect('/admin/ips');
  });
  app.get('/admin/ips', requireAdmin, async (req, res) => {
    const rows = await db.all('SELECT * FROM banned_ips ORDER BY created_at DESC');
    render(req, res, '禁止しているIP', `<section class="card narrow"><h1>禁止しているIP</h1><p><a href="/admin">← 管理に戻る</a></p>
      <p class="hint">ここにあるIPからは、ログインも新規登録もできません (管理者のアカウントは例外)。携帯回線や学校・会社のIPは、関係ない人と共有していることがあります。</p>
      <ul class="dev-list">${rows.map((r) => `<li><code>${v.esc(r.ip)}</code> <span class="hint">${v.esc(r.note || '')} ・ ${v.formatDate(r.created_at)}</span><form method="post" action="/admin/unban-ip"><input type="hidden" name="ip" value="${v.esc(r.ip)}"><button class="secondary">禁止を解く</button></form></li>`).join('') || '<li class="hint">なし</li>'}</ul>
      <form method="post" action="/admin/ban-ip" class="stack"><label>IPを追加<input name="ip" placeholder="例 203.0.113.5" required></label><label>メモ<input name="note" maxlength="60"></label><button>禁止する</button></form></section>`);
  });

  app.post('/admin/users/:id/verify', requireAdmin, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE id = ?', [Number.parseInt(req.params.id, 10)]);
    if (!user) return res.status(404).send('Not Found');
    const kind = String(req.body?.kind || '');
    const first = user.verified % 10; const second = Math.floor(user.verified / 10) % 10;
    let want; let next;
    if (kind.startsWith('+')) { // 2つ目のバッジを設定 (+0 でなし)
      want = Number(kind.slice(1)) || 0;
      next = first ? first + (want && want !== first ? 10 * want : 0) : want;
    } else { // 1つ目のバッジ: 同じものを押したら外す (2つ目は残す)
      want = { kofun: 2, blue: 3, ai: 4 }[kind] || 1;
      const f = first === want ? second : want;
      next = f + (f && second && second !== f && first !== want ? 10 * second : 0);
      if (first === want) next = second; // 外すと、2つ目が1つ目になる
    }
    await db.run('UPDATE users SET verified = ? WHERE id = ?', [next, user.id]);
    flash(res, 'ok', `@${user.username} の${kind.startsWith('+') ? '2つ目のバッジ' : want === 2 ? '古墳バッジ' : want === 3 ? '青チェック' : want === 4 ? 'AIバッジ' : '金チェック'}を${next && next !== user.verified ? '付けました' : '外しました'}。`);
    res.redirect(req.body?.back ? `/admin/users/${user.id}` : '/admin');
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
