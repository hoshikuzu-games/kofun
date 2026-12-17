// スペース: 音声ルーム (ブラウザ同士で音声をやり取りする。サーバーは参加者の管理と接続の取り次ぎ)
const { messageFor } = require('../push');

module.exports = (app, { db, v, flash, render, notFound, spaces, push }) => {
  const ICE = () => {
    const servers = [{ urls: 'stun:stun.l.google.com:19302' }];
    // スマホの回線などで直接つながらないときのための中継サーバー (TURN)。環境変数で設定する
    if (process.env.TURN_URL) {
      servers.push({
        urls: process.env.TURN_URL.split(',').map((s) => s.trim()).filter(Boolean),
        username: process.env.TURN_USERNAME || undefined,
        credential: process.env.TURN_CREDENTIAL || undefined,
      });
    }
    return { iceServers: servers };
  };

  const card = (s) => `<a class="space-item" href="/spaces/${s.id}"><span class="live">LIVE</span>
    <span class="grow"><b>${v.esc(s.title)}</b><br><span class="hint">${v.esc(s.hostName || '')} ・ ${s.count}人</span></span></a>`;

  app.get('/spaces', (req, res) => {
    const live = spaces.live();
    const mine = spaces.byHost(req.me.id);
    render(req, res, 'スペース', `
      <section class="card narrow">
        <h1>スペース</h1>
        <p class="hint">声で話せるルームです。聴くだけでも、手を挙げて話すこともできます。</p>
        ${mine ? `<p><a class="button" href="/spaces/${mine.id}">開催中のスペースに戻る</a></p>` : `
        <form method="post" action="/spaces" class="stack">
          <label>タイトル<input name="title" maxlength="60" required placeholder="例: 夜のおしゃべり"></label>
          <button>スペースを始める</button>
        </form>`}
      </section>
      <section class="card narrow">
        <h1>ライブ中</h1>
        ${live.length ? live.map(card).join('') : '<p class="empty">いま開かれているスペースはありません。</p>'}
      </section>`);
  });

  app.get('/spaces/ice', (req, res) => res.json(ICE()));

  app.post('/spaces', async (req, res) => {
    const title = String(req.body.title || req.body.body || '').trim().split('\n')[0].slice(0, 60); // 投稿画面からは本文がタイトルになる
    const mine = spaces.byHost(req.me.id);
    if (mine) return res.redirect(`/spaces/${mine.id}`);
    if (!title) { flash(res, 'error', 'タイトルを入力してください。'); return res.redirect(req.body.from === 'compose' ? '/compose' : '/spaces'); }
    const s = spaces.create(req.me, title);
    // フォロワーに通知
    const followers = await db.all(`SELECT f.follower_id AS id FROM follows f JOIN users u ON u.id = f.follower_id
      WHERE f.followee_id = ? AND u.is_active = 1`, [req.me.id]);
    if (followers.length) push.toUsers(followers.map((f) => f.id), messageFor('space', req.me, { url: `/spaces/${s.id}`, body: title }));
    res.redirect(`/spaces/${s.id}`);
  });

  app.get('/spaces/:id', (req, res) => {
    const s = spaces.get(req.params.id);
    if (!s) return render(req, res, 'スペース', '<section class="card narrow"><p class="empty">このスペースは終了しました。</p><p><a href="/spaces">スペース一覧へ</a></p></section>', 404);
    render(req, res, s.title, `
      <section class="card space" data-space="${v.esc(s.id)}" data-me="${req.me.id}">
        <div class="space-head"><span class="live">LIVE</span><span class="hint" data-meta></span>
          <span class="grow"></span>
          <button type="button" class="tool" data-share="/spaces/${v.esc(s.id)}" title="共有" aria-label="共有">${v.icon('share')}</button></div>
        <h1>${v.esc(s.title)}</h1>
        <div data-join>
          <p class="hint">参加すると、みんなの声が聞こえます。話したいときは「スピーカーをリクエスト」を押して、ホストに許可してもらいます。</p>
          <button data-join-btn>参加して聴く</button>
        </div>
        <div data-room hidden>
          <div class="space-invite" data-invite hidden>
            <p><b>ホストがあなたをスピーカーに招待しました</b></p>
            <div class="space-bar"><button type="button" data-invite-yes>スピーカーになる</button><button type="button" class="secondary" data-invite-no>断る</button></div>
          </div>
          <div class="space-requests" data-requests hidden></div>
          <h2>スピーカー</h2><div class="people" data-speakers></div>
          <h2>リスナー</h2><div class="people" data-listeners></div>
          <div class="space-bar">
            <button type="button" data-mic hidden></button>
            <button type="button" class="secondary" data-hand hidden>${v.icon('hand')}スピーカーをリクエスト</button>
            <button type="button" class="secondary" data-selfdemote hidden>聞くだけに戻る</button>
            <button type="button" class="secondary" data-leave>退出</button>
            <button type="button" class="secondary danger" data-end hidden>スペースを終了</button>
          </div>
          <p class="hint" data-status></p>
          <button type="button" class="secondary" data-unmute-audio hidden>音が出ないときはここをタップ</button>
        </div>
        <div data-ended hidden><p class="empty">このスペースは終了しました。</p><p><a href="/spaces">スペース一覧へ</a></p></div>
        <div data-audio hidden></div>
      </section>`);
  });

  // ライブ更新 (Server-Sent Events)
  app.get('/spaces/:id/events', (req, res) => {
    const s = spaces.get(req.params.id);
    if (!s) return res.status(404).end();
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const err = spaces.connect(s, req.me, res);
    if (err) { res.write(`event: full\ndata: {}\n\n`); return res.end(); }
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });

  // 音声接続の取り次ぎ (WebRTC の offer / answer / candidate)
  app.post('/spaces/:id/signal', (req, res) => {
    const s = spaces.get(req.params.id);
    if (!s) return res.status(404).json({ ok: false });
    const to = Number.parseInt(req.body.to, 10);
    const data = req.body.data;
    if (!to || !data || typeof data !== 'object') return res.status(400).json({ ok: false });
    res.json({ ok: spaces.signal(s, req.me.id, to, data) });
  });

  app.post('/spaces/:id/action', (req, res) => {
    const s = spaces.get(req.params.id);
    if (!s) return res.status(404).json({ ok: false });
    const error = spaces.act(s, req.me.id, req.body || {});
    res.status(error ? 400 : 200).json({ ok: !error, error });
  });
};
