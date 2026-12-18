// ゲーム: いろいろなボードゲームを、メンバーやCPUと遊ぶ
module.exports = (app, { db, v, flash, render, games, mahjong, puyo, yacht, mawashi }) => {
  // 荒らし対策: ブロックしている(されている)人の部屋には入れない / 観戦の接続のしすぎを止める
  const blockedWith = async (a, b) => !!(await db.get('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)', [a, b, b, a]));
  const tooManyConns = (req, res) => { if (app.locals.limiter.hit(`sse:${req.me.id}`, 30, 60_000)) { res.status(429).end(); return true; } return false; };
  const cleanTitle = (t, fallback) => [...String(t || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').trim()].slice(0, 30).join('') || fallback;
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
        <p><a class="button" href="/daily">毎日のパズル</a> <a class="button secondary" href="/games/puyo">ぷよ落とし(落ちものパズル)</a> <a class="button secondary" href="/games/mahjong">麻雀</a> <a class="button secondary" href="/games/yacht">ヨット(サイコロ)</a> <a class="button secondary" href="/games/mawashi">回り将棋</a></p>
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
    const title = cleanTitle(req.body.title, g.name);
    const r = games.create(req.me, g.id, title, String(req.body.side), Number(req.body.cpu) || 0);
    if (!r) { flash(res, 'error', 'いまは部屋がいっぱいです。あとでもう一度試してください。'); return res.redirect('/games'); }
    res.redirect(`/games/r/${r.id}`);
  });

  const puyoPage = (req, res, room) => {
    const arrow = (d) => `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const L = arrow('<path d="M15 5l-7 7 7 7"/>'); const R = arrow('<path d="M9 5l7 7-7 7"/>'); const D = arrow('<path d="M5 9l7 7 7-7"/>');
    const RO = arrow('<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v5h-5"/>'); const RL = arrow('<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/>');
    const open = puyo.list().filter((r) => r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id));
    const mine = puyo.mineActive(req.me.id);
    const online = room ? '' : `
          <h2>メンバーとオンライン対戦</h2>
          ${mine ? `<p><a class="button" href="/games/puyo/r/${mine.id}">対戦に戻る</a></p>` : `<form method="post" action="/games/puyo/rooms" class="stack">
            <label>部屋の名前<input name="title" maxlength="30" placeholder="空なら「ぷよ落とし」になります"></label>
            <button>対戦相手を募集する</button></form>`}
          ${open.length ? open.map((r) => `<a class="space-item" href="/games/puyo/r/${r.id}"><span class="live shogi-badge">募集中</span><span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${v.esc(r.players[0].name)}</span></span></a>`).join('') : '<p class="hint">募集中の部屋はありません。</p>'}`;
    render(req, res, 'ぷよ落とし', `
      <section class="puyo" data-puyo${room ? ` data-room="${v.esc(room.id)}"${room.status === 'wait' && !room.players.some((p) => p?.id === req.me.id) ? ' data-join="1"' : ''}` : ''}>
        <div data-menu class="card narrow"${room ? ' hidden' : ''}>
          <h1>ぷよ落とし</h1>
          <p class="hint">同じ色を4つつなげると消える、落ちものパズルです。連鎖するほど高得点で、対戦では連鎖でおじゃまを送れます。</p>
          <p class="hint">ベストスコア: <b data-best-menu>0</b></p>
          <div class="stack">
            <button type="button" data-start="0">ひとりで遊ぶ</button>
            <button type="button" class="secondary" data-start="1">CPUと対戦(よわい)</button>
            <button type="button" class="secondary" data-start="2">CPUと対戦(ふつう)</button>
            <button type="button" class="secondary" data-start="3">CPUと対戦(つよい)</button>
          </div>
          ${online}
          <p class="hint">そうさ: 左右・回転・下のボタン。キーボードは、矢印キーと Z / X。</p>
          <p><a href="/games">ゲームの一覧へ</a></p>
        </div>
        <div data-wait class="card narrow" hidden><h1 data-wait-title>相手を待っています…</h1><p class="hint">メンバーが参加すると、すぐにはじまります。</p><p><button type="button" class="secondary" data-cancel>募集をやめる</button></p></div>
        <div data-play hidden>
          <div class="puyo-hud"><span>スコア <b data-score="me">0</b></span><span data-best-box>ベスト <b data-best>0</b></span><span data-foe-box hidden><span data-foe-name>CPU</span> <b data-score="foe">0</b></span><button type="button" class="secondary" data-menu-open>やめる</button></div>
          <div class="puyo-boards" data-boards><canvas data-cv="me"></canvas><canvas data-cv="foe"></canvas></div>
          <div class="puyo-pad">
            <button type="button" data-ctl="left" aria-label="左">${L}</button>
            <button type="button" data-ctl="rotl" aria-label="左に回転">${RL}</button>
            <button type="button" data-ctl="down" aria-label="下">${D}</button>
            <button type="button" data-ctl="rot" aria-label="右に回転">${RO}</button>
            <button type="button" data-ctl="right" aria-label="右">${R}</button>
          </div>
          <div class="puyo-count" data-count hidden></div>
          <div class="puyo-over" data-over hidden><div><h2 data-over-title></h2><p data-over-sub></p><button type="button" data-again>${room ? '対戦の一覧へ' : 'ひとりでもう一度'}</button> <button type="button" class="secondary" data-menu-open>メニューへ</button></div></div>
        </div>
      </section>
      <script src="/puyo.js?v=${v.ASSET_VERSION}" defer></script>`);
  };
  app.get('/games/puyo', (req, res) => puyoPage(req, res, null));
  app.post('/games/puyo/rooms', (req, res) => {
    const mine = puyo.mineActive(req.me.id);
    if (mine) return res.redirect(`/games/puyo/r/${mine.id}`);
    const r = puyo.create(req.me, cleanTitle(req.body.title, 'ぷよ落とし'));
    if (!r) { flash(res, 'error', 'いまは部屋がいっぱいです。あとでもう一度試してください。'); return res.redirect('/games/puyo'); }
    res.redirect(`/games/puyo/r/${r.id}`);
  });
  app.get('/games/puyo/r/:id', (req, res) => {
    const r = puyo.get(req.params.id);
    if (!r) return render(req, res, 'ぷよ落とし', '<section class="card narrow"><p class="empty">この対戦は終了しました。</p><p><a href="/games/puyo">ぷよ落としへ</a></p></section>', 404);
    puyoPage(req, res, r);
  });
  app.get('/games/puyo/r/:id/events', (req, res) => {
    const r = puyo.get(req.params.id);
    if (!r) return res.status(404).end();
    if (tooManyConns(req, res)) return;
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    puyo.connect(r, req.me, res);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });
  app.post('/games/puyo/r/:id/join', async (req, res) => {
    const r = puyo.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対戦は終了しました。' });
    if (await blockedWith(req.me.id, r.hostId)) return res.status(400).json({ ok: false, error: 'この部屋には参加できません。' });
    const error = puyo.join(r, req.me); res.status(error ? 400 : 200).json({ ok: !error, error });
  });
  app.post('/games/puyo/r/:id/msg', (req, res) => {
    const r = puyo.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false });
    const error = puyo.relay(r, req.me.id, req.body || {}); res.status(error ? 400 : 200).json({ ok: !error, error });
  });
  app.post('/games/puyo/r/:id/action', (req, res) => {
    const r = puyo.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対戦は終了しました。' });
    const error = puyo.act(r, req.me.id, req.body || {}); res.status(error ? 400 : 200).json({ ok: !error, error });
  });

  // ---- ヨット(3Dのサイコロ) ----
  const ycard = (r) => `<a class="space-item" href="/games/yacht/r/${r.id}"><span class="live shogi-badge">${{ wait: '募集中', play: '対戦中', done: '終局' }[r.status]}</span><span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${v.esc(r.players[0].name)} 対 ${v.esc(r.players[1]?.name || '?')}</span></span></a>`;
  app.get('/games/yacht', (req, res) => {
    const all = yacht.list(); const mine = yacht.mineActive(req.me.id);
    const open = all.filter((r) => r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id));
    const playing = all.filter((r) => r.status === 'play');
    render(req, res, 'ヨット', `
      <section class="card narrow">
        <h1>ヨット</h1>
        <p class="hint">サイコロ5つを3回まで振って、12の役を1回ずつ埋めていきます。合計点が高い人の勝ちです。</p>
        ${mine ? `<p><a class="button" href="/games/yacht/r/${mine.id}">対戦に戻る</a></p>` : `<form method="post" action="/games/yacht" class="stack">
          <label>部屋の名前<input name="title" maxlength="30" placeholder="空なら「ヨット」になります"></label>
          <label>対戦相手<select name="cpu"><option value="0">メンバーと対戦(募集する)</option>${Object.entries(yacht.CPU_LEVELS).map(([k, t]) => `<option value="${k}">CPUと対戦(${t})</option>`).join('')}</select></label>
          <button>はじめる</button></form>`}
      </section>
      <section class="card narrow"><h1>募集中</h1>${open.length ? open.map(ycard).join('') : '<p class="empty">募集中の部屋はありません。</p>'}</section>
      ${playing.length ? `<section class="card narrow"><h1>対戦中</h1>${playing.map(ycard).join('')}</section>` : ''}`);
  });
  app.post('/games/yacht', (req, res) => {
    const mine = yacht.mineActive(req.me.id);
    if (mine) return res.redirect(`/games/yacht/r/${mine.id}`);
    const r = yacht.create(req.me, cleanTitle(req.body.title, 'ヨット'), Number(req.body.cpu) || 0);
    if (!r) { flash(res, 'error', 'いまは部屋がいっぱいです。あとでもう一度試してください。'); return res.redirect('/games/yacht'); }
    res.redirect(`/games/yacht/r/${r.id}`);
  });
  app.get('/games/yacht/r/:id', (req, res) => {
    const r = yacht.get(req.params.id);
    if (!r) return render(req, res, 'ヨット', '<section class="card narrow"><p class="empty">この対戦は終了しました。</p><p><a href="/games/yacht">ヨットへ</a></p></section>', 404);
    const joinable = r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id);
    render(req, res, 'ヨット', `
      <section class="yacht" data-yacht data-room="${v.esc(r.id)}" data-names='${v.esc(JSON.stringify(yacht.NAMES))}' data-cats='${v.esc(JSON.stringify(yacht.CATS))}' data-help='${v.esc(JSON.stringify(yacht.HELP))}'${joinable ? ' data-join="1"' : ''}>
        <div class="yacht-head"><b>${v.esc(r.title)}</b><span class="hint" data-status></span><button type="button" class="secondary" data-tut-open>あそびかた</button></div>
        <div class="yacht-main">
          <div class="yacht-table">
            <div class="yacht-stage" data-stage>
              <div class="y-tray"><span class="y-keep">キープ</span><div class="y-felt"></div></div>
              <div class="y-cup" data-cup role="button" aria-label="カップをふる"><i></i></div>
              <span class="y-left" data-left></span>
            </div>
            <div class="yacht-bar">
              <button type="button" data-next hidden>次へ(自分の番をはじめる)</button>
              <button type="button" data-roll>カップをふる</button>
              <button type="button" data-ok hidden>この役に決める</button>
              <button type="button" class="secondary" data-tip>ヒント</button>
            </div>
            <p class="hint yacht-hint" data-hint></p>
          </div>
          <div class="yacht-sheet" data-sheet></div>
        </div>
        <div class="yacht-result" data-result hidden></div>
        <p><button type="button" class="secondary" data-resign hidden>投了</button> <button type="button" class="secondary" data-cancel hidden>募集をやめる</button> <a class="button secondary" href="/games/yacht">ヨットの一覧へ</a></p>
        <div class="y-tut" data-tut hidden><div class="y-tut-card"><div data-tut-body></div><div class="y-tut-nav"><button type="button" class="secondary" data-tut-prev>もどる</button><span data-tut-dots></span><button type="button" data-tut-next>つぎへ</button></div></div></div>
      </section>
      <script src="/yacht.js?v=${v.ASSET_VERSION}" defer></script>`);
  });
  app.get('/games/yacht/r/:id/events', (req, res) => {
    const r = yacht.get(req.params.id);
    if (!r) return res.status(404).end();
    if (tooManyConns(req, res)) return;
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    yacht.connect(r, req.me, res);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });
  app.post('/games/yacht/r/:id/join', async (req, res) => {
    const r = yacht.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対戦は終了しました。' });
    if (await blockedWith(req.me.id, r.hostId)) return res.status(400).json({ ok: false, error: 'この部屋には参加できません。' });
    const error = yacht.join(r, req.me); res.status(error ? 400 : 200).json({ ok: !error, error });
  });
  app.post('/games/yacht/r/:id/action', (req, res) => {
    const r = yacht.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対戦は終了しました。' });
    const error = yacht.act(r, req.me.id, req.body || {}); res.status(error ? 400 : 200).json({ ok: !error, error });
  });

  // ---- 回り将棋 ----
  const mcard = (r) => `<a class="space-item" href="/games/mawashi/r/${r.id}"><span class="live shogi-badge">${{ wait: '募集中', play: '対局中', done: '終局' }[r.status]}</span><span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${r.players.filter(Boolean).map((p) => v.esc(p.name)).join('・')} (${r.size}人)</span></span></a>`;
  app.get('/games/mawashi', (req, res) => {
    const all = mawashi.list(); const mine = mawashi.mineActive(req.me.id);
    const open = all.filter((r) => r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id));
    render(req, res, '回り将棋', `
      <section class="card narrow">
        <h1>回り将棋</h1>
        <p class="hint">将棋盤のふちを、ぐるっと1周するすごろくです。歩を5枚ふって、表(歩)が出た数だけ進みます。運だけの、気軽な遊びです。2〜4人で、足りない人数はCPUが入ります。</p>
        <ul class="hint"><li>全部「と」が出たら、もう一度ふれます。</li><li>自分の陣地でない隅に止まると、次の隅まで飛びます。</li><li>ときどき駒が落ちて(落ち駒)、進めないことも。</li><li>先にひと回りして、自分の陣地にもどった人の勝ちです。(地方や家によってルールは少しちがいます。これは、この遊びでのルールです)</li></ul>
        ${mine ? `<p><a class="button" href="/games/mawashi/r/${mine.id}">対局に戻る</a></p>` : `<form method="post" action="/games/mawashi" class="stack">
          <label>部屋の名前<input name="title" maxlength="30" placeholder="空なら「回り将棋」になります"></label>
          <label>人数<select name="size"><option value="4">4人(足りない分はCPU)</option><option value="3">3人</option><option value="2">2人</option></select></label>
          <button>部屋をつくる</button></form>`}
      </section>
      <section class="card narrow"><h1>募集中</h1>${open.length ? open.map(mcard).join('') : '<p class="empty">募集中の部屋はありません。</p>'}</section>`);
  });
  app.post('/games/mawashi', (req, res) => {
    const mine = mawashi.mineActive(req.me.id);
    if (mine) return res.redirect(`/games/mawashi/r/${mine.id}`);
    const r = mawashi.create(req.me, cleanTitle(req.body.title, '回り将棋'), Number(req.body.size) || 4);
    if (!r) { flash(res, 'error', 'いまは部屋がいっぱいです。あとでもう一度試してください。'); return res.redirect('/games/mawashi'); }
    res.redirect(`/games/mawashi/r/${r.id}`);
  });
  app.get('/games/mawashi/r/:id', (req, res) => {
    const r = mawashi.get(req.params.id);
    if (!r) return render(req, res, '回り将棋', '<section class="card narrow"><p class="empty">この対局は終了しました。</p><p><a href="/games/mawashi">回り将棋へ</a></p></section>', 404);
    const joinable = r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id);
    render(req, res, '回り将棋', `
      <section class="mawashi" data-mawashi data-room="${v.esc(r.id)}"${joinable ? ' data-join="1"' : ''}>
        <div class="mw-head"><b>${v.esc(r.title)}</b><span class="hint" data-status></span></div>
        <div class="mw-board" data-board></div>
        <p class="mw-actions"><button type="button" data-toss>駒をふる</button><button type="button" data-start hidden>はじめる</button><button type="button" class="secondary" data-cancel hidden>募集をやめる</button><button type="button" class="secondary" data-leave hidden>抜ける</button><a class="button secondary" href="/games/mawashi">一覧へ</a></p>
        <p class="hint" data-hint></p>
        <div class="mw-players" data-players></div>
        <ul class="mw-log" data-log></ul>
      </section>
      <script src="/mawashi.js?v=${v.ASSET_VERSION}" defer></script>`);
  });
  app.get('/games/mawashi/r/:id/events', (req, res) => {
    const r = mawashi.get(req.params.id);
    if (!r) return res.status(404).end();
    if (tooManyConns(req, res)) return;
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    mawashi.connect(r, req.me, res);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });
  app.post('/games/mawashi/r/:id/join', async (req, res) => {
    const r = mawashi.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    if (await blockedWith(req.me.id, r.hostId)) return res.status(400).json({ ok: false, error: 'この部屋には参加できません。' });
    const error = mawashi.join(r, req.me); res.status(error ? 400 : 200).json({ ok: !error, error });
  });
  app.post('/games/mawashi/r/:id/action', (req, res) => {
    const r = mawashi.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    const error = mawashi.act(r, req.me.id, req.body || {}); res.status(error ? 400 : 200).json({ ok: !error, error });
  });

  // ---- 麻雀 ----
  const mjCard = (r) => `<a class="space-item" href="/games/mahjong/${r.id}"><span class="live shogi-badge">${{ wait: '募集中', play: '対局中', done: '終局' }[r.status]}</span>
    <span class="grow"><b>${v.esc(r.title)}</b><br><span class="hint">${r.players.filter((p) => p && !p.cpu).map((p) => v.esc(p.name)).join('、')}</span></span></a>`;
  app.get('/games/mahjong', (req, res) => {
    const all = mahjong.list(); const mine = mahjong.mineActive(req.me.id);
    const open = all.filter((r) => r.status === 'wait' && !r.players.some((p) => p?.id === req.me.id));
    const playing = all.filter((r) => r.status === 'play');
    render(req, res, '麻雀', `
      <section class="card narrow">
        <h1>麻雀</h1>
        <p class="hint">4人打ちの東風戦(4局)です。空いた席はCPUが入るので、ひとりでも遊べます。リーチ・ツモ・ロンに加えて、鳴き(ポン・チー・カン)もできます。赤ドラ、裏ドラ、槍槓はありません。</p>
        ${mine ? `<p><a class="button" href="/games/mahjong/${mine.id}">対局に戻る</a></p>` : `
        <form method="post" action="/games/mahjong" class="stack">
          <label>部屋の名前<input name="title" maxlength="30" placeholder="空なら「麻雀」になります"></label>
          <button>部屋をつくる</button>
        </form>`}
        <p><a href="/games">ゲームの一覧へ</a></p>
      </section>
      <section class="card narrow"><h1>募集中</h1>${open.length ? open.map(mjCard).join('') : '<p class="empty">募集中の部屋はありません。</p>'}</section>
      <section class="card narrow"><h1>対局中</h1>${playing.length ? playing.map(mjCard).join('') : '<p class="empty">いま打っている部屋はありません。</p>'}</section>`);
  });
  app.post('/games/mahjong', (req, res) => {
    const mine = mahjong.mineActive(req.me.id);
    if (mine) return res.redirect(`/games/mahjong/${mine.id}`);
    const r = mahjong.create(req.me, cleanTitle(req.body.title, '麻雀'));
    if (!r) { flash(res, 'error', 'いまは部屋がいっぱいです。あとでもう一度試してください。'); return res.redirect('/games/mahjong'); }
    res.redirect(`/games/mahjong/${r.id}`);
  });
  app.get('/games/mahjong/:id', (req, res) => {
    const r = mahjong.get(req.params.id);
    if (!r) return render(req, res, '麻雀', '<section class="card narrow"><p class="empty">この対局は終了しました。</p><p><a href="/games/mahjong">麻雀の一覧へ</a></p></section>', 404);
    render(req, res, r.title, `
      <section class="mj-room" data-mj="${v.esc(r.id)}">
        <h1>${v.esc(r.title)}</h1>
        <div data-info class="mj-info"></div>
        <div data-seats class="mj-seats"></div>
        <div data-me class="mj-me"></div>
        <p class="sg-msg" data-msg></p>
        <div class="draw-row" data-controls></div>
        <div data-result class="mj-result" hidden></div>
      </section>
      <script src="/mahjong.js?v=${v.ASSET_VERSION}" defer></script>`);
  });
  app.get('/games/mahjong/:id/events', (req, res) => {
    const r = mahjong.get(req.params.id);
    if (!r) return res.status(404).end();
    if (tooManyConns(req, res)) return;
    req.socket.setTimeout(0);
    res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    mahjong.connect(r, req.me, res);
    const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* 切れた接続 */ } }, 15_000);
    res.on('close', () => clearInterval(beat));
  });
  const mact = (fn) => (req, res) => {
    const r = mahjong.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    const error = fn(r, req); res.status(error ? 400 : 200).json({ ok: !error, error });
  };
  app.post('/games/mahjong/:id/join', async (req, res) => {
    const r = mahjong.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    if (await blockedWith(req.me.id, r.hostId)) return res.status(400).json({ ok: false, error: 'この部屋には参加できません。' });
    const error = mahjong.join(r, req.me); res.status(error ? 400 : 200).json({ ok: !error, error });
  });
  app.post('/games/mahjong/:id/action', mact((r, req) => mahjong.act(r, req.me.id, req.body || {})));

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
    if (tooManyConns(req, res)) return;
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
  app.post('/games/r/:id/join', async (req, res) => {
    const r = games.get(req.params.id);
    if (!r) return res.status(404).json({ ok: false, error: 'この対局は終了しました。' });
    if (await blockedWith(req.me.id, r.hostId)) return res.status(400).json({ ok: false, error: 'この部屋には参加できません。' });
    const error = games.join(r, req.me); res.status(error ? 400 : 200).json({ ok: !error, error });
  });
  app.post('/games/r/:id/move', act((r, req) => games.move(r, req.me.id, req.body || {})));
  app.post('/games/r/:id/action', act((r, req) => games.act(r, req.me.id, req.body || {})));
};
