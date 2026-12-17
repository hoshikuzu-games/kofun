// 将棋: 部屋をつくって対局し、みんなは観戦できる
const { messageFor } = require('../push');

module.exports = (app, { db, v, flash, render, shogi, push }) => {
  const SIDE = { sente: '先手(▲)', gote: '後手(△)', random: 'おまかせ' };
  const label = (r) => ({ wait: '対局相手を募集中', play: '対局中', done: '終局' }[r.status]);
  const card = (r) => {
    const [a, b] = r.players;
    return `<a class="space-item" href="/shogi/${r.id}"><span class="live shogi-badge">${label(r)}</span>
      <span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${r.variant === 'chu' ? '中将棋 ・ ' : ''}${v.esc(a?.name || '?')} 対 ${v.esc(b?.name || '?')} ・ ${v.esc(shogi.MODES[r.mode].label)}</span></span></a>`;
  };

  app.get('/shogi', (req, res) => {
    const all = shogi.list();
    const mine = shogi.mineActive(req.me.id);
    const open = all.filter((r) => r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id));
    const playing = all.filter((r) => r.status === 'play');
    const done = all.filter((r) => r.status === 'done');
    const modes = Object.entries(shogi.MODES).map(([k, m]) => `<option value="${k}">${v.esc(m.label)}</option>`).join('');
    render(req, res, '将棋', `
      <section class="card narrow">
        <h1>将棋</h1>
        <p class="hint">メンバーと対局できます。将棋のほかに、12×12の中将棋も指せます。持ち時間を選べて、指し手は棋譜に残り、終わったあとは見返せます。ほかの人は観戦できます。CPUとも対局できます。</p>
        ${mine ? `<p><a class="button" href="/shogi/${mine.id}">対局に戻る</a></p>` : `
        <form method="post" action="/shogi" class="stack">
          <label>部屋の名前<input name="title" maxlength="30" required placeholder="例: 一局どうですか"></label>
          <label>種類<select name="variant"><option value="std">将棋</option><option value="chu">中将棋 (12×12・持ち駒なし)</option></select></label>
          <label>対局相手<select name="cpu"><option value="0">メンバーと対局(募集する)</option>${Object.entries(shogi.CPU_LEVELS).map(([k, t]) => `<option value="${k}">CPUと対局(${t})</option>`).join('')}</select></label>
          <label>持ち時間<select name="mode">${modes}</select></label>
          <label>自分の手番<select name="side">${Object.entries(SIDE).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
          <button>対局をはじめる</button>
        </form>`}
      </section>
      <section class="card narrow"><h1>募集中</h1>${open.length ? open.map(card).join('') : '<p class="empty">募集中の対局はありません。</p>'}</section>
      <section class="card narrow"><h1>対局中</h1>${playing.length ? playing.map(card).join('') : '<p class="empty">いま指している対局はありません。</p>'}</section>
      ${done.length ? `<section class="card narrow"><h1>終わった対局</h1>${done.map(card).join('')}</section>` : ''}`);
  });

  app.post('/shogi', async (req, res) => {
    const mine = shogi.mineActive(req.me.id);
    if (mine) return res.redirect(`/shogi/${mine.id}`);
    const title = String(req.body.title || '').trim().slice(0, 30);
    if (!title) { flash(res, 'error', '部屋の名前を入力してください。'); return res.redirect('/shogi'); }
    const r = shogi.create(req.me, title, String(req.body.mode), String(req.body.side), Number(req.body.cpu) || 0, req.body.variant === 'chu' ? 'chu' : 'std');
    if (!r) { flash(res, 'error', 'いまは部屋がいっぱいです。あとでもう一度試してください。'); return res.redirect('/shogi'); }
    if (r.cpu) return res.redirect(`/shogi/${r.id}`);
    const followers = await db.all(`SELECT f.follower_id AS id FROM follows f JOIN users u ON u.id = f.follower_id
      WHERE f.followee_id = ? AND u.is_active = 1`, [req.me.id]);
    if (followers.length) push.toUsers(followers.map((f) => f.id), messageFor('shogi', req.me, { url: `/shogi/${r.id}`, body: title }));
    res.redirect(`/shogi/${r.id}`);
  });

  app.get('/shogi/:id', (req, res) => {
    const r = shogi.get(req.params.id);
    if (!r) return render(req, res, '将棋', '<section class="card narrow"><p class="empty">この対局は終了しました。</p><p><a href="/shogi">将棋の一覧へ</a></p></section>', 404);
    render(req, res, r.title, `
      <section class="shogi" data-shogi="${v.esc(r.id)}" data-me="${req.me.id}">
        <h1>${v.esc(r.title)}</h1>
        <div class="sg-player sg-top" data-pl="top"></div>
        <div class="sg-hand" data-hand="top"></div>
        <div class="sg-board" data-board></div>
        <div class="sg-hand" data-hand="bottom"></div>
        <div class="sg-player sg-bottom" data-pl="bottom"></div>
        <p class="sg-msg" data-msg></p>
        <div class="draw-row" data-controls></div>
        <div class="sg-replay" data-replay hidden>
          <input type="range" min="0" max="0" value="0" data-step aria-label="手数">
          <div class="draw-row"><button type="button" class="secondary" data-prev>前の手</button><span data-stepno></span><button type="button" class="secondary" data-next>次の手</button></div>
        </div>
        <ol class="sg-kifu" data-kifu></ol>
        <div class="sg-promo" data-pick hidden><div><p>どちらで動かしますか?</p><div class="sg-pick-list" data-pick-list></div><button type="button" class="secondary" data-pick-cancel>やめる</button></div></div>
        <div class="sg-promo" data-promo hidden><div><p>成りますか?</p><button type="button" data-yes>成る</button><button type="button" class="secondary" data-no>成らない</button></div></div>
      </section>
      <script src="/shogi.js?v=${v.ASSET_VERSION}" defer></script>`);
  });

  app.get('/shogi/:id/events', (req, res) => {
    const r = shogi.get(req.params.id);
    if (!r) return res.status(404).end();
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    shogi.connect(r, req.me, res);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });

  app.get('/shogi/:id/history', (req, res) => {
    const r = shogi.get(req.params.id);
    if (!r || r.status === 'wait') return res.status(404).json({ ok: false });
    res.json(shogi.history(r));
  });

  const act = (fn) => (req, res) => {
    const r = shogi.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    const error = fn(r, req);
    res.status(error ? 400 : 200).json({ ok: !error, error });
  };
  app.post('/shogi/:id/join', async (req, res) => {
    const r = shogi.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    if (await db.get('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)', [req.me.id, r.hostId, r.hostId, req.me.id])) return res.status(400).json({ ok: false, error: 'この部屋には参加できません。' });
    const error = shogi.join(r, req.me); res.status(error ? 400 : 200).json({ ok: !error, error });
  });
  app.post('/shogi/:id/move', act((r, req) => shogi.move(r, req.me.id, req.body || {})));
  app.post('/shogi/:id/action', act((r, req) => shogi.act(r, req.me.id, req.body || {})));
};
