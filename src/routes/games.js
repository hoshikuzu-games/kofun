// ゲーム: いろいろなボードゲームを、メンバーやCPUと遊ぶ
module.exports = (app, { v, flash, render, games }) => {
  const SIDE = { first: '先手', second: '後手', random: 'おまかせ' };
  const label = (r) => ({ wait: '募集中', play: '対局中', done: '終局' }[r.status]);
  const card = (r) => {
    const [a, b] = r.players;
    return `<a class="space-item" href="/games/r/${r.id}"><span class="live shogi-badge">${label(r)}</span>
      <span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${v.esc(games.GAMES[r.game].name)} ・ ${v.esc(a?.name || '?')} 対 ${v.esc(b?.name || '?')}</span></span></a>`;
  };

  app.get('/games', (req, res) => {
    const all = games.list();
    const mine = games.mineActive(req.me.id);
    const open = all.filter((r) => r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id));
    const playing = all.filter((r) => r.status === 'play');
    const done = all.filter((r) => r.status === 'done');
    const gameOpts = Object.values(games.GAMES).map((g) => `<option value="${g.id}">${v.esc(g.name)}</option>`).join('');
    render(req, res, 'ゲーム', `
      <section class="card narrow">
        <h1>ゲーム</h1>
        <p class="hint">メンバーやCPUと遊べるボードゲームです。ほかの人は観戦できます。</p>
        <ul class="game-list">${Object.values(games.GAMES).map((g) => `<li><b>${v.esc(g.name)}</b><span class="hint">${v.esc(g.desc)}</span></li>`).join('')}</ul>
        ${mine ? `<p><a class="button" href="/games/r/${mine.id}">対局に戻る</a></p>` : `
        <form method="post" action="/games" class="stack">
          <label>ゲーム<select name="game">${gameOpts}</select></label>
          <label>部屋の名前<input name="title" maxlength="30" placeholder="空なら、ゲーム名になります"></label>
          <label>対局相手<select name="cpu"><option value="0">メンバーと対局(募集する)</option>${Object.entries(games.CPU_LEVELS).map(([k, t]) => `<option value="${k}">CPUと対局(${t})</option>`).join('')}</select></label>
          <label>自分の手番<select name="side">${Object.entries(SIDE).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
          <button>はじめる</button>
        </form>`}
      </section>
      <section class="card narrow"><h1>募集中</h1>${open.length ? open.map(card).join('') : '<p class="empty">募集中の部屋はありません。</p>'}</section>
      <section class="card narrow"><h1>対局中</h1>${playing.length ? playing.map(card).join('') : '<p class="empty">いま遊んでいる部屋はありません。</p>'}</section>
      ${done.length ? `<section class="card narrow"><h1>終わった対局</h1>${done.map(card).join('')}</section>` : ''}`);
  });

  app.post('/games', (req, res) => {
    const mine = games.mineActive(req.me.id);
    if (mine) return res.redirect(`/games/r/${mine.id}`);
    const g = games.GAMES[String(req.body.game)];
    if (!g) { flash(res, 'error', 'ゲームを選んでください。'); return res.redirect('/games'); }
    const title = String(req.body.title || '').trim().slice(0, 30) || g.name;
    const r = games.create(req.me, g.id, title, String(req.body.side), Number(req.body.cpu) || 0);
    if (!r) { flash(res, 'error', 'いまは部屋がいっぱいです。あとでもう一度試してください。'); return res.redirect('/games'); }
    res.redirect(`/games/r/${r.id}`);
  });

  app.get('/games/r/:id', (req, res) => {
    const r = games.get(req.params.id);
    if (!r) return render(req, res, 'ゲーム', '<section class="card narrow"><p class="empty">この対局は終了しました。</p><p><a href="/games">ゲームの一覧へ</a></p></section>', 404);
    render(req, res, r.title, `
      <section class="shogi gm" data-game="${v.esc(r.id)}" data-me="${req.me.id}">
        <h1>${v.esc(r.title)}</h1>
        <div class="sg-player sg-top" data-pl="top"></div>
        <div class="gm-board" data-board></div>
        <div class="sg-player sg-bottom" data-pl="bottom"></div>
        <p class="sg-msg" data-msg></p>
        <div class="draw-row" data-controls></div>
      </section>
      <script src="/games.js?v=${v.ASSET_VERSION}" defer></script>`);
  });

  app.get('/games/r/:id/events', (req, res) => {
    const r = games.get(req.params.id);
    if (!r) return res.status(404).end();
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    games.connect(r, req.me, res);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });

  const act = (fn) => (req, res) => {
    const r = games.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    const error = fn(r, req);
    res.status(error ? 400 : 200).json({ ok: !error, error });
  };
  app.post('/games/r/:id/join', act((r, req) => games.join(r, req.me)));
  app.post('/games/r/:id/move', act((r, req) => games.move(r, req.me.id, req.body || {})));
  app.post('/games/r/:id/action', act((r, req) => games.act(r, req.me.id, req.body || {})));
};
