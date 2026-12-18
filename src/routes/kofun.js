// 古墳ワールド: 自分の古墳・発掘・はにわの収集・みんなの村
const K = require('../kofun');
const art = require('../kofunart');

module.exports = (app, { db, v, render, flash, notFound, kofun }) => {
  const esc = v.esc;
  const rarityBadge = (r) => `<span class="rar rar-${r}">${K.RARITY[r]}</span>`;
  const fresh = (id) => db.get('SELECT * FROM users WHERE id = ?', [id]);

  async function page(req, res, target) {
    const me = req.me; const own = target.id === me.id;
    const lv = K.level(target.kp || 0); const pr = K.progress(target.kp || 0);
    const have = await kofun.owned(target.id); const placed = kofun.placedOf(target); const slots = K.slots(lv);
    const day = K.jstDay(); const canDig = own && target.dig_day !== day;
    const todayRows = own ? await db.all('SELECT kind, SUM(pts) AS n FROM kofun_log WHERE user_id = ? AND day = ? GROUP BY kind', [target.id, day]) : [];
    const today = Object.fromEntries(todayRows.map((r) => [r.kind, r.n])); const todayTotal = Object.values(today).reduce((a, b) => a + b, 0);
    const cnt = (k) => placed.filter((x) => x === k).length;
    const grid = K.ITEMS.map((it) => {
      const q = have[it.key] || 0;
      const inner = `${q ? art.hn(it.key) : `<span class="hn hn-lock" aria-hidden="true"></span>`}<b>${q ? esc(it.name) : '？？？'}</b>${rarityBadge(it.rarity)}${q ? `<small>${q > 1 ? `×${q} ` : ''}${cnt(it.key) ? `並べている${cnt(it.key) > 1 ? ` ×${cnt(it.key)}` : ''}` : ''}</small>` : ''}`;
      if (!own || !q) return `<div class="hn-card${q ? '' : ' none'}" title="${q ? esc(it.text) : 'まだ見つけていません'}">${inner}</div>`;
      return `<div class="hn-card"><form method="post" action="/kofun/place"><input type="hidden" name="item" value="${it.key}">
        <button class="hn-btn${cnt(it.key) ? ' on' : ''}" name="on" value="1" title="${esc(it.text)}">${inner}</button></form>${cnt(it.key) ? `<form method="post" action="/kofun/place" class="hn-off"><input type="hidden" name="item" value="${it.key}"><button class="link" name="on" value="0">はずす</button></form>` : ''}</div>`;
    }).join('');
    const found = K.ITEMS.filter((i) => have[i.key]).length;
    const data = esc(JSON.stringify({ level: lv, placed, name: target.display_name }));
    const dig = !own ? '' : canDig
      ? `<form method="post" action="/kofun/dig" class="dig-card"><div><b>今日の発掘</b><p class="hint">1日1回、遺跡を掘ってはにわや宝物を見つけられます。</p></div><button class="dig-btn">掘る</button></form>`
      : `<section class="dig-card done"><div><b>今日の発掘は済みました</b><p class="hint">次の発掘は <span data-countdown="${K.msToMidnight()}">明日 0:00</span> から。</p></div></section>`;
    render(req, res, `${target.display_name}の古墳`, `
      ${art.sprite()}
      <section class="card kofun-head">
        <div class="kofun-who"><a href="/u/${esc(target.username)}">${v.avatar(target, 'big')}</a>
          <div><h1>${esc(target.display_name)}の古墳</h1><span class="handle">@${esc(target.username)}</span></div></div>
        <div class="kofun-stage" data-kofun="${data}">${art.kofunSvg(lv, placed)}</div>
        <div class="lv-row"><span class="lv">Lv.${lv}${lv >= K.MAX_LEVEL ? ' (最大)' : ''}</span>
          <div class="lv-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${pr.need || 1}" aria-valuenow="${pr.into}"><i style="width:${Math.round(pr.ratio * 100)}%"></i></div>
          <small>${pr.next ? `あと ${pr.next - (target.kp || 0)} ポイントでレベルアップ` : '古墳が完成しました'}</small></div>
        <div class="kofun-stats"><span><b>${target.kp || 0}</b> 古墳ポイント</span><span><b>${target.streak || 0}</b> 日連続</span><span><b>${found}/${K.ITEMS.length}</b> 集めた</span><span><b>${placed.length}/${slots}</b> 並べている</span></div>
        <p class="actions"><a class="button secondary" href="/village">みんなの村を見る</a>${own ? '' : `<a class="button secondary" href="/u/${esc(target.username)}">プロフィール</a>`}</p>
      </section>
      ${dig}
      ${own ? `<section class="card"><h2>今日もらったポイント: ${todayTotal}</h2>
        <ul class="kp-guide"><li>ログイン <b>${today.login || 0}</b> / 7(連続日数で増えます)</li><li>はにわを立てる <b>${today.post || 0}</b> / ${K.CAPS.post[1]}</li><li>リアクションをもらう <b>${today.react || 0}</b> / ${K.CAPS.react[1]}</li><li>ゲームで遊ぶ <b>${today.game || 0}</b> / ${K.CAPS.game[1]}</li><li>ゲームに勝つ <b>${today.win || 0}</b> / ${K.CAPS.win[1]}</li><li>毎日のパズル <b>${today.daily || 0}</b> / ${K.CAPS.daily[1]}</li><li>発掘 <b>${today.dig || 0}</b> / ${K.CAPS.dig[1]}</li></ul></section>` : ''}
      <section class="card"><h2>はにわ図鑑</h2>
        <p class="hint">${own ? `タップで古墳に並べます(あと ${Math.max(0, slots - placed.length)} 体)。レベルが上がると並べられる数が増えます。` : 'この人が見つけたはにわです。'}</p>
        <div class="hn-grid">${grid}</div></section>
      <section class="card"><h2>飾りの解放</h2>
        <p class="hint">プロフィールの飾りは、レベルが上がると使えるようになります。</p>
        <ul class="unlock-list">${Object.entries(K.UNLOCK).sort((a, b) => a[1] - b[1]).map(([k, l]) => `<li class="${lv >= l ? 'ok' : ''}"><b>Lv.${l}</b> ${esc(unlockName(k))}</li>`).join('')}</ul></section>`);
  }
  const NAMES = { deco: 'アイコン', fx: 'エフェクト', frame: 'フレーム', plate: 'ネームプレート' };
  const unlockName = (k) => { const [kind, key] = k.split('.'); const it = require('../decor').DECOR[kind].items.find(([x]) => x === key); return `${NAMES[kind]}: ${it ? it[1] : key}`; };

  app.get('/kofun', async (req, res) => page(req, res, await fresh(req.me.id)));
  app.get('/kofun/:username', async (req, res) => {
    const t = await db.get('SELECT * FROM users WHERE lower(username) = lower(?) AND is_active = 1', [req.params.username]);
    if (!t) return notFound(req, res, 'ユーザー');
    page(req, res, t);
  });

  app.post('/kofun/dig', async (req, res) => {
    const r = await kofun.dig(await fresh(req.me.id));
    if (r.error) flash(res, 'error', '今日の発掘は済んでいます。また明日。');
    else flash(res, 'ok', `${r.item.name} を見つけました！(${K.RARITY[r.item.rarity]})${r.isNew ? ' はじめて見つけました。' : ''}${r.got ? ` +${r.got}ポイント` : ''}`);
    res.redirect('/kofun');
  });

  app.post('/kofun/place', async (req, res) => {
    const r = await kofun.place(await fresh(req.me.id), String(req.body?.item || ''), req.body?.on === '1');
    if (r.error) flash(res, 'error', { full: '並べられる数がいっぱいです。レベルを上げると増えます。', 'no-more': 'これ以上は持っていません。', 'not-owned': 'まだ持っていません。' }[r.error] || 'できませんでした。');
    res.redirect('/kofun');
  });

  // みんなの村
  app.get('/village', async (req, res) => {
    const users = await db.all(`SELECT id, username, display_name, avatar_media_id, kp, placed, deco FROM users WHERE is_active = 1 ORDER BY kp DESC, id LIMIT 120`);
    const rows = users.map((u) => ({ username: u.username, name: u.display_name, level: K.level(u.kp), kp: u.kp, placed: kofun.placedOf(u), me: u.id === req.me.id }));
    render(req, res, 'みんなの村', `
      ${art.sprite()}
      <section class="card"><h1>みんなの村</h1>
        <p class="hint">メンバーの古墳が並ぶ村です。古墳をタップすると、その人の古墳へ行けます。</p>
        <div class="village-stage" data-village="${esc(JSON.stringify(rows))}"><p class="empty">3D の村を読み込み中…(表示されないときは、下のランキングから古墳を見られます)</p></div></section>
      <section class="card"><h2>古墳ランキング</h2>
        <ol class="village-list">${users.map((u, i) => `<li><span class="rk">${i + 1}</span>${v.avatarLink(u)}<a class="grow" href="/kofun/${esc(u.username)}"><b>${esc(u.display_name)}</b><small>@${esc(u.username)}</small></a><span class="lv">Lv.${K.level(u.kp)}</span><span class="kp">${u.kp}</span></li>`).join('')}</ol></section>`);
  });
};
