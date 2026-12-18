// 毎日のパズル: 遺跡発掘 / 数独。みんな同じ問題で、速さを競う
const D = require('../daily');
const K = require('../kofun');

module.exports = (app, { db, v, render, kofun }) => {
  const esc = v.esc; const fmt = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒`; };
  const run = async (uid, day, puzzle, start = true) => {
    let r = await db.get('SELECT * FROM daily_runs WHERE user_id = ? AND day = ? AND puzzle = ?', [uid, day, puzzle]);
    if (!r && start) { await db.run('INSERT OR IGNORE INTO daily_runs (user_id, day, puzzle, start_ms, tries, state) VALUES (?, ?, ?, ?, 0, ?)', [uid, day, puzzle, Date.now(), '{"mines":[],"opened":[]}']); r = await db.get('SELECT * FROM daily_runs WHERE user_id = ? AND day = ? AND puzzle = ?', [uid, day, puzzle]); }
    return r;
  };
  const finish = async (r, uid) => {
    const end = Date.now(); const res = await db.run('UPDATE daily_runs SET end_ms = ? WHERE user_id = ? AND day = ? AND puzzle = ? AND end_ms IS NULL', [end, uid, r.day, r.puzzle]);
    if (!res.changes) return { ms: r.end_ms - r.start_ms, kp: 0 };
    return { ms: end - r.start_ms, kp: await kofun.award(uid, 'daily') };
  };
  const ranking = async (day, puzzle) => (await db.all(`SELECT u.username, u.display_name, d.end_ms - d.start_ms AS ms, d.tries FROM daily_runs d JOIN users u ON u.id = d.user_id WHERE d.day = ? AND d.puzzle = ? AND d.end_ms IS NOT NULL AND u.is_active = 1 ORDER BY ms ASC LIMIT 10`, [day, puzzle]));
  const rankHtml = (rows) => rows.length ? `<ol class="rank-list">${rows.map((r) => `<li><a href="/u/${esc(r.username)}">${esc(r.display_name)}</a><b>${fmt(r.ms)}</b></li>`).join('')}</ol>` : '<p class="empty">まだ誰もクリアしていません。</p>';

  app.get('/daily', async (req, res) => {
    const day = K.jstDay(); const cards = [];
    for (const [key, name] of Object.entries(D.PUZZLES)) {
      const r = await run(req.me.id, day, key, false);
      const st = r?.end_ms ? `クリア ${fmt(r.end_ms - r.start_ms)}` : r ? '挑戦中' : 'まだ';
      cards.push(`<section class="card narrow"><h2>${name}</h2><p class="hint">今日の成績: <b>${st}</b></p><p><a class="button" href="/daily/${key}">${r?.end_ms ? '見る' : r ? '続きから' : 'はじめる'}</a></p><h3>今日の順位</h3>${rankHtml(await ranking(day, key))}</section>`);
    }
    render(req, res, '毎日のパズル', `<section class="card narrow"><h1>毎日のパズル</h1><p class="hint">毎日ちがう問題を、みんなで同じ盤面で解きます。早くクリアすると順位に載ります。クリアすると古墳ポイントがもらえます。時間は最初に開いたときから測ります。</p></section>${cards.join('')}`);
  });

  app.get('/daily/mine', async (req, res) => {
    const day = K.jstDay(); const r = await run(req.me.id, day, 'mine'); const st = JSON.parse(r.state);
    const data = esc(JSON.stringify({ w: D.W, h: D.H, m: D.M, cells: D.mineView(st), done: r.end_ms ? r.end_ms - r.start_ms : null, tries: r.tries, start: r.start_ms, now: Date.now() }));
    render(req, res, '遺跡発掘', `<section class="card narrow"><h1>遺跡発掘</h1><p class="hint">数字は、まわり8マスにある罠の数です。罠以外のマスをすべて掘ると成功。長押しで旗を立てられます。罠を踏むとやり直し(時間は進みます)。最初の1回は必ず安全です。</p>
      <div class="dz" data-daily-mine="${data}"><div class="dz-bar"><span data-time>0:00</span><span data-tries></span><button type="button" class="secondary" data-flagmode>旗モード: オフ</button></div><div class="dz-grid mine" data-grid></div><p class="dz-msg" data-msg></p></div>
      <p><a href="/daily">毎日のパズルに戻る</a></p></section><script src="/daily.js?v=${v.ASSET_VERSION}" defer></script>`);
  });
  app.post('/daily/mine/open', async (req, res) => {
    const day = K.jstDay(); const r = await run(req.me.id, day, 'mine', false);
    if (!r || r.end_ms) return res.json({ ok: false, error: 'もう終わっています。' });
    const st = JSON.parse(r.state); const out = D.mineOpen(day, st, Number(req.body?.i));
    if (out.error) return res.json({ ok: false, error: '場所がちがいます。' });
    if (out.hit) { await db.run('UPDATE daily_runs SET tries = tries + 1, state = ? WHERE user_id = ? AND day = ? AND puzzle = ?', ['{"mines":[],"opened":[]}', req.me.id, day, 'mine']); return res.json({ ok: true, hit: true, mines: out.mines, tries: r.tries + 1 }); }
    await db.run('UPDATE daily_runs SET state = ? WHERE user_id = ? AND day = ? AND puzzle = ?', [JSON.stringify(st), req.me.id, day, 'mine']);
    if (out.won) { const f = await finish({ ...r, day, puzzle: 'mine' }, req.me.id); return res.json({ ok: true, cells: out.cells, won: true, ms: f.ms, kp: f.kp }); }
    res.json({ ok: true, cells: out.cells });
  });

  app.get('/daily/sudoku', async (req, res) => {
    const day = K.jstDay(); const r = await run(req.me.id, day, 'sudoku'); const { puzzle } = D.sudoku(day);
    const data = esc(JSON.stringify({ puzzle, done: r.end_ms ? r.end_ms - r.start_ms : null, start: r.start_ms, now: Date.now() }));
    render(req, res, '数独', `<section class="card narrow"><h1>数独</h1><p class="hint">縦・横・太線の3×3に、1〜9を1つずつ入れます。マスを押してから数字を選びます。</p>
      <div class="dz" data-daily-sudoku="${data}"><div class="dz-bar"><span data-time>0:00</span><button type="button" class="secondary" data-check>答え合わせ</button></div><div class="dz-grid sudoku" data-grid></div><div class="dz-pad" data-pad></div><p class="dz-msg" data-msg></p></div>
      <p><a href="/daily">毎日のパズルに戻る</a></p></section><script src="/daily.js?v=${v.ASSET_VERSION}" defer></script>`);
  });
  app.post('/daily/sudoku/check', async (req, res) => {
    const day = K.jstDay(); const r = await run(req.me.id, day, 'sudoku', false);
    if (!r || r.end_ms) return res.json({ ok: false, error: 'もう終わっています。' });
    if (!D.sudokuOk(D.sudoku(day).puzzle, req.body?.grid)) return res.json({ ok: true, correct: false });
    const f = await finish({ ...r, day, puzzle: 'sudoku' }, req.me.id); res.json({ ok: true, correct: true, ms: f.ms, kp: f.kp });
  });
};
