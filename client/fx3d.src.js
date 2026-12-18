// 3D 版の飾り (Three.js)。ビルド: client/build.sh → public/fx3d.js
// WebGL は1つだけ作って使い回し、描いた絵を各要素の 2D canvas に写す (WebGL の同時個数の上限を避けるため)
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, Points, BufferGeometry, BufferAttribute, InstancedMesh, Object3D, InstancedBufferAttribute,
  TorusGeometry, SphereGeometry, BoxGeometry, PlaneGeometry, ShapeGeometry, Shape, CanvasTexture, ShaderMaterial, MeshStandardMaterial, MeshPhysicalMaterial,
  MeshBasicMaterial, PointsMaterial, AdditiveBlending, BackSide, DoubleSide, AmbientLight, DirectionalLight, HemisphereLight, PMREMGenerator, Euler, Quaternion, Vector3,
  SRGBColorSpace, ACESFilmicToneMapping, MathUtils, Float32BufferAttribute,
} from 'three';

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR = () => Math.min(2, devicePixelRatio || 1);

// ---------- 共有レンダラ ----------
let R = null; let env = null; let maxW = 0; let maxH = 0;
function renderer() {
  if (R) return R;
  R = new WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true });
  R.setClearColor(0x000000, 0); R.outputColorSpace = SRGBColorSpace; R.toneMapping = ACESFilmicToneMapping; R.toneMappingExposure = .95;
  R.setScissorTest(true);
  // 反射用の環境 (スタジオのように、明るい面を数枚置いた箱)
  const es = new Scene();
  es.add(new Mesh(new BoxGeometry(20, 20, 20), new MeshBasicMaterial({ color: 0x1a1c2c, side: BackSide })));
  const panel = (w, h, x, y, z, v, c = 0xffffff) => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(v), side: DoubleSide, toneMapped: false })); m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m); };
  panel(8, 3, 0, 9, 2, 9); panel(3, 8, -9, 0, 2, 6, 0xfff1d6); panel(3, 8, 9, 1, -1, 5, 0xd6e8ff); panel(10, 2, 0, -9, 3, 2.5, 0xffe4f0); panel(6, 6, 0, 2, 9.5, 3);
  const pm = new PMREMGenerator(R); env = pm.fromScene(es, 0.03).texture; pm.dispose();
  return R;
}
function fit(w, h) { // 描く領域に合わせて、共有レンダラのバッファを広げる (縮めない)
  const r = renderer(); const d = DPR(); r.setPixelRatio(d);
  if (w > maxW || h > maxH) { maxW = Math.max(w, maxW); maxH = Math.max(h, maxH); r.setSize(maxW, maxH, false); }
  return r;
}
function draw(target, scene, camera) {
  const { w, h, ctx, cv } = target; const r = fit(w, h); const d = DPR();
  r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h); r.clear();
  r.render(scene, camera);
  ctx.clearRect(0, 0, cv.width, cv.height);
  const sy = r.domElement.height - h * d; // GL は左下が原点
  ctx.drawImage(r.domElement, 0, sy, w * d, h * d, 0, 0, cv.width, cv.height);
}

// ---------- 小道具 ----------
const spriteTex = (stops) => { // 丸いにじみの絵
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
};
let SOFT = null; const soft = () => SOFT || (SOFT = spriteTex([[0, 'rgba(255,255,255,1)'], [.35, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]));
const petalShape = () => { const s = new Shape(); s.moveTo(0, -.34); s.bezierCurveTo(.46, -.38, .42, .26, 0, .4); s.bezierCurveTo(-.42, .26, -.46, -.38, 0, -.34); return s; };
const bentPetal = () => { // 少し反らせた花びら
  const g = new ShapeGeometry(petalShape(), 8); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); const y = p.getY(i); p.setZ(i, x * x * 1.1 + y * y * .25); }
  g.computeVertexNormals(); return g;
};

// ---------- アイコンの輪 ----------
const RING_STYLE = {
  gold: { glow: '#ffcf4a' }, kofun: { glow: '#3fd98a' }, sakura: { glow: '#ff8fbf' }, ocean: { glow: '#38a8ff' },
  aurora: { glow: '#b48cff' }, flame: { glow: '#ff7a1a' }, neon: { glow: '#37e0ff' },
};
function buildRing(kind) {
  const scene = new Scene(); scene.environment = env;
  const cam = new PerspectiveCamera(20, 1, .1, 50); cam.position.z = 5.67;
  const grp = new Group(); scene.add(grp);
  scene.add(new AmbientLight(0xffffff, .35)); const key = new DirectionalLight(0xffffff, 2.2); key.position.set(2, 3, 4); scene.add(key);
  const RAD = .8; const TUBE = .1; const tor = (r = RAD, t = TUBE) => new TorusGeometry(r, t, 48, 160);
  const extra = { upd: [], kind };
  let ring;
  if (kind === 'gold') ring = new Mesh(tor(), new MeshStandardMaterial({ color: 0xffc83d, metalness: 1, roughness: .2, envMapIntensity: 1.5 }));
  else if (kind === 'kofun') {
    ring = new Mesh(tor(), new MeshPhysicalMaterial({ color: 0x1fb86a, metalness: .15, roughness: .12, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.3, transmission: 0, ior: 1.6 }));
    const inner = new Mesh(tor(RAD, .03), new MeshStandardMaterial({ color: 0xc9a25a, metalness: 1, roughness: .25, envMapIntensity: 1.4 })); inner.position.z = .0; grp.add(inner); // 青銅の細い筋
    inner.scale.set(1, 1, 1.0);
  } else if (kind === 'sakura') {
    ring = new Mesh(tor(), new MeshPhysicalMaterial({ color: 0xff8fbd, metalness: .25, roughness: .18, clearcoat: 1, envMapIntensity: 1.2 }));
    const pg = bentPetal(); const pm = new MeshStandardMaterial({ color: 0xffc2d6, side: DoubleSide, roughness: .55, emissive: 0x401022, envMapIntensity: .6 });
    const n = 7; const im = new InstancedMesh(pg, pm, n); const o = new Object3D(); const ph = Array.from({ length: n }, (_, i) => ({ a: (i / n) * TAU, r: RAD + rnd(.02, .16), z: rnd(-.12, .12), sp: rnd(.5, 1), tw: rnd(0, TAU), s: rnd(.13, .2) }));
    grp.add(im);
    extra.upd.push((t) => { ph.forEach((p, i) => { const a = p.a + t * p.sp * .7; o.position.set(Math.cos(a) * p.r, Math.sin(a) * p.r, p.z + Math.sin(t * 2 + p.tw) * .05); o.rotation.set(t * 1.6 + p.tw, t * 1.1, a + t); o.scale.setScalar(p.s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.instanceMatrix.needsUpdate = true; });
  } else if (kind === 'ocean') {
    ring = new Mesh(tor(), new MeshPhysicalMaterial({ color: 0x1b86f0, metalness: .1, roughness: .05, clearcoat: 1, transparent: true, opacity: .93, envMapIntensity: 1.6, iridescence: .6 }));
    const bg = new SphereGeometry(1, 20, 14); const bm = new MeshPhysicalMaterial({ color: 0xbfe9ff, roughness: 0, transparent: true, opacity: .35, envMapIntensity: 2 });
    const n = 6; const im = new InstancedMesh(bg, bm, n); const o = new Object3D(); grp.add(im);
    const ph = Array.from({ length: n }, () => ({ a: rnd(0, TAU), r: RAD + rnd(-.1, .22), s: rnd(.025, .06), sp: rnd(.4, .9), z: rnd(-.1, .1) }));
    extra.upd.push((t) => { ph.forEach((p, i) => { const a = p.a - t * p.sp; o.position.set(Math.cos(a) * p.r, Math.sin(a) * p.r, p.z + Math.sin(t * 3 + i) * .05); o.scale.setScalar(p.s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.instanceMatrix.needsUpdate = true; });
  } else if (kind === 'aurora') {
    const g = tor(); const col = new Float32Array(g.attributes.position.count * 3); const pos = g.attributes.position; const c = new Color();
    for (let i = 0; i < pos.count; i++) { const a = Math.atan2(pos.getY(i), pos.getX(i)); c.setHSL(((a / TAU) + 1) % 1, .85, .6); col.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    ring = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, metalness: .25, roughness: .3, envMapIntensity: .75 }));
    extra.upd.push((t) => { ring.rotation.z = t * .9; });
  } else if (kind === 'flame') {
    const g = tor(); const col = new Float32Array(g.attributes.position.count * 3); const pos = g.attributes.position; const c = new Color();
    for (let i = 0; i < pos.count; i++) { const a = Math.atan2(pos.getY(i), pos.getX(i)); c.setHSL(.02 + .09 * (.5 + .5 * Math.sin(a * 2)), 1, .5 + .1 * Math.sin(a * 3)); col.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    ring = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, metalness: .2, roughness: .35, emissive: 0xff5a00, emissiveIntensity: .9 }));
    // 炎の粒: 輪から立ちのぼる
    const N = 60; const geo = new BufferGeometry(); const P = new Float32Array(N * 3); const S = new Float32Array(N); const C = new Float32Array(N * 3);
    geo.setAttribute('position', new BufferAttribute(P, 3)); geo.setAttribute('size', new BufferAttribute(S, 1)); geo.setAttribute('color', new BufferAttribute(C, 3));
    const pts = new Points(geo, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, vertexColors: true, uniforms: { px: { value: 1 } },
      vertexShader: 'attribute float size; varying vec3 vC; uniform float px; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=size*px; gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=1.-smoothstep(0.,1.,d); a*=a; gl_FragColor=vec4(vC*a, a); }' }));
    pts.renderOrder = 5; grp.add(pts); extra.pts = pts;
    const st = Array.from({ length: N }, () => ({ life: rnd(0, 1), a: rnd(0, TAU), sp: rnd(.5, 1.1) }));
    extra.upd.push((t, dt) => {
      st.forEach((s, i) => {
        s.life += dt * s.sp; if (s.life > 1) { s.life = 0; s.a = rnd(0, TAU); s.sp = rnd(.5, 1.1); }
        const L = s.life; const r = RAD + (1 - L) * .02; const x = Math.cos(s.a) * r; const y = Math.sin(s.a) * r;
        P.set([x * (1 + L * .12) + Math.sin(t * 5 + i) * .03 * L, y * (1 + L * .12) + L * .2, .05], i * 3);
        S[i] = Math.sin(Math.min(1, L * 1.1) * Math.PI) * 22 * DPR() * (.5 + (i % 3) * .3);
        c.setHSL(.13 - L * .08, 1, .66 - L * .1); C.set([c.r, c.g, c.b], i * 3);
      });
      geo.attributes.position.needsUpdate = geo.attributes.size.needsUpdate = geo.attributes.color.needsUpdate = true;
    });
  } else if (kind === 'neon') {
    ring = new Mesh(tor(RAD, .045), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    const mk = (r, o) => { const m = new Mesh(tor(RAD, r), new MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: o, blending: AdditiveBlending, depthWrite: false })); grp.add(m); return m; };
    const g1 = mk(.085, .55); const g2 = mk(.14, .22);
    extra.upd.push((t) => { const col = new Color().setHSL((.5 + .25 * (.5 + .5 * Math.sin(t * .8))) % 1, 1, .6); g1.material.color.copy(col); g2.material.color.copy(col); });
  }
  if (ring) grp.add(ring); extra.ring = ring; extra.grp = grp;
  extra.tick = (t, dt) => {
    const wob = kind === 'neon' ? .25 : .5;
    grp.rotation.x = Math.sin(t * .9) * wob; grp.rotation.y = Math.cos(t * .7) * wob;
    extra.upd.forEach((f) => f(t, dt));
  };
  return { scene, cam, extra };
}

// ---------- プロフィールエフェクト ----------
function buildFx(kind, aspect) {
  const scene = new Scene(); scene.environment = env;
  const cam = new PerspectiveCamera(48, aspect, .1, 80); cam.position.set(0, 0, 8);
  const hh = Math.tan(MathUtils.degToRad(24)) * 8; const hw = hh * aspect; // z=0 面の半分の幅と高さ
  const tint = (a, b) => { // 背景のぼかしグラデーション (遠くの板)
    const c = document.createElement('canvas'); c.width = 4; c.height = 64; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; const m = new Mesh(new PlaneGeometry(hw * 2 * 10, hh * 2 * 10), new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); m.position.z = -30; scene.add(m);
  };
  const upd = [];
  const light = () => { scene.add(new HemisphereLight(0xffffff, 0x884455, .55)); const d = new DirectionalLight(0xffffff, 1.2); d.position.set(3, 5, 6); scene.add(d); };
  const pointsShader = (N, sizeScale, additive, extraFrag = '') => {
    const geo = new BufferGeometry(); const P = new Float32Array(N * 3); const S = new Float32Array(N); const PH = new Float32Array(N);
    geo.setAttribute('position', new BufferAttribute(P, 3)); geo.setAttribute('size', new BufferAttribute(S, 1)); geo.setAttribute('ph', new BufferAttribute(PH, 1));
    const mat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : 1,
      uniforms: { t: { value: 0 }, px: { value: DPR() }, col: { value: new Color(1, 1, 1) }, mode: { value: 0 }, scale: { value: sizeScale } },
      vertexShader: `attribute float size; attribute float ph; uniform float t; uniform float px; uniform float scale; uniform float mode; varying float vA; varying float vD;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); float tw = mode>.5 ? (.55+.45*sin(t*(1.+ph*2.)+ph*6.28)) : 1.; vA=tw; vD=clamp((-mv.z-2.)/20.,0.,1.);
        gl_PointSize = size*scale*px*tw*(8./-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 col; varying float vA; varying float vD; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p)*2.; float a=1.-smoothstep(0.,1.,d); a*=a; ${extraFrag} gl_FragColor=vec4(col*a*vA, a*vA*(1.-vD*.5)); }` });
    const pts = new Points(geo, mat); pts.frustumCulled = false; scene.add(pts); return { pts, P, S, PH, geo, mat };
  };
  if (kind === 'snow') {
    tint('rgba(30,60,110,0)', 'rgba(30,60,110,.55)');
    const N = 260; const o = pointsShader(N, 1, false, 'a=min(1.,a*1.6);'); o.mat.uniforms.col.value.set(1, 1, 1);
    const s = Array.from({ length: N }, () => ({ x: rnd(-hw * 1.4, hw * 1.4), y: rnd(-hh * 1.2, hh * 1.2), z: rnd(-14, 4.5), vy: rnd(.5, 1.2), ph: rnd(0, TAU), sz: rnd(.14, .42) }));
    
    upd.push((t, dt) => { s.forEach((p, i) => { p.y -= p.vy * dt * (1 + (p.z + 14) / 20); p.x += Math.sin(t * .8 + p.ph) * .35 * dt; if (p.y < -hh * 1.3) { p.y = hh * 1.3; p.x = rnd(-hw * 1.4, hw * 1.4); } o.P.set([p.x, p.y, p.z], i * 3); }); o.geo.attributes.position.needsUpdate = true; cam.position.x = Math.sin(t * .25) * .6; });
    o.S.forEach((_, i) => { o.S[i] = s[i].sz * 26; }); o.geo.attributes.size.needsUpdate = true;
  } else if (kind === 'stars') {
    tint('rgba(12,14,52,.7)', 'rgba(60,30,110,.55)');
    const N = 320; const o = pointsShader(N, 1, true, 'a+=(1.-smoothstep(0.,.1,abs(p.x)))*(1.-smoothstep(0.,.5,abs(p.y)))*.5+(1.-smoothstep(0.,.1,abs(p.y)))*(1.-smoothstep(0.,.5,abs(p.x)))*.5;'); o.mat.uniforms.mode.value = 1; o.mat.uniforms.col.value.set(1, .93, .75);
    const s = Array.from({ length: N }, () => ({ x: rnd(-hw * 1.8, hw * 1.8), y: rnd(-hh * 1.5, hh * 1.5), z: rnd(-26, 2) }));
    s.forEach((p, i) => { o.P.set([p.x, p.y, p.z], i * 3); o.S[i] = rnd(.6, 2.8) * 11; o.PH[i] = Math.random(); });
    o.geo.attributes.position.needsUpdate = o.geo.attributes.size.needsUpdate = o.geo.attributes.ph.needsUpdate = true;
    // 流れ星
    const st = new Mesh(new PlaneGeometry(3.2, .05), new MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 4; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 4); return new CanvasTexture(c); })(), transparent: true, blending: AdditiveBlending, depthWrite: false }));
    st.visible = false; scene.add(st); let next = rnd(1.5, 4); let life = -1;
    upd.push((t, dt) => {
      o.mat.uniforms.t.value = t; scene.rotation.y = Math.sin(t * .12) * .08; scene.rotation.x = Math.cos(t * .1) * .04;
      next -= dt; if (next <= 0 && life < 0) { life = 0; next = rnd(3, 7); st.position.set(rnd(0, hw), rnd(0, hh), 1); st.rotation.z = Math.PI + .45; }
      if (life >= 0) { life += dt; st.visible = true; st.position.x -= dt * 9; st.position.y -= dt * 4; st.material.opacity = Math.max(0, 1 - life / 1); if (life > 1) { life = -1; st.visible = false; } }
    });
  } else if (kind === 'fireflies') {
    tint('rgba(4,18,16,.75)', 'rgba(6,36,26,.7)');
    const N = 36; const o = pointsShader(N, 1, true, 'a=pow(a,1.4)+(1.-smoothstep(0.,.22,d))*.9;'); o.mat.uniforms.mode.value = 1; o.mat.uniforms.col.value.set(.85, 1, .35);
    const s = Array.from({ length: N }, () => ({ x: rnd(-hw, hw), y: rnd(-hh, hh), z: rnd(-10, 3), ax: rnd(.4, 1.4), ay: rnd(.3, .9), sp: rnd(.25, .8), ph: rnd(0, TAU) }));
    s.forEach((p, i) => { o.S[i] = rnd(1.6, 4.2) * 8; o.PH[i] = Math.random(); });
    o.geo.attributes.size.needsUpdate = o.geo.attributes.ph.needsUpdate = true;
    upd.push((t) => { o.mat.uniforms.t.value = t * 1.4; s.forEach((p, i) => { o.P.set([p.x + Math.sin(t * p.sp + p.ph) * p.ax, p.y + Math.cos(t * p.sp * 1.3 + p.ph) * p.ay, p.z + Math.sin(t * p.sp * .7 + p.ph) * .8], i * 3); }); o.geo.attributes.position.needsUpdate = true; cam.position.x = Math.sin(t * .2) * .5; });
  } else if (kind === 'petals') {
    tint('rgba(255,170,195,0)', 'rgba(255,170,195,.22)'); light();
    const N = 70; const geo = bentPetal(); const mat = new MeshStandardMaterial({ side: DoubleSide, roughness: .5, metalness: 0, emissive: 0x3a1018, envMapIntensity: .7 });
    const im = new InstancedMesh(geo, mat, N); scene.add(im); const o = new Object3D(); const c = new Color();
    const s = Array.from({ length: N }, (_, i) => { const p = { x: rnd(-hw * 1.4, hw * 1.4), y: rnd(-hh * 1.4, hh * 1.4), z: rnd(-10, 4), vy: rnd(.35, .9), vx: rnd(.1, .5), rx: rnd(0, TAU), ry: rnd(0, TAU), rz: rnd(0, TAU), wx: rnd(.6, 2), wy: rnd(.6, 2), wz: rnd(.4, 1.4), sc: rnd(.5, 1.1) }; c.setHSL(rnd(.94, 1), rnd(.7, .95), rnd(.6, .76)); im.setColorAt(i, c); return p; });
    upd.push((t, dt) => { s.forEach((p, i) => { p.y -= p.vy * dt; p.x += (p.vx + Math.sin(t * .9 + i) * .4) * dt; if (p.y < -hh * 1.5 || p.x > hw * 1.6) { p.y = hh * 1.5; p.x = rnd(-hw * 1.6, hw); } o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx + t * p.wx, p.ry + t * p.wy, p.rz + t * p.wz); o.scale.setScalar(p.sc); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.instanceMatrix.needsUpdate = true; });
  } else if (kind === 'bubbles') {
    tint('rgba(10,80,140,0)', 'rgba(10,100,160,.5)');
    scene.add(new AmbientLight(0xffffff, .4)); const d = new DirectionalLight(0xffffff, 2); d.position.set(-3, 5, 6); scene.add(d);
    const N = 26; const geo = new SphereGeometry(1, 32, 24);
    const mat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ mat4 m = modelViewMatrix * instanceMatrix; vec4 mv = m * vec4(position,1.); vN = normalize(mat3(m) * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float t; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.-abs(dot(normalize(vN), normalize(vV))), 2.4); vec3 irid = .5+.5*cos(6.2831*(f*1.3+vec3(0.,.33,.67)+t*.05)); vec3 L = normalize(vec3(-.4,.7,.6)); float sp = pow(max(dot(reflect(-L, normalize(vN)), normalize(vV)),0.), 60.); vec3 col = irid*f*.9 + vec3(sp*1.4) + vec3(.06,.12,.18)*(1.-f); gl_FragColor = vec4(col, f*.7+sp+.05); }' });
    const im = new InstancedMesh(geo, mat, N); scene.add(im); const o = new Object3D();
    const s = Array.from({ length: N }, () => ({ x: rnd(-hw, hw), y: rnd(-hh * 1.4, hh * 1.4), z: rnd(-8, 3), r: rnd(.16, .6), vy: rnd(.35, .9), ph: rnd(0, TAU) }));
    upd.push((t, dt) => { mat.uniforms.t.value = t; s.forEach((p, i) => { p.y += p.vy * dt; if (p.y > hh * 1.5) { p.y = -hh * 1.5; p.x = rnd(-hw, hw); } o.position.set(p.x + Math.sin(t * 1.1 + p.ph) * .25, p.y, p.z); o.scale.set(p.r * (1 + Math.sin(t * 3 + p.ph) * .04), p.r * (1 - Math.sin(t * 3 + p.ph) * .04), p.r); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.instanceMatrix.needsUpdate = true; });
  }
  return { scene, cam, tick: (t, dt) => upd.forEach((f) => f(t, dt)) };
}

// ---------- 対象の登録・ループ ----------
const targets = new Set(); let raf = 0; let last = 0;
function sizeOf(el, scale = 1) { const r = el.getBoundingClientRect(); return { w: Math.max(1, Math.round(r.width * scale)), h: Math.max(1, Math.round(r.height * scale)) }; }

function addRing(span) {
  if (span._r3) return;
  const kind = [...span.classList].map((c) => c.replace('deco-', '')).find((k) => RING_STYLE[k]); if (!kind) return;
  renderer();
  const cv = document.createElement('canvas'); cv.className = 'av3d'; cv.setAttribute('aria-hidden', 'true'); span.style.setProperty('--glow', RING_STYLE[kind].glow); span.appendChild(cv);
  const b = buildRing(kind); const T = { el: span, cv, ctx: cv.getContext('2d'), w: 0, h: 0, vis: true, t: rnd(0, 20), b, type: 'ring' };
  span._r3 = T;
  const resize = () => { const s = sizeOf(span, 1.44); if (!s.w) return; T.w = s.w; T.h = s.w; const d = DPR(); cv.width = Math.round(T.w * d); cv.height = Math.round(T.w * d); };
  resize(); new ResizeObserver(resize).observe(span);
  new IntersectionObserver((e) => { T.vis = e[0].isIntersecting; kick(); }).observe(span);
  targets.add(T); render(T, 0);
}
function addBanner(cv) {
  if (cv._f3 || !['snow', 'petals', 'stars', 'fireflies', 'bubbles'].includes(cv.dataset.fx)) return;
  renderer();
  const T = { el: cv, cv, ctx: cv.getContext('2d'), w: 0, h: 0, vis: true, t: rnd(0, 50), type: 'fx', kind: cv.dataset.fx, b: null };
  cv._f3 = T;
  const resize = () => { const s = sizeOf(cv); if (!s.w) return; const d = DPR(); T.w = s.w; T.h = s.h; cv.width = Math.round(s.w * d); cv.height = Math.round(s.h * d); T.b = buildFx(T.kind, s.w / s.h); };
  resize(); new ResizeObserver(() => { const s = sizeOf(cv); if (Math.abs(s.w - T.w) > 2 || Math.abs(s.h - T.h) > 2) resize(); }).observe(cv);
  new IntersectionObserver((e) => { T.vis = e[0].isIntersecting; kick(); }).observe(cv);
  targets.add(T); render(T, 0);
}
function render(T, dt) {
  if (!T.w || !T.b) return; T.t += dt;
  if (T.type === 'ring') { T.b.extra.tick(T.t, dt); draw(T, T.b.scene, T.b.cam); } else { T.b.tick(T.t, dt); draw(T, T.b.scene, T.b.cam); }
}
function loop(now) {
  raf = 0; const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; let n = 0;
  for (const T of targets) {
    if (!T.el.isConnected) { targets.delete(T); continue; }
    if (T.vis && n < 14) { render(T, dt); n++; }
  }
  if (n && !document.hidden && !reduce) raf = requestAnimationFrame(loop);
}
function kick() { if (!raf && !reduce && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } }

// 傾きと反射: プロフィールカードを指に合わせて傾ける
function tiltCard(card) {
  if (card._tilt) return; card._tilt = true;
  const glare = document.createElement('div'); glare.className = 'glare3d'; card.appendChild(glare);
  let busy = false;
  const move = (x, y) => { const r = card.getBoundingClientRect(); const px = Math.max(0, Math.min(1, (x - r.left) / r.width)); const py = Math.max(0, Math.min(1, (y - r.top) / r.height));
    card.style.setProperty('--ry', `${(px - .5) * 9}deg`); card.style.setProperty('--rx', `${(.5 - py) * 7}deg`); card.style.setProperty('--gx', `${px * 100}%`); card.style.setProperty('--gy', `${py * 100}%`); card.classList.add('tilting'); };
  card.addEventListener('pointermove', (e) => { if (!busy) { busy = true; requestAnimationFrame(() => { busy = false; }); move(e.clientX, e.clientY); } });
  const rest = () => { card.classList.remove('tilting'); card.style.removeProperty('--ry'); card.style.removeProperty('--rx'); };
  card.addEventListener('pointerleave', rest); card.addEventListener('pointerup', () => setTimeout(rest, 400)); card.addEventListener('pointercancel', rest);
}

function scan() {
  document.querySelectorAll('.av-deco').forEach(addRing);
  document.querySelectorAll('canvas.fx-canvas[data-fx]').forEach(addBanner);
  document.querySelectorAll('.profile[class*="frame-"]').forEach(tiltCard);
  kick();
}
export function start() { renderer(); scan(); let tm = 0; new MutationObserver(() => { clearTimeout(tm); tm = setTimeout(scan, 60); }).observe(document.documentElement, { childList: true, subtree: true }); document.addEventListener('visibilitychange', kick); }
export const handles = (cv) => ['snow', 'petals', 'stars', 'fireflies', 'bubbles'].includes(cv.dataset.fx);
