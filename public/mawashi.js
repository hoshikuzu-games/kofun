// 回り将棋: 将棋盤のふちを1周するすごろく。駒をふるのも、進むのも、サーバーが決める。
(() => {
  const root = document.querySelector('[data-mawashi]'); if (!root) return;
  const RID = root.dataset.room; const $ = (s) => root.querySelector(s);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RING = 32; let st = null; let lastSeq = -1; let busy = false; let tick = 0;
  const cell = (i) => (i <= 8 ? [i, 8] : i <= 16 ? [8, 16 - i] : i <= 24 ? [24 - i, 0] : [0, i - 24]);
  const api = (path, body) => fetch(`/games/mawashi/r/${RID}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const act = async (b) => { if (busy) return; busy = true; const r = await api('action', b); busy = false; if (!r.ok) $('[data-hint]').textContent = r.error || '操作できません。'; };
  const piece = (up, cls = '') => `<span class="mw-pc ${up ? 'fu' : 'to'} ${cls}"><i>${up ? '歩' : 'と'}</i></span>`;

  function render() {
    const n = st.size; const playing = st.status !== 'wait';
    // 盤: ふちの32マス
    let cells = ''; const byCell = {};
    if (playing) st.players.forEach((p, s) => { if (!p) return; const idx = (st.starts[s] + st.prog[s]) % RING; (byCell[idx] = byCell[idx] || []).push(s); });
    for (let i = 0; i < RING; i++) {
      const [x, y] = cell(i); const home = playing ? st.starts.indexOf(i) : -1; const corner = i % 8 === 0;
      const toks = (byCell[i] || []).map((s, k) => `<b class="mw-tok" style="background:${st.players[s].color};--k:${k}"></b>`).join('');
      cells += `<div class="mw-cell${corner ? ' corner' : ''}${home >= 0 ? ' home' : ''}" style="grid-column:${x + 1};grid-row:${y + 1};${home >= 0 ? `--c:${st.players[home].color}` : ''}">${home >= 0 ? '<em>陣</em>' : corner ? '<em>隅</em>' : ''}${toks}</div>`;
    }
    const last = st.last;
    const center = `<div class="mw-center"><div class="mw-toss" data-toss-box>${last ? last.toss.map((u, i) => piece(u, last.seq !== lastSeq ? 'throw' : '')).join('') : Array.from({ length: 5 }, () => piece(true, 'idle')).join('')}</div>
      <p class="mw-note">${last ? `${esc(st.players[last.seat].name)}: ${esc(last.note)}` : (playing ? '' : '歩を5枚ふって、表(歩)の数だけ進みます')}</p>
      ${st.status === 'done' ? `<p class="mw-win">${esc(st.players[st.winner].name)} の勝ち!</p>` : playing ? `<p class="mw-turn" style="color:${st.players[st.turn].color}">${esc(st.players[st.turn].name)} の番</p>` : ''}</div>`;
    $('[data-board]').innerHTML = cells + center;
    lastSeq = last ? last.seq : -1;
    $('[data-players]').innerHTML = st.players.map((p, s) => (p ? `<div class="mw-pl${playing && st.turn === s && st.status === 'play' ? ' on' : ''}"><b class="mw-tok sm" style="background:${p.color}"></b>${esc(p.name)}${s === st.you ? '(あなた)' : ''}${p.cpu ? '' : ''}<span class="hint">${playing ? `${st.prog[s]}/${RING}` : ''}</span></div>` : `<div class="mw-pl empty">空き</div>`)).join('');
    $('[data-log]').innerHTML = st.log.slice().reverse().map((l) => `<li>${esc(l)}</li>`).join('');
    const mine = st.status === 'play' && st.you === st.turn;
    $('[data-toss]').hidden = st.status !== 'play' || st.you < 0; $('[data-toss]').disabled = !mine;
    $('[data-start]').hidden = !(st.status === 'wait' && st.host); $('[data-cancel]').hidden = !(st.status === 'wait' && st.host);
    $('[data-leave]').hidden = !(st.status === 'play' && st.you >= 0);
    $('[data-status]').textContent = st.status === 'wait' ? `参加者を待っています (${st.players.filter(Boolean).length}/${n})` : st.status === 'done' ? '終局' : '';
    const h = $('[data-hint]');
    if (st.status === 'wait') h.textContent = st.host ? '2人以上そろったら「はじめる」(足りない席はCPUが入ります)。ひとりでもCPUと遊べます。' : 'ホストがはじめるのを待っています。';
    else if (mine) h.textContent = '「駒をふる」を押してください。(45秒たつと、自動でふります)';
    else if (st.status === 'play') h.textContent = `${st.players[st.turn].name} の番です。`; else h.textContent = '';
  }
  $('[data-toss]').addEventListener('click', () => act({ type: 'toss' }));
  $('[data-start]').addEventListener('click', () => act({ type: 'start' }));
  $('[data-leave]').addEventListener('click', () => { if (confirm('抜けますか？(CPUが代わりに続けます)')) act({ type: 'leave' }); });
  $('[data-cancel]').addEventListener('click', async () => { const r = await api('action', { type: 'cancel' }); if (r.ok) location.href = '/games/mawashi'; });
  (async () => {
    if (root.dataset.join) { const r = await api('join'); if (!r.ok) $('[data-hint]').textContent = r.error; }
    const es = new EventSource(`/games/mawashi/r/${RID}/events`);
    es.addEventListener('state', (e) => { const prev = st;
      st = JSON.parse(e.data);
      if (prev && st.last && st.last.seq !== lastSeq) window.kofunSE?.play('cup');
      if (prev && prev.status !== 'done' && st.status === 'done') window.kofunSE?.play('finish');
      render(); });
    es.addEventListener('gone', () => { es.close(); location.href = '/games/mawashi'; });
  })();
})();
