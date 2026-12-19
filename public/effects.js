// プロフィールエフェクト: 奥行き (近い粒は大きく・速く・ぼかす) のある粒子を canvas で描く
(() => {
  const SRC_V = /[?&]v=([^&]+)/.exec(document.currentScript?.src || '')?.[1] || '';
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const live = new Set();
  let raf = 0; let last = 0;

  // ---- 粒の種類ごとの「作る」「動かす」「描く」 ----
  const KINDS = {
    snow: {
      count: 46,
      make: (W, H) => { const z = Math.random(); return { z, x: rnd(0, W), y: rnd(-H, H), r: 1.2 + z * z * 5.5, vy: 14 + z * 46, ph: rnd(0, TAU), sw: rnd(.6, 1.4) }; },
      step: (p, dt, W, H, t) => { p.y += p.vy * dt; p.x += Math.sin(t * p.sw + p.ph) * (8 + p.z * 16) * dt; if (p.y > H + 12) { p.y = -12; p.x = rnd(0, W); } },
      draw: (g, p) => {
        const a = .35 + p.z * .6; const soft = p.z > .7 ? .35 : p.z > .4 ? .6 : .9; // 手前の粒ほどピントが外れる
        const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 1.6);
        gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(soft, `rgba(240,248,255,${a * .55})`); gr.addColorStop(1, 'rgba(240,248,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, p.r * 1.6, 0, TAU); g.fill();
      },
      tint: ['rgba(40,70,120,.0)', 'rgba(40,70,120,.30)'],
    },
    petals: {
      count: 26,
      make: (W, H) => { const z = Math.random(); return { z, x: rnd(-20, W), y: rnd(-H, H), s: 5 + z * 9, vy: 18 + z * 34, vx: 10 + z * 16, ph: rnd(0, TAU), rot: rnd(0, TAU), vr: rnd(-1.4, 1.4), fl: rnd(1.6, 3.2) }; },
      step: (p, dt, W, H, t) => { p.y += p.vy * dt; p.x += (p.vx + Math.sin(t * .9 + p.ph) * 14) * dt; p.rot += p.vr * dt; if (p.y > H + 20 || p.x > W + 20) { p.y = -20; p.x = rnd(-40, W); } },
      draw: (g, p, t) => {
        const flip = Math.cos(t * p.fl + p.ph); // 花びらが裏返る = 3D のひらひら
        const lit = .55 + .45 * Math.abs(flip);
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.scale(1, .25 + .75 * Math.abs(flip));
        if (p.z > .75) g.filter = 'blur(.9px)';
        const gr = g.createLinearGradient(-p.s, 0, p.s, 0);
        gr.addColorStop(0, `hsl(340 ${70 + lit * 20}% ${70 + lit * 22}%)`); gr.addColorStop(.7, `hsl(345 85% ${82 + lit * 12}%)`); gr.addColorStop(1, 'hsl(350 60% 96%)');
        g.fillStyle = gr; g.globalAlpha = .55 + p.z * .45;
        g.beginPath(); g.moveTo(0, -p.s * .7);
        g.bezierCurveTo(p.s * .95, -p.s * .75, p.s * .85, p.s * .55, 0, p.s * .8); // 先端に切れ込みのある花びら
        g.bezierCurveTo(-p.s * .85, p.s * .55, -p.s * .95, -p.s * .75, 0, -p.s * .7);
        g.fill();
        g.strokeStyle = 'rgba(190,70,110,.28)'; g.lineWidth = .6; g.beginPath(); g.moveTo(0, -p.s * .5); g.lineTo(0, p.s * .55); g.stroke(); // 筋
        g.restore();
      },
      tint: ['rgba(255,180,200,.0)', 'rgba(255,170,195,.16)'],
    },
    stars: {
      count: 34, shooting: true,
      make: (W, H) => { const z = Math.random(); return { z, x: rnd(0, W), y: rnd(0, H), r: .6 + z * 2.1, ph: rnd(0, TAU), sp: rnd(.8, 2.6), vx: 1.5 + z * 4 }; },
      step: (p, dt, W) => { p.x += p.vx * dt; if (p.x > W + 6) p.x = -6; },
      draw: (g, p, t) => {
        const tw = .45 + .55 * (.5 + .5 * Math.sin(t * p.sp + p.ph)); const R = p.r * 5;
        const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
        gr.addColorStop(0, `rgba(255,246,210,${tw})`); gr.addColorStop(.25, `rgba(255,225,150,${tw * .4})`); gr.addColorStop(1, 'rgba(255,225,150,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, R, 0, TAU); g.fill();
        if (p.r > 2) { g.strokeStyle = `rgba(255,250,225,${tw * .65})`; g.lineWidth = .7; g.beginPath(); g.moveTo(p.x - R * .75, p.y); g.lineTo(p.x + R * .75, p.y); g.moveTo(p.x, p.y - R * .75); g.lineTo(p.x, p.y + R * .75); g.stroke(); } // 4方向の光条
      },
      tint: ['rgba(20,24,70,.55)', 'rgba(70,40,120,.45)'],
    },
    fireflies: {
      count: 22,
      make: (W, H) => { const z = Math.random(); return { z, x: rnd(0, W), y: rnd(0, H), r: 1.6 + z * 3, ph: rnd(0, TAU), sp: rnd(.4, 1.1), ax: rnd(14, 36), ay: rnd(8, 22), bx: 0, by: 0, bl: rnd(.9, 2.2) }; },
      step: (p, dt, W, H, t) => { if (!p.bx) { p.bx = p.x; p.by = p.y; } p.x = p.bx + Math.sin(t * p.sp + p.ph) * p.ax; p.y = p.by + Math.cos(t * p.sp * 1.3 + p.ph) * p.ay; },
      draw: (g, p, t) => {
        const pulse = Math.max(0, Math.sin(t * p.bl + p.ph)); const a = .12 + .88 * pulse * pulse; const R = p.r * 6 * (.6 + .4 * pulse);
        g.globalCompositeOperation = 'lighter';
        const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
        gr.addColorStop(0, `rgba(255,255,190,${a})`); gr.addColorStop(.18, `rgba(220,255,120,${a * .7})`); gr.addColorStop(1, 'rgba(120,255,80,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, R, 0, TAU); g.fill();
        g.globalCompositeOperation = 'source-over';
      },
      tint: ['rgba(6,24,20,.55)', 'rgba(8,40,30,.5)'],
    },
    bubbles: {
      count: 20,
      make: (W, H) => { const z = Math.random(); return { z, x: rnd(0, W), y: rnd(0, H * 1.4), r: 3 + z * z * 13, vy: 14 + z * 30, ph: rnd(0, TAU), wob: rnd(.8, 1.8) }; },
      step: (p, dt, W, H, t) => { p.y -= p.vy * dt; p.x += Math.sin(t * p.wob + p.ph) * 10 * dt; if (p.y < -p.r * 2) { p.y = H + p.r * 2; p.x = rnd(0, W); } },
      draw: (g, p) => {
        const gr = g.createRadialGradient(p.x - p.r * .25, p.y - p.r * .3, p.r * .1, p.x, p.y, p.r);
        gr.addColorStop(0, 'rgba(255,255,255,.04)'); gr.addColorStop(.72, 'rgba(180,225,255,.10)'); gr.addColorStop(.93, 'rgba(210,240,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,.18)');
        g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill(); // ガラスの球
        g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.ellipse(p.x - p.r * .38, p.y - p.r * .42, p.r * .22, p.r * .13, -.7, 0, TAU); g.fill(); // ハイライト
        g.fillStyle = 'rgba(160,220,255,.25)'; g.beginPath(); g.arc(p.x + p.r * .35, p.y + p.r * .4, p.r * .12, 0, TAU); g.fill(); // 反射光
      },
      tint: ['rgba(10,70,130,.0)', 'rgba(10,90,150,.40)'],
    },
  };

  // 3D にしかない景色は、2D では近い粒で代わりに出す
  const ALIAS = { aurora: 'stars', fireworks: 'stars', sparkle: 'stars', clouds: 'stars', lanterns: 'fireflies', rain: 'snow', maple: 'petals' };
  function init(cv) {
    const kind = KINDS[cv.dataset.fx] || KINDS[ALIAS[cv.dataset.fx]]; if (!kind || cv._fx) return;
    const s = { cv, kind, g: cv.getContext('2d'), ps: [], W: 0, H: 0, vis: true, t: Math.random() * 100, shoot: null, next: rnd(2, 5) };
    cv._fx = s;
    const fit = () => {
      const r = cv.getBoundingClientRect(); if (!r.width) return;
      const d = Math.min(2, devicePixelRatio || 1); s.W = r.width; s.H = r.height;
      cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); s.g.setTransform(d, 0, 0, d, 0, 0);
      if (!s.ps.length) s.ps = Array.from({ length: Math.round(kind.count * Math.min(1, Math.max(.5, r.width / 360))) }, () => kind.make(s.W, s.H));
    };
    s.fit = fit; fit();
    new ResizeObserver(fit).observe(cv);
    new IntersectionObserver((e) => { s.vis = e[0].isIntersecting; kick(); }).observe(cv);
    live.add(s);
    frame(s, 0); // 動かせない環境でも1枚は描く
  }

  function frame(s, dt) {
    const { g, kind, W, H } = s; if (!W) return;
    s.t += dt; g.clearRect(0, 0, W, H);
    if (kind.tint) { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, kind.tint[0]); gr.addColorStop(1, kind.tint[1]); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
    for (const p of s.ps) { if (dt) kind.step(p, dt, W, H, s.t); kind.draw(g, p, s.t); }
    if (kind.shooting) { // 流れ星
      s.next -= dt;
      if (s.next <= 0 && !s.shoot) { s.shoot = { x: rnd(W * .3, W), y: rnd(0, H * .4), life: 0 }; s.next = rnd(3, 7); }
      if (s.shoot) {
        const m = s.shoot; m.life += dt; m.x -= 420 * dt; m.y += 190 * dt;
        const a = Math.max(0, 1 - m.life / .9); const gr = g.createLinearGradient(m.x, m.y, m.x + 70, m.y - 31);
        gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.strokeStyle = gr; g.lineWidth = 1.6; g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(m.x + 70, m.y - 31); g.stroke();
        if (m.life > .9) s.shoot = null;
      }
    }
  }

  function loop(now) {
    raf = 0; const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
    let any = false;
    for (const s of live) {
      if (!s.cv.isConnected) { live.delete(s); continue; }
      if (s.vis) { frame(s, dt); any = true; }
    }
    if (any && !document.hidden && !reduce) raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf && !reduce && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } }

  // 3D 表示 (html[data-fx3d]) のときは、three.js 版 (/fx3d.js) に任せる。読み込めない・WebGL が使えないときは2Dに戻る
  let m3 = null; // null=未読込 / モジュール / false=失敗
  const want3d = () => document.documentElement.dataset.fx3d === '1';
  async function load3d() {
    if (m3 !== null) return m3;
    m3 = undefined; // 読み込み中
    try {
      const probe = document.createElement('canvas'); if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no webgl');
      m3 = await import(`/fx3d.js?v=${SRC_V}`); m3.start();
    } catch (e) { m3 = false; document.documentElement.removeAttribute('data-fx3d'); }
    scan(); return m3;
  }
  function scan() {
    if (want3d() && m3 !== false) { if (m3 == null) load3d(); document.querySelectorAll('canvas.fx-canvas[data-fx]').forEach((c) => { if (m3 && !m3.handles(c)) init(c); }); kick(); return; }
    document.querySelectorAll('canvas.fx-canvas[data-fx]').forEach(init); kick();
  }
  document.addEventListener('visibilitychange', kick);
  let timer = 0;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(scan, 60); }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
