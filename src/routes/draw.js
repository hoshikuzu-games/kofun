// 絵チャ: みんなで同じキャンバスに描きながらチャットする部屋
const { messageFor } = require('../push');

module.exports = (app, { db, v, flash, render, drawing, push }) => {
  const card = (r) => `<a class="space-item" href="/draw/${r.id}"><span class="live draw-badge">絵チャ</span>
    <span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${v.esc(r.hostName || '')} ・ ${r.count}人</span></span></a>`;

  app.get('/draw', (req, res) => {
    const live = drawing.live();
    const mine = drawing.byHost(req.me.id);
    render(req, res, '絵チャ', `
      <section class="card narrow">
        <h1>絵チャ</h1>
        <p class="hint">みんなで同じキャンバスに絵を描きながら、チャットできる部屋です。描いた絵は画像で保存したり、タイムラインに立てられます。部屋は、全員が抜けると消えます。</p>
        ${mine ? `<p><a class="button" href="/draw/${mine.id}">開催中の部屋に戻る</a></p>` : `
        <form method="post" action="/draw" class="stack">
          <label>部屋の名前<input name="title" maxlength="40" required placeholder="例: ゆるっとお絵かき"></label>
          <button>部屋をつくる</button>
        </form>`}
      </section>
      <section class="card narrow">
        <h1>いまある部屋</h1>
        ${live.length ? live.map(card).join('') : '<p class="empty">いま開かれている部屋はありません。</p>'}
      </section>`);
  });

  app.post('/draw', async (req, res) => {
    const title = String(req.body.title || '').trim().slice(0, 40);
    const mine = drawing.byHost(req.me.id);
    if (mine) return res.redirect(`/draw/${mine.id}`);
    if (!title) { flash(res, 'error', '部屋の名前を入力してください。'); return res.redirect('/draw'); }
    const r = drawing.create(req.me, title);
    const followers = await db.all(`SELECT f.follower_id AS id FROM follows f JOIN users u ON u.id = f.follower_id
      WHERE f.followee_id = ? AND u.is_active = 1`, [req.me.id]);
    if (followers.length) push.toUsers(followers.map((f) => f.id), messageFor('draw', req.me, { url: `/draw/${r.id}`, body: title }));
    res.redirect(`/draw/${r.id}`);
  });

  app.get('/draw/:id', (req, res) => {
    const r = drawing.get(req.params.id);
    if (!r) return render(req, res, '絵チャ', '<section class="card narrow"><p class="empty">この部屋は終了しました。</p><p><a href="/draw">絵チャ一覧へ</a></p></section>', 404);
    const btn = (attr, icon, label, cls = 'secondary') => `<button type="button" class="${cls}" ${attr}>${v.icon(icon)}<span>${label}</span></button>`;
    render(req, res, r.title, `
      <section class="draw" data-draw="${v.esc(r.id)}" data-me="${req.me.id}" data-w="${drawing.W}" data-h="${drawing.H}">
        <h1>${v.esc(r.title)}</h1>
        <div class="draw-stage"><canvas width="${drawing.W}" height="${drawing.H}" aria-label="キャンバス"></canvas></div>
        <div class="draw-tools">
          <div class="swatches" data-swatches></div>
          <div class="draw-row">
            <input type="color" value="#111111" data-color aria-label="色">
            <input type="range" min="1" max="40" value="4" data-size aria-label="太さ">
            <button type="button" class="tool on" data-tool="pen" title="ペン">${v.icon('pen')}</button>
            <button type="button" class="tool" data-tool="eraser" title="消しゴム">${v.icon('eraser')}</button>
            <button type="button" class="tool" data-undo title="1つ戻す">${v.icon('undo')}</button>
            <button type="button" class="tool danger" data-clear title="全部消す (ホストだけ)" hidden>${v.icon('trash')}</button>
          </div>
          <div class="draw-row">
            ${btn('data-save', 'download', '画像を保存')}
            ${btn('data-post', 'image', 'タイムラインに立てる')}
          </div>
        </div>
        <div class="draw-people" data-people></div>
        <div class="draw-chat">
          <div class="chat-log" data-chat></div>
          <form class="chat-send" data-chat-form><input maxlength="200" placeholder="メッセージ" autocomplete="off" enterkeyhint="send"><button>送信</button></form>
        </div>
        <p class="hint" data-status></p>
        <div class="draw-bar">
          <button type="button" class="secondary" data-leave>退出</button>
          <button type="button" class="secondary danger" data-end hidden>部屋を終了</button>
        </div>
        <div data-ended hidden><p class="empty">この部屋は終了しました。</p><p><a href="/draw">絵チャ一覧へ</a></p></div>
      </section>
      <script src="/draw.js?v=${v.ASSET_VERSION}" defer></script>`);
  });

  app.get('/draw/:id/events', (req, res) => {
    const r = drawing.get(req.params.id);
    if (!r) return res.status(404).end();
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const err = drawing.connect(r, req.me, res);
    if (err) { res.write('event: full\ndata: {}\n\n'); return res.end(); }
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });

  app.post('/draw/:id/stroke', (req, res) => {
    const r = drawing.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false });
    const error = drawing.stroke(r, req.me.id, req.body);
    res.status(error ? 400 : 200).json({ ok: !error, error });
  });

  app.post('/draw/:id/action', (req, res) => {
    const r = drawing.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false });
    const error = drawing.act(r, req.me.id, req.body || {});
    res.status(error ? 400 : 200).json({ ok: !error, error });
  });
};
