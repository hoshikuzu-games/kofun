// 毎日のパズル (遺跡発掘 / 数独): 盤面と答え合わせはサーバーが持つ。ここは見た目と操作だけ
(() => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ ok: false, error: '通信に失敗しました。' }));
  const clock = (root, d) => {
    const el = root.querySelector('[data-time]'); const off = Date.now() - d.now; let stop = d.done; const f = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
    const tick = () => { if (!el.isConnected) return; el.textContent = f(stop ?? Date.now() - off - d.start); if (stop == null) setTimeout(tick, 500); }; tick();
    return { stop: (ms) => { stop = ms; el.textContent = f(ms); } };
  };
  const done = (root, r) => { root.querySelector('[data-msg]').textContent = `クリア！ ${Math.floor(r.ms / 60000)}分${String(Math.round(r.ms / 1000) % 60).padStart(2, '0')}秒${r.kp ? ` ・ 古墳ポイント +${r.kp}` : ''}`; root.classList.add('is-done'); };
  const mine = (root) => {
    const d = JSON.parse(root.dataset.dailyMine); const grid = root.querySelector('[data-grid]'); const msg = root.querySelector('[data-msg]'); const tries = root.querySelector('[data-tries]'); const fm = root.querySelector('[data-flagmode]');
    const clk = clock(root, d); let flagMode = false; let busy = false; const flags = new Set(); const N = d.w * d.h;
    grid.style.setProperty('--cols', d.w);
    const cells = [...Array(N)].map((_, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'dz-cell'; b.setAttribute('aria-label', `${i % d.w + 1}列${Math.floor(i / d.w) + 1}行`); grid.append(b); return b; });
    const show = (map) => { for (const [i, n] of Object.entries(map)) { const c = cells[i]; c.className = `dz-cell open n${n}`; c.textContent = n || ''; flags.delete(+i); } };
    const showTries = (n) => { tries.textContent = n ? `やり直し ${n}回` : ''; }; showTries(d.tries);
    show(d.cells); if (d.done != null) done(root, { ms: d.done, kp: 0 });
    const flag = (i) => { if (cells[i].classList.contains('open')) return; window.kofunSE?.play('turn'); if (flags.has(i)) { flags.delete(i); cells[i].classList.remove('flag'); } else { flags.add(i); cells[i].classList.add('flag'); } };
    fm.onclick = () => { flagMode = !flagMode; fm.textContent = `旗モード: ${flagMode ? 'オン' : 'オフ'}`; };
    cells.forEach((c, i) => {
      let timer = null; let long = false;
      c.addEventListener('pointerdown', () => { long = false; timer = setTimeout(() => { long = true; flag(i); navigator.vibrate?.(15); }, 450); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((e) => c.addEventListener(e, () => clearTimeout(timer)));
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('click', async () => {
        if (long || busy || root.classList.contains('is-done') || c.classList.contains('open')) return;
        if (flagMode) return flag(i); if (flags.has(i)) return;
        busy = true; const r = await post('/daily/mine/open', { i }); busy = false;
        if (!r.ok) { msg.textContent = r.error; return; }
        if (r.hit) { window.kofunSE?.play('fail'); r.mines.forEach((m) => cells[m].classList.add('bomb')); msg.textContent = '罠だった！ もう一度挑戦します…'; showTries(r.tries); setTimeout(() => { cells.forEach((x) => { x.className = 'dz-cell'; x.textContent = ''; }); flags.clear(); msg.textContent = ''; }, 1400); return; }
        window.kofunSE?.play(r.won ? 'finish' : 'stone'); show(r.cells); if (r.won) { clk.stop(r.ms); done(root, r); }
      });
    });
  };
  const sudoku = (root) => {
    const d = JSON.parse(root.dataset.dailySudoku); const grid = root.querySelector('[data-grid]'); const pad = root.querySelector('[data-pad]'); const msg = root.querySelector('[data-msg]');
    const clk = clock(root, d); const val = d.puzzle.slice(); let sel = -1;
    const cells = d.puzzle.map((n, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = `dz-cell${n ? ' given' : ''}${i % 9 === 2 || i % 9 === 5 ? ' br' : ''}${Math.floor(i / 9) === 2 || Math.floor(i / 9) === 5 ? ' bb' : ''}`; b.textContent = n || ''; grid.append(b); return b; });
    const mark = () => cells.forEach((c, i) => c.classList.toggle('sel', i === sel));
    cells.forEach((c, i) => c.addEventListener('click', () => { if (!d.puzzle[i] && !root.classList.contains('is-done')) { sel = i; mark(); } }));
    for (let n = 0; n <= 9; n++) { const b = document.createElement('button'); b.type = 'button'; b.className = 'secondary'; b.textContent = n || '消す'; b.onclick = () => { if (sel < 0) return; window.kofunSE?.play('select'); val[sel] = n; cells[sel].textContent = n || ''; msg.textContent = ''; }; pad.append(b); }
    if (d.done != null) { root.classList.add('is-done'); cells.forEach((c) => { c.disabled = true; }); msg.textContent = 'クリア済みです。'; return; }
    root.querySelector('[data-check]').onclick = async () => {
      if (val.includes(0)) { msg.textContent = 'まだ空いているマスがあります。'; return; }
      const r = await post('/daily/sudoku/check', { grid: val }); if (!r.ok) { msg.textContent = r.error; return; }
      window.kofunSE?.play(r.correct ? 'finish' : 'fail');
      if (!r.correct) { msg.textContent = 'どこかがちがいます。もう一度見直してみましょう。'; return; }
      clk.stop(r.ms); done(root, r);
    };
  };
  const init = () => { document.querySelectorAll('[data-daily-mine]').forEach((r) => { if (!r.dataset.ready) { r.dataset.ready = 1; mine(r); } }); document.querySelectorAll('[data-daily-sudoku]').forEach((r) => { if (!r.dataset.ready) { r.dataset.ready = 1; sudoku(r); } }); };
  init(); document.addEventListener('kofun:pagechange', init);
})();
