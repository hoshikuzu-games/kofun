// ぷよ落とし: 同じ色を4つつなげて消す落ちものパズル。ひとりでも、CPUとの対戦でも遊べる。(端末の中だけで動く)
(() => {
  const W = 6; const H = 13; const COLORS = 4; const GARB = 5;
  const CP = [0, 8, 16, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608, 640, 672];
  const CB = [0, 0, 3, 6, 12, 24]; const GB = [0, 0, 0, 0, 0, 2, 3, 4, 5, 6, 7, 10];
  const OFF = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const rng = (seed) => { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const newBoard = () => Array.from({ length: H }, () => Array(W).fill(0));
  const clone = (b) => b.map((r) => r.slice());
  function gravity(b) {
    let moved = false;
    for (let x = 0; x < W; x++) { let w = H - 1; for (let y = H - 1; y >= 0; y--) if (b[y][x]) { if (y !== w) { b[w][x] = b[y][x]; b[y][x] = 0; moved = true; } w--; } }
    return moved;
  }
  // 1回ぶんの「消える」を処理する。消えるものがなければ null
  function popOnce(b, chain) {
    const seen = Array.from({ length: H }, () => Array(W).fill(false)); const groups = [];
    for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
      const c = b[y][x]; if (c < 1 || c > COLORS || seen[y][x]) continue;
      const cells = []; const st = [[x, y]]; seen[y][x] = true;
      while (st.length) { const [p, q] = st.pop(); cells.push([p, q]); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = p + dx; const d = q + dy; if (a >= 0 && a < W && d >= 1 && d < H && !seen[d][a] && b[d][a] === c) { seen[d][a] = true; st.push([a, d]); } } }
      if (cells.length >= 4) groups.push({ c, cells });
    }
    if (!groups.length) return null;
    let n = 0; let gb = 0; const colors = new Set(); const all = [];
    for (const g of groups) { n += g.cells.length; colors.add(g.c); gb += GB[Math.min(g.cells.length, 11)]; for (const c of g.cells) all.push(c); }
    for (const [x, y] of all) b[y][x] = 0;
    for (const [x, y] of all) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = x + dx; const d = y + dy; if (a >= 0 && a < W && d >= 1 && d < H && b[d][a] === GARB) { b[d][a] = 0; all.push([a, d]); } }
    const mult = Math.max(1, Math.min(999, CP[Math.min(chain, 23)] + CB[Math.min(colors.size, 5)] + gb));
    return { n, score: 10 * n * mult, cells: all };
  }
  function resolveAll(b) { // CPUの先読み用: 最後まで連鎖させる
    let chain = 0; let score = 0; gravity(b);
    for (;;) { const r = popOnce(b, chain); if (!r) break; chain++; score += r.score; gravity(b); }
    return { chain, score };
  }

  class Game {
    constructor(seed) {
      this.rand = rng(seed); this.board = newBoard(); this.queue = [this.pair(), this.pair(), this.pair()];
      this.score = 0; this.chain = 0; this.maxChain = 0; this.state = 'play'; this.incoming = 0; this.acc = 0; this.placed = 0;
      this.fallT = 0; this.lockT = 0; this.phaseT = 0; this.flash = null; this.flashT = 0; this.onSend = null; this.lastGarbage = 0;
      this.spawn();
    }
    pair() { return [1 + Math.floor(this.rand() * COLORS), 1 + Math.floor(this.rand() * COLORS)]; }
    spawn() {
      if (this.board[1][2] || this.board[0][2]) { this.state = 'over'; return; }
      const [a, b] = this.queue.shift(); this.queue.push(this.pair());
      this.cur = { x: 2, y: 1, rot: 0, a, b }; this.state = 'play'; this.fallT = 0; this.lockT = 0;
    }
    free(x, y) { return x >= 0 && x < W && y >= 0 && y < H && !this.board[y][x]; }
    fits(x, y, rot) { const [dx, dy] = OFF[rot]; return this.free(x, y) && this.free(x + dx, y + dy); }
    move(d) { const c = this.cur; if (this.state === 'play' && this.fits(c.x + d, c.y, c.rot)) { c.x += d; this.lockT = Math.min(this.lockT, 200); return true; } return false; }
    rotate(d) {
      const c = this.cur; if (this.state !== 'play') return false;
      const nr = (c.rot + d + 4) % 4; const [dx, dy] = OFF[nr];
      if (this.fits(c.x, c.y, nr)) { c.rot = nr; return true; }
      if (this.fits(c.x - dx, c.y - dy, nr)) { c.x -= dx; c.y -= dy; c.rot = nr; return true; }
      return false;
    }
    interval() { return Math.max(300, 900 - this.placed * 4); }
    update(dt, soft) {
      if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash = null; }
      if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) this.msg = null; }
      if (this.state === 'play') {
        const c = this.cur;
        this.fallT += dt;
        const iv = soft ? 40 : this.interval();
        while (this.fallT >= iv) {
          this.fallT -= iv;
          if (this.fits(c.x, c.y + 1, c.rot)) { c.y++; this.lockT = 0; if (soft) this.score += 1; } else { this.fallT = 0; break; }
        }
        if (!this.fits(c.x, c.y + 1, c.rot)) { this.lockT += dt; if (this.lockT >= (soft ? 60 : 380)) this.lock(); }
      } else if (this.state === 'pop') {
        this.phaseT -= dt;
        if (this.phaseT <= 0) this.popStep();
      }
    }
    lock() {
      const c = this.cur; const [dx, dy] = OFF[c.rot];
      this.board[c.y][c.x] = c.a; this.board[c.y + dy][c.x + dx] = c.b; this.cur = null; this.placed++;
      gravity(this.board); this.chain = 0; this.state = 'pop'; this.phaseT = 120;
    }
    popStep() {
      const r = popOnce(this.board, this.chain);
      if (r) {
        this.chain++; this.maxChain = Math.max(this.maxChain, this.chain); this.score += r.score; this.flash = r.cells; this.flashT = 320;
        this.acc += r.score; let send = Math.floor(this.acc / 70); this.acc -= send * 70;
        if (this.zk) { this.zk = false; send += 30; this.score += 2100; this.zkBonus = true; } // 全消しのあとの連鎖に、おじゃま30個と2100点
        if (send > 0 && this.onSend) this.onSend(send);
        gravity(this.board); this.phaseT = 420; this.lastChainScore = r.score; return;
      }
      if (this.chain > 0 && this.board.every((row, y) => y < 1 || row.every((c) => !c))) { this.zk = true; this.msg = '全消し！'; this.msgT = 1600; } // 盤面が空になった
      if (this.incoming > 0) {
        if (!this.warned) { this.warned = true; this.phaseT = 1100; return; } // 降る数を見せてから、1秒ほどあとに落とす
        this.warned = false; this.dropGarbage();
      }
      this.spawn();
    }
    dropGarbage() {
      const n = Math.min(this.incoming, 30); this.incoming -= n; this.lastGarbage = n;
      let left = n;
      while (left > 0) {
        const cols = [0, 1, 2, 3, 4, 5].sort(() => Math.random() - 0.5).slice(0, Math.min(6, left)); left -= cols.length;
        for (const x of cols) { for (let y = H - 1; y >= 0; y--) if (!this.board[y][x]) { this.board[y][x] = GARB; break; } }
      }
      gravity(this.board);
    }
    // 今のぷよが落ちて止まる位置
    ghost() {
      const c = this.cur; if (!c) return null; let y = c.y;
      while (this.fits(c.x, y + 1, c.rot)) y++;
      return { x: c.x, y, rot: c.rot };
    }
  }

  // ---- CPU ----
  const LEVELS = { 1: { every: 560, noise: 60, look: 0 }, 2: { every: 380, noise: 20, look: 1 }, 3: { every: 250, noise: 4, look: 1 } };
  function evalBoard(b, res, level) {
    let v = res.chain * res.chain * (level === 1 ? 25 : 70) + res.score / 25;
    const hs = Array(W).fill(0);
    for (let x = 0; x < W; x++) { let y = 0; while (y < H && !b[y][x]) y++; hs[x] = H - y; }
    if (b[1][2] || b[0][2]) return -1e6;
    for (let x = 0; x < W; x++) v -= hs[x] * hs[x] * 0.35;
    if (hs[2] >= 10) v -= 3000;
    for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
      const c = b[y][x]; if (c < 1 || c > COLORS) continue;
      if (x + 1 < W && b[y][x + 1] === c) v += 4;
      if (y + 1 < H && b[y + 1][x] === c) v += 4;
    }
    return v;
  }
  function drop(b, x, rot, a, bb) { // 縦に落としたときの置き場所。置けなければ null
    const [dx] = OFF[rot]; const sx = x + dx; if (sx < 0 || sx >= W) return null;
    const low = (col) => { for (let y = H - 1; y >= 0; y--) if (!b[y][col]) return y; return -1; };
    const nb = clone(b);
    if (rot === 0) { const y = low(x); if (y < 1) return null; nb[y][x] = a; nb[y - 1][x] = bb; } else if (rot === 2) { const y = low(x); if (y < 1) return null; nb[y][x] = bb; nb[y - 1][x] = a; } else { const y1 = low(x); const y2 = low(sx); if (y1 < 0 || y2 < 0) return null; nb[y1][x] = a; nb[y2][sx] = bb; }
    return nb;
  }
  class Cpu {
    constructor(game, level) { this.g = game; this.lv = LEVELS[level] || LEVELS[2]; this.level = level; this.t = 0; this.target = null; this.piece = null; }
    plan() {
      const g = this.g; const c = g.cur; let best = null; let bv = -Infinity;
      for (let rot = 0; rot < 4; rot++) for (let x = 0; x < W; x++) {
        const nb = drop(g.board, x, rot, c.a, c.b); if (!nb) continue;
        const res = resolveAll(nb); let v = evalBoard(nb, res, this.level) + (Math.random() - 0.5) * this.lv.noise;
        if (this.lv.look && v > -1e5) { // 次のぷよを置いた先も、少し見る
          const [na, nbb] = g.queue[0]; let bb2 = -Infinity;
          for (let r2 = 0; r2 < 4; r2++) for (let x2 = 0; x2 < W; x2++) { const n2 = drop(nb, x2, r2, na, nbb); if (!n2) continue; const r = resolveAll(n2); bb2 = Math.max(bb2, evalBoard(n2, r, this.level)); }
          if (bb2 > -Infinity) v = v * 0.6 + bb2 * 0.6;
        }
        if (v > bv) { bv = v; best = { x, rot }; }
      }
      this.target = best || { x: c.x, rot: c.rot }; this.piece = c;
    }
    // 1回の呼び出しで、1つ操作する。soft を返す
    update(dt) {
      const g = this.g; if (g.state !== 'play' || !g.cur) { this.piece = null; return false; }
      if (this.piece !== g.cur) this.plan();
      this.t += dt; if (this.t < this.lv.every) return !!this.target && g.cur.rot === this.target.rot && g.cur.x === this.target.x;
      this.t = 0; const c = g.cur;
      if (c.rot !== this.target.rot) { g.rotate((this.target.rot - c.rot + 4) % 4 === 3 ? -1 : 1); } else if (c.x < this.target.x) g.move(1); else if (c.x > this.target.x) g.move(-1);
      return c.rot === this.target.rot && c.x === this.target.x;
    }
  }

  const api = { W, H, GARB, COLORS, Game, Cpu, popOnce, gravity, resolveAll, newBoard, rng, OFF };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---- 画面 ----
  const root = document.querySelector('[data-puyo]'); if (!root) return;
  const $ = (s) => root.querySelector(s);
  const PAL = ['', 'ff5065', '25e09e', '469cff', 'ffc72c', 'a0adbe'];
  let mode = null; let me = null; let foe = null; let cpu = null; let raf = 0; let last = 0; let over = false;
  const keys = { down: false }; let held = null;
  const best = () => Number(localStorage.getItem('kofun:puyo:best') || 0);

  // 正射影で球と光線の交点を求め、法線で拡散光・鏡面光・縁の反射を計算。
  // 色ごとに1回だけ描画し、同じ盤上ではテクスチャを再利用する。
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const orbs = new Map();
  function sphere(c) {
    if (orbs.has(c)) return orbs.get(c);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    const g = cv.getContext('2d');
    const img = g.createImageData(96,96);
    const rgb = PAL[c].match(/../g).map(h=>parseInt(h,16));
    for (let i=0; i<96*96; i++) {
      const x=(i%96-47.5)/48, y=(Math.floor(i/96)-47.5)/48;
      const r=x*x+y*y;
      if (r>1) continue;
      const z=Math.sqrt(1-r);
      const light=Math.max(0,-.43*x-.64*y+.64*z);
      const gloss=Math.pow(Math.max(0,-.25*x-.41*y+.877*z),65);
      const rim=Math.pow(1-z,2);
      for(let j=0;j<3;j++) img.data[i*4+j]=rgb[j]*(.43+.83*light)+gloss*240+rim*(68+j*31)+Math.max(0,y-.55)*rgb[j];
      img.data[i*4+3]=Math.min(255,(1-r)*6000);
    }
    g.putImageData(img,0,0);
    // 埴輪の顔と、色ごとに異なる頭飾り
    g.fillStyle='#162031'; g.strokeStyle='#162031'; g.lineWidth=5; g.lineCap='round';
    const oval=(x,y,w,h)=>{g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);g.fill();};
    if (c===GARB) {
      g.strokeRect(25,28,46,38); g.fillRect(33,41,30,10);
    } else {
      for (const x of [31,65]) {
        if(c===2){g.beginPath();g.arc(x,53,8,Math.PI,2*Math.PI);g.stroke();}
        else oval(x,49,6,c===4?6:11);
      }
      if(c===3) oval(48,64,6,8);
      else {g.beginPath();g.arc(48,57,9,.35,2.8);g.stroke();}
      g.fillStyle='#fff3a9'; oval(48,21,5,5);
      if(c===1) {oval(37,19,4,4);oval(59,19,4,4);}
      if(c===2) {g.fillRect(39,18,18,6);}
      if(c===3) {g.fillRect(45,12,6,16);}
      if(c===4) {g.fillStyle='#ff805f';oval(24,61,7,4);oval(72,61,7,4);}
    }
    orbs.set(c,cv); return cv;
  }
  function drawBlob(ctx,x,y,s,c,board,bx,by) {
    if (!PAL[c]) return;
    const bounce = !calm && board ? .04*Math.sin(performance.now()*.005+bx*.6+by*.9) : 0;
    ctx.drawImage(sphere(c),x+s*(.025-bounce/2),y+s*(.025+bounce),s*(.95+bounce),s*(.95-bounce));
  }
  function draw(cv, g) {
    const ctx = cv.getContext('2d'); const s = cv.width / W; const top = s * 3; ctx.clearRect(0, 0, cv.width, cv.height);
    const bg=ctx.createLinearGradient(0,top,0,cv.height);
    bg.addColorStop(0,'#38214e'); bg.addColorStop(1,'#151839');
    ctx.fillStyle=bg; ctx.fillRect(0,top,cv.width,cv.height-top);
    for(let y=0;y<H-1;y++) for(let x=0;x<W;x++){
      ctx.fillStyle=(x+y)%2?'#91cbff0b':'#ffffff04';
      ctx.fillRect(x*s+1,top+y*s+1,s-2,s-2);
    }
    ctx.fillStyle='#312046'; ctx.fillRect(0,0,cv.width,top);
    ctx.fillStyle='#ffebb5'; ctx.font='bold '+s*.38+'px sans-serif'; ctx.textAlign='left';
    ctx.fillText('NEXT',s*.25,s*.59);
    ctx.fillText('連鎖',s*4.48,s*.59);
    ctx.font='bold '+s*.79+'px sans-serif'; ctx.fillStyle='#ffdf83';
    ctx.fillText(String(g.chain || 0),s*4.6,s*1.56);
    g.queue.slice(0,2).forEach((p,i)=>{
      const size=s*(i ? .68 : .92), x=s*(i?2.42:.24);
      drawBlob(ctx,x,s*.83,size,p[1]); drawBlob(ctx,x+size,s*.83,size,p[0]);
    });
    // おじゃま予告
    if (g.zk && !g.incoming) { ctx.fillStyle = '#e2552b'; ctx.font = `bold ${s * 0.34}px sans-serif`; ctx.textAlign = 'right'; ctx.fillText('全消しボーナス待ち', cv.width - s * 0.15, s * 2.78); }
    if (g.incoming > 0) { // ぷよぷよと同じ: 上の段にアイコンを並べる(小=1・大=6・岩=30・星=180)
      let rest = g.incoming; const icons = [];
      for (const k of [180, 30, 6, 1]) while (rest >= k && icons.length < 6) { icons.push(k); rest -= k; }
      const cy = s * 2.52; let ix = s * 0.45;
      for (const k of icons) {
        const r = s * ({ 1: 0.22, 6: 0.34, 30: 0.4, 180: 0.4 }[k]);
        ctx.save(); ctx.translate(ix, cy);
        if (k === 180) { ctx.fillStyle = '#f2b600'; ctx.beginPath(); for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.45 : r * 1.05; const an = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.closePath(); ctx.fill(); }
        else {
          ctx.fillStyle = k === 30 ? '#7b8190' : '#a9afbd'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
          if (k === 30) { ctx.fillStyle = '#5d6370'; ctx.beginPath(); ctx.arc(r * 0.35, r * 0.2, r * 0.3, 0, Math.PI * 2); ctx.arc(-r * 0.4, -r * 0.15, r * 0.2, 0, Math.PI * 2); ctx.fill(); }
          ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.3, r * 0.28, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore(); ix += r * 2 + s * 0.12;
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(2 * s, top, s, s * 0.04);
    // 同じ色の間に弾力のあるつなぎ目を描く。顔とハイライトはその上に重ねる。
    for(let y=1;y<H;y++) for(let x=0;x<W;x++) {
      const c=g.board[y][x];
      if(!PAL[c] || c===GARB) continue;
      for(const [dx,dy] of [[1,0],[0,1]]) {
        if(g.board[y+dy]?.[x+dx]!==c) continue;
        const cx=(x+.5)*s, cy=top+(y-.5)*s;
        const grad=ctx.createLinearGradient(cx-dy*s*.33,cy-dx*s*.33,cx+dy*s*.33,cy+dx*s*.33);
        grad.addColorStop(0,'#'+PAL[c]); grad.addColorStop(.65,'#'+PAL[c]);grad.addColorStop(1,'#282746');
        ctx.strokeStyle=grad;ctx.lineWidth=.66*s;
        ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+dx*s,cy+dy*s);ctx.stroke();
      }
    }
    for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) { const c = g.board[y][x]; if (c) drawBlob(ctx, x * s, top + (y - 1) * s, s, c, g.board, x, y); }
    if (g.cur) {
      const gh = g.ghost(); const c = g.cur; const [dx, dy] = OFF[c.rot];
      const slide = !calm && g.fits?.(c.x,c.y+1,c.rot) ? Math.min(.9,g.fallT/(g===me && keys.down ? 40 : g.interval())) : 0;
      if (gh) { ctx.globalAlpha = 0.25; for (const [px, py, col] of [[gh.x, gh.y, c.a], [gh.x + dx, gh.y + dy, c.b]]) if (py >= 1) drawBlob(ctx, px * s, top + (py - 1) * s, s, col); ctx.globalAlpha = 1; }
      for (const [px, py, col] of [[c.x, c.y, c.a], [c.x + dx, c.y + dy, c.b]]) if (py >= 1) drawBlob(ctx, px * s, top + (py - 1 + slide) * s, s, col);
    }
    if (g.flash) {
      const t=calm ? .45 : 1-g.flashT/320;
      ctx.save(); ctx.globalAlpha=1-t*t;
      for(const [x,y] of g.flash) if(y>=1) {
        for(let i=0;i<7;i++) {
          const a=i*2*Math.PI/7+x;
          ctx.fillStyle=i%2?'#fff8ad':'#ff98b9';
          ctx.beginPath();
          ctx.arc((x+.5+Math.cos(a)*t)*s,top+(y-.5+Math.sin(a)*t-.5*t+t*t)*s,s*(.13-.08*t),0,Math.PI*2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.fillStyle='#ffea8e';ctx.strokeStyle='#452452';ctx.lineWidth=s*.14;
      ctx.font='900 '+s*.82+'px sans-serif';ctx.textAlign='center';
      const txt=g.chain>1 ? g.chain+'連鎖！' : '+'+g.lastChainScore;
      ctx.strokeText(txt,cv.width/2,top+s*3);ctx.fillText(txt,cv.width/2,top+s*3);
    }
    if (g.msg) { ctx.save(); ctx.font = `bold ${s * 0.95}px sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#7a2d00'; ctx.fillStyle = '#ffd54a'; ctx.strokeText(g.msg, cv.width / 2, top + s * 5); ctx.fillText(g.msg, cv.width / 2, top + s * 5); ctx.restore(); }
  }

  function fit() {
    const box = $('[data-boards]'); const total = box.clientWidth - 16; const two = !!foe;
    const wide=matchMedia('(orientation:landscape) and (max-height:640px)').matches;
    const usable=window.innerHeight-box.getBoundingClientRect().top-(wide ? 55 : 125);
    const cell = Math.max(13, Math.min(Math.floor((two ? (total - 10) / 2 : Math.min(total, 340)) / W), Math.floor(usable / (3 + H - 1))));
    const w = cell * W;
    for (const cv of root.querySelectorAll('canvas')) { cv.width = w * 2; cv.height = cv.width / W * (3 + H - 1); cv.style.width = w + 'px'; cv.style.height = ''; }
  }
  let tracked, placed, chain;
  function hud() {
    if (tracked === me) {
      if (me.placed > placed) window.kofunSE?.play('drop');
      if (me.chain > chain) window.kofunSE?.play('chain',me.chain);
    }
    tracked=me; placed=me.placed; chain=me.chain;
    $('[data-score="me"]').textContent = String(me.score);
    if (foe) $('[data-score="foe"]').textContent = String(foe.score);
    else $('[data-best]').textContent = String(Math.max(best(), me.score));
  }
  function finish(win) {
    window.kofunSE?.play(win ? 'finish' : 'fail');
    over = true; cancelAnimationFrame(raf);
    if (!foe) localStorage.setItem('kofun:puyo:best', String(Math.max(best(), me.score)));
    const t = foe ? (win ? '勝ち！' : '負け') : 'ゲームオーバー';
    stopHold(); $('[data-count]').hidden = true;
    $('[data-over-title]').textContent = t;
    $('[data-over-sub]').textContent = foe ? `あなたのスコア ${me.score} ・ 最大 ${me.maxChain}連鎖` : `スコア ${me.score} ・ 最大 ${me.maxChain}連鎖 ・ ベスト ${Math.max(best(), me.score)}`;
    $('[data-over]').hidden = false;
  }
  function loop(ts) {
    const dt = Math.min(50, ts - (last || ts)); last = ts;
    if (online) return onlineLoop(dt);
    if (me.state !== 'over' && (!foe || foe.state !== 'over')) {
      me.update(dt, keys.down); if (foe) { const soft = cpu.update(dt); foe.update(dt, soft); }
      if (me.state === 'over') finish(false); else if (foe && foe.state === 'over') finish(true);
    } else if (!over) finish(foe ? foe.state === 'over' && me.state !== 'over' : false);
    draw($('[data-cv="me"]'), me); if (foe) draw($('[data-cv="foe"]'), foe); hud();
    if (!over) raf = requestAnimationFrame(loop);
  }
  // ---- オンライン対戦: それぞれの端末で遊び、盤面だけを送りあう ----
  const ROOM = root.dataset.room || null;
  let online = null; let es = null; let lastSent = ''; let sendT = 0; let seq = 0; let rseq = -1;
  const post = (path, body) => fetch(`/games/puyo/r/${ROOM}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).then((r) => r.json()).catch(() => ({ ok: false }));
  const remote = () => ({ board: newBoard(), cur: null, queue: [[1, 1], [1, 1]], incoming: 0, chain: 0, flash: null, score: 0, state: 'play', maxChain: 0, ghost: () => null });
  function applySnap(m) {
    if (m.n <= rseq) return; rseq = m.n;
    const f = foe; if (!f) return;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f.board[y][x] = Number(m.b[y * W + x]) || 0;
    f.cur = m.c ? { x: m.c[0], y: m.c[1], rot: m.c[2], a: m.c[3], b: m.c[4] } : null;
    f.queue = m.q || f.queue; f.score = m.s || 0; f.incoming = m.i || 0; f.warned = false; f.chain = m.ch || 0;
  }
  function sendSnap(force) {
    const t = Date.now(); if (!force && t - sendT < 90) return; sendT = t;
    const c = me.cur;
    const snap = { t: 'snap', n: ++seq, b: me.board.map((r) => r.join('')).join(''), c: c ? [c.x, c.y, c.rot, c.a, c.b] : null, q: me.queue.slice(0, 2), s: me.score, i: me.incoming, ch: me.chain };
    const key = JSON.stringify({ ...snap, n: 0 }); if (!force && key === lastSent) return; lastSent = key; post('msg', snap);
  }
  function onlineLoop(dt) {
    const o = online; const left = o.startAt - Date.now();
    const cnt = $('[data-count]');
    if (left > 0) { cnt.hidden = false; cnt.textContent = String(Math.ceil(left / 1000)); } else { cnt.hidden = true; if (me.state !== 'over') me.update(dt, keys.down); }
    if (me.state === 'over' && !o.sentOver) { o.sentOver = true; post('msg', { t: 'over' }); }
    if (left <= 0) sendSnap(false);
    draw($('[data-cv="me"]'), me); draw($('[data-cv="foe"]'), foe); hud();
    if (!over) raf = requestAnimationFrame(loop);
  }
  function startOnline(st) {
    if (online) return; mode = 'online'; over = false;
    $('[data-wait]').hidden = true; $('[data-menu]').hidden = true; $('[data-play]').hidden = false; $('[data-over]').hidden = true;
    const skew = st.serverNow - Date.now();
    online = { startAt: st.startAt - skew, sentOver: false };
    me = new Game(st.seed); foe = remote(); cpu = null;
    me.onSend = (n) => { const o2 = Math.min(me.incoming, n); me.incoming -= o2; if (n - o2 > 0) post('msg', { t: 'g', n: n - o2 }); };
    const other = st.players[1 - st.you]; $('[data-foe-name]').textContent = other ? other.name : '相手';
    root.classList.add('versus'); $('[data-foe-box]').hidden = false; $('[data-best-box]').hidden = true; fit(); last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  }
  function connectRoom() {
    es = new EventSource(`/games/puyo/r/${ROOM}/events`);
    es.addEventListener('state', (e) => {
      const st = JSON.parse(e.data);
      if (st.status === 'wait') { $('[data-wait]').hidden = false; $('[data-cancel]').hidden = st.you !== 0; if (st.you !== 0) $('[data-wait-title]').textContent = '参加しています…'; return; }
      if (st.status === 'play') startOnline(st);
      if (st.status === 'done' && !over) {
        if (!online) { $('[data-wait]').hidden = true; $('[data-menu]').hidden = false; return; }
        const win = st.result.winner === st.you; finish(win);
        if (st.result.reason === 'leave') $('[data-over-sub]').textContent = '相手が離れました。';
        if (st.result.reason === 'resign') $('[data-over-sub]').textContent = win ? '相手が降参しました。' : '降参しました。';
        es.close();
      }
    });
    es.addEventListener('msg', (e) => { const m = JSON.parse(e.data); if (!online) return; if (m.t === 'snap') applySnap(m); else if (m.t === 'g' && me) me.incoming += m.n; });
    es.addEventListener('gone', () => { es.close(); location.href = '/games/puyo'; });
    // 入口から来た人は、参加の手続きもする
    if (root.dataset.join === '1') post('join', {});
  }
  function start(m) {
    mode = m; over = false; $('[data-over]').hidden = true; $('[data-menu]').hidden = true; $('[data-play]').hidden = false;
    const seed = (Math.random() * 2 ** 31) | 0; me = new Game(seed); foe = null; cpu = null;
    $('[data-again]').textContent = m > 0 ? '同じ強さでもう一度' : 'ひとりでもう一度';
    if (m > 0) { foe = new Game(seed); cpu = new Cpu(foe, m); me.onSend = (n) => { const o = Math.min(me.incoming, n); me.incoming -= o; foe.incoming += n - o; }; foe.onSend = (n) => { const o = Math.min(foe.incoming, n); foe.incoming -= o; me.incoming += n - o; }; }
    root.classList.toggle('versus', !!foe); $('[data-foe-box]').hidden = !foe; $('[data-best-box]').hidden = !!foe; fit(); last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  }

  // ---- 操作 ----
  const rotate = d => { if(me.rotate(d)) window.kofunSE?.play('turn'); };
  const act = { left: () => me.move(-1), right: () => me.move(1), rot: () => rotate(1), rotl: () => rotate(-1) };
  const stopHold = () => { if (held) { clearTimeout(held.t1); clearInterval(held.t2); held = null; } keys.down = false; };
  // 自分の盤面で短くタップして回転、横にドラッグして移動、下へスライドして加速
  const field = $('[data-cv="me"]');
  let drag;
  field.addEventListener('pointerdown',e=>{
    if(!me || over || drag) return;
    field.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,cur:me.cur,moved:false};
  });
  field.addEventListener('pointermove',e=>{
    if(!drag || drag.id!==e.pointerId || !me || drag.cur!==me.cur) return;
    const pitch=field.clientWidth/W;
    const steps=Math.trunc((e.clientX-drag.x)/pitch);
    if(steps) {
      for(let i=0;i<Math.min(W,Math.abs(steps));i++) me.move(Math.sign(steps));
      drag.x+=steps*pitch; drag.moved=true;
    }
    if(e.clientY-drag.y>pitch) {keys.down=true;drag.moved=true;}
  });
  for(const ev of ['pointerup','pointercancel','lostpointercapture']) field.addEventListener(ev,e=>{
    if(drag?.id!==e.pointerId) return;
    if(ev==='pointerup' && me && !over && me.cur===drag.cur && !drag.moved) rotate(1);
    keys.down=false; drag=null;
  });
  root.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-ctl]'); if (!b || over || !me) return; e.preventDefault();
    const k = b.dataset.ctl; stopHold();
    if (k==='left' || k==='right') window.kofunSE?.play('select');
    if (k === 'down') { keys.down = true; return; }
    act[k](); if (k === 'left' || k === 'right') held = { t1: setTimeout(() => { held.t2 = setInterval(act[k], 85); }, 190) };
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(ev, (e) => { if (ev !== 'pointerleave' || e.target.closest?.('[data-ctl]')) stopHold(); });
  root.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-ctl]')) e.preventDefault(); });
  window.addEventListener('keydown', (e) => {
    if (!me || over || !document.body.contains(root)) return;
    const m = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'rot', x: 'rot', X: 'rot', z: 'rotl', Z: 'rotl' }[e.key];
    if (e.key === 'ArrowDown') { keys.down = true; e.preventDefault(); } else if (m) { act[m](); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => { if (e.key === 'ArrowDown') keys.down = false; });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-start]'); if (b) start(Number(b.dataset.start));
    if (e.target.closest('[data-again]')) { if (ROOM) location.href = '/games/puyo'; else start(mode); return; }
    if (e.target.closest('[data-cancel]')) { post('action', { type: 'cancel' }).then(() => { location.href = '/games/puyo'; }); return; }
    if (ROOM && e.target.closest('[data-menu-open]')) { if (over || confirm('降参して、対戦をやめますか?')) { (over ? Promise.resolve() : post('action', { type: 'resign' })).then(() => { location.href = '/games/puyo'; }); } return; }
    if (e.target.closest('[data-menu-open]')) { stopHold(); cancelAnimationFrame(raf); over = true; $('[data-over]').hidden = true; $('[data-play]').hidden = true; $('[data-menu]').hidden = false; me = null; }
  });
  window.addEventListener('resize', () => { if (me) fit(); });
  $('[data-best-menu]').textContent = String(best());
  if (ROOM) connectRoom();
})();
