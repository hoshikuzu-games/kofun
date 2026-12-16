// チャンネル: みんなで話す部屋 (Discord のテキストチャンネルのようなもの)
const { blockedWith } = require('../visibility');

module.exports = (app, { db, v, flash, render, notFound, requireAdmin }) => {
  const PAGE = 50;
  const subs = new Map(); // チャンネルID → 開いている接続 { res, uid, hidden:Set }
  const lastSent = new Map(); // 連投を抑える
  const NAME_RE = /^[^\s#<>&"']{1,20}$/u;

  const ensureDefault = async () => {
    const { n } = await db.get('SELECT COUNT(*) AS n FROM channels');
    if (!n) await db.run("INSERT OR IGNORE INTO channels (name, description) VALUES ('雑談', 'なんでも気軽に話す場所です')");
  };
  const getChannel = (id) => db.get('SELECT * FROM channels WHERE id = ?', [Number.parseInt(id, 10) || 0]);

  const day = (unix) => new Date((unix + 9 * 3600) * 1000).toISOString().slice(0, 10);
  const clock = (unix) => { const d = new Date((unix + 9 * 3600) * 1000); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const dayLabel = (unix) => { const d = new Date((unix + 9 * 3600) * 1000); return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`; };
  const msgHtml = (m) => `<div class="cm" id="cm${m.id}" data-id="${m.id}" data-uid="${m.user_id}" data-day="${day(m.created_at)}">
    <a href="/u/${v.esc(m.username)}">${v.avatar(m, 'small')}</a>
    <div class="cm-main"><div class="cm-head"><a href="/u/${v.esc(m.username)}" class="name">${v.esc(m.display_name)}${v.check(m)}</a> <span class="hint" title="${v.formatDate(m.created_at)}">${clock(m.created_at)}</span></div>
    <div class="cm-body">${v.renderBody(m.body)}</div></div></div>`;
  const withDays = (rows) => { // 日付の区切りを入れる
    let last = null;
    return rows.map((m) => { const d = day(m.created_at); const sep = d !== last ? `<div class="cm-day">${dayLabel(m.created_at)}</div>` : ''; last = d; return sep + msgHtml(m); }).join('');
  };
  const MSG_COLS = `m.id, m.user_id, m.body, m.created_at, u.username, u.display_name, u.avatar_media_id, u.verified`;
  const fetchMessages = (channelId, me, before) => db.all(`SELECT ${MSG_COLS} FROM channel_messages m JOIN users u ON u.id = m.user_id
    WHERE m.channel_id = :c ${before ? 'AND m.id < :before' : ''} AND NOT ${blockedWith('u.id')} ORDER BY m.id DESC LIMIT ${PAGE + 1}`,
  { c: channelId, me, ...(before ? { before } : {}) });
  const markRead = (uid, channelId) => db.run(`INSERT INTO channel_reads (user_id, channel_id, last_id)
    SELECT :u, :c, COALESCE(MAX(id), 0) FROM channel_messages WHERE channel_id = :c
    ON CONFLICT(user_id, channel_id) DO UPDATE SET last_id = excluded.last_id`, { u: uid, c: channelId });

  app.get('/channels', async (req, res) => {
    await ensureDefault();
    const list = await db.all(`SELECT c.*,
        (SELECT MAX(id) FROM channel_messages WHERE channel_id = c.id) AS last_id,
        COALESCE((SELECT last_id FROM channel_reads WHERE user_id = :me AND channel_id = c.id), 0) AS read_id,
        (SELECT COUNT(*) FROM channel_messages x WHERE x.channel_id = c.id AND x.id > COALESCE((SELECT last_id FROM channel_reads WHERE user_id = :me AND channel_id = c.id), 0) AND x.user_id != :me) AS unread
      FROM channels c ORDER BY c.id`, { me: req.me.id });
    render(req, res, 'チャンネル', `
      <h1>チャンネル</h1>
      <section class="card">
        ${list.map((c) => `<a class="space-item channel-item" href="/channels/${c.id}">
          <span class="ch-hash">${v.icon('hash')}</span><span class="grow"><b>${v.esc(c.name)}</b>${c.description ? `<br><span class="hint">${v.esc(c.description)}</span>` : ''}</span>
          ${c.unread ? `<span class="dot">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}</a>`).join('')}
      </section>
      ${req.me.is_admin ? `<section class="card narrow"><h1>チャンネルを作る</h1>
        <form method="post" action="/channels" class="stack">
          <label>名前 <span class="hint">(20文字まで)</span><input name="name" maxlength="20" required placeholder="例: 将棋"></label>
          <label>説明<input name="description" maxlength="80" placeholder="例: 対局の相談や感想"></label>
          <button>作る</button>
        </form></section>` : ''}`);
  });

  app.post('/channels', requireAdmin, async (req, res) => {
    const name = String(req.body.name || '').trim().replace(/^#/, '');
    const description = String(req.body.description || '').trim().slice(0, 80);
    if (!NAME_RE.test(name)) { flash(res, 'error', 'チャンネル名は、空白なしの20文字までにしてください。'); return res.redirect('/channels'); }
    try { await db.run('INSERT INTO channels (name, description, created_by) VALUES (?, ?, ?)', [name, description, req.me.id]); }
    catch { flash(res, 'error', 'その名前のチャンネルはすでにあります。'); return res.redirect('/channels'); }
    flash(res, 'ok', 'チャンネルを作りました。');
    res.redirect('/channels');
  });

  app.post('/channels/:id/delete', requireAdmin, async (req, res) => {
    const c = await getChannel(req.params.id);
    if (!c) return notFound(req, res, 'チャンネル');
    await db.batch([['DELETE FROM channel_messages WHERE channel_id = ?', [c.id]], ['DELETE FROM channel_reads WHERE channel_id = ?', [c.id]], ['DELETE FROM channels WHERE id = ?', [c.id]]]);
    for (const s of subs.get(c.id) || []) { try { s.res.write('event: gone\ndata: {}\n\n'); s.res.end(); } catch { /* 切れた接続 */ } }
    subs.delete(c.id);
    flash(res, 'ok', 'チャンネルを削除しました。');
    res.redirect('/channels');
  });

  app.get('/channels/:id', async (req, res) => {
    const c = await getChannel(req.params.id);
    if (!c) return notFound(req, res, 'チャンネル');
    const rows = await fetchMessages(c.id, req.me.id);
    const more = rows.length > PAGE; const shown = rows.slice(0, PAGE).reverse();
    await markRead(req.me.id, c.id);
    render(req, res, `#${c.name}`, `
      <section class="channel" data-channel="${c.id}" data-me="${req.me.id}" data-admin="${req.me.is_admin ? 1 : 0}">
        <div class="ch-head"><a href="/channels" class="ch-back" aria-label="チャンネル一覧">←</a>
          <div class="grow"><b>${v.icon('hash')}${v.esc(c.name)}</b>${c.description ? `<br><span class="hint">${v.esc(c.description)}</span>` : ''}</div>
          ${req.me.is_admin ? `<form method="post" action="/channels/${c.id}/delete" data-confirm="このチャンネルを、メッセージごと削除しますか？"><button class="link danger">削除</button></form>` : ''}</div>
        <div class="cm-log" data-log>${more ? '<button type="button" class="link cm-older" data-older>古いメッセージを読み込む</button>' : ''}${withDays(shown) || '<p class="empty" data-empty>まだメッセージはありません。最初に話してみましょう。</p>'}</div>
        <form class="cm-send" data-form><textarea rows="1" maxlength="500" placeholder="#${v.esc(c.name)} にメッセージ" enterkeyhint="send" data-input></textarea><button class="cm-btn">送信</button></form>
      </section>
      <script src="/channels.js?v=${v.ASSET_VERSION}" defer></script>`);
  });

  app.get('/channels/:id/older', async (req, res) => {
    const c = await getChannel(req.params.id);
    if (!c) return res.status(404).end();
    const rows = await fetchMessages(c.id, req.me.id, Number.parseInt(req.query.before, 10) || null);
    res.json({ html: withDays(rows.slice(0, PAGE).reverse()), more: rows.length > PAGE });
  });

  app.get('/channels/:id/events', async (req, res) => {
    const c = await getChannel(req.params.id);
    if (!c) return res.status(404).end();
    const hidden = new Set((await db.all(`SELECT blocker_id AS id FROM blocks WHERE blocked_id = :me UNION SELECT blocked_id FROM blocks WHERE blocker_id = :me`, { me: req.me.id })).map((r) => r.id));
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write(': ok\n\n');
    const s = { res, uid: req.me.id, hidden };
    if (!subs.has(c.id)) subs.set(c.id, new Set());
    subs.get(c.id).add(s);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => { clearInterval(beat); subs.get(c.id)?.delete(s); });
  });

  const send = (channelId, event, data, authorId) => {
    for (const s of subs.get(channelId) || []) {
      if (authorId && s.hidden.has(authorId)) continue; // ブロックしている人のメッセージは届けない
      try { s.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* 切れた接続 */ }
    }
  };

  app.post('/channels/:id/messages', async (req, res) => {
    const c = await getChannel(req.params.id);
    if (!c) return res.status(404).json({ ok: false, error: 'このチャンネルは削除されました。' });
    const body = String(req.body.body || '').replace(/\r\n/g, '\n').trim();
    if (!body || [...body].length > 500) return res.status(400).json({ ok: false, error: 'メッセージは1〜500文字にしてください。' });
    const now = Date.now();
    if (now - (lastSent.get(req.me.id) || 0) < 400) return res.status(429).json({ ok: false, error: '少しゆっくり送ってください。' });
    lastSent.set(req.me.id, now);
    const { lastInsertRowid } = await db.run('INSERT INTO channel_messages (channel_id, user_id, body) VALUES (?, ?, ?)', [c.id, req.me.id, body]);
    const m = await db.get(`SELECT ${MSG_COLS} FROM channel_messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?`, [Number(lastInsertRowid)]);
    send(c.id, 'message', { id: m.id, uid: m.user_id, day: day(m.created_at), dayLabel: dayLabel(m.created_at), html: msgHtml(m) }, m.user_id);
    res.json({ ok: true });
  });

  app.post('/channels/:id/messages/:mid/delete', async (req, res) => {
    const c = await getChannel(req.params.id);
    const mid = Number.parseInt(req.params.mid, 10) || 0;
    const m = c && await db.get('SELECT id, user_id FROM channel_messages WHERE id = ? AND channel_id = ?', [mid, c.id]);
    if (!m || (m.user_id !== req.me.id && !req.me.is_admin)) return res.status(404).json({ ok: false });
    await db.run('DELETE FROM channel_messages WHERE id = ?', [mid]);
    send(c.id, 'delete', { id: mid });
    res.json({ ok: true });
  });

  app.post('/channels/:id/read', async (req, res) => {
    const c = await getChannel(req.params.id);
    if (c) await markRead(req.me.id, c.id);
    res.json({ ok: true });
  });
};
