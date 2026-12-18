// 3D 版の飾り (Three.js)。ビルド: client/build.sh → public/fx3d.js
// WebGL は1つだけ作って使い回し、描いた絵を各要素の 2D canvas に写す (WebGL の同時個数の上限を避けるため)
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Group, Mesh, Points, BufferGeometry, BufferAttribute, InstancedMesh, Object3D, InstancedBufferAttribute,
  TorusGeometry, SphereGeometry, BoxGeometry, PlaneGeometry, ShapeGeometry, Shape, CanvasTexture, ShaderMaterial, MeshStandardMaterial, MeshPhysicalMaterial,
  MeshBasicMaterial, PointsMaterial, AdditiveBlending, BackSide, DoubleSide, AmbientLight, DirectionalLight, HemisphereLight, PMREMGenerator, Euler, Quaternion, Vector3,
  SRGBColorSpace, ACESFilmicToneMapping, MathUtils, Float32BufferAttribute, LatheGeometry, ExtrudeGeometry, CylinderGeometry, ConeGeometry, CircleGeometry, RingGeometry, Vector2, Raycaster, TubeGeometry, CatmullRomCurve3, Sprite, SpriteMaterial, FogExp2, Path, RepeatWrapping, PCFSoftShadowMap, IcosahedronGeometry, PointLight,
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
  R.setScissorTest(true); R.shadowMap.enabled = true; R.shadowMap.type = PCFSoftShadowMap;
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

// ---------- 古墳ワールド ----------
// ---- 質感: 土・草・石のざらざらした模様を絵で作る ----
function speckle(base, cols, n, rep, size = 256, len = 0) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; g.globalAlpha = rnd(.15, .5); const x = rnd(0, size); const y = rnd(0, size);
    if (len) { g.save(); g.translate(x, y); g.rotate(rnd(-.4, .4) - 1.57); g.fillRect(0, 0, rnd(.8, 1.6), rnd(len * .5, len)); g.restore(); } else { g.beginPath(); g.arc(x, y, rnd(.8, 3.2), 0, TAU); g.fill(); } }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(rep, rep); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}
const GRASS_TEX = speckle('#6cc06a', ['#4f9f4f', '#8bd884', '#5fb25e', '#a7e69c'], 2600, 5, 256, 9);
const GROUND_TEX = speckle('#5d9a48', ['#4a8a3c', '#74ad55', '#6aa24a', '#8a9a4a'], 3000, 14, 256, 8);
const CLAY_TEX = speckle('#c4693d', ['#a8532b', '#d98a58', '#b05f35', '#8a4524'], 900, 1, 128);
const TERRA = new MeshStandardMaterial({ color: 0xffffff, map: CLAY_TEX, roughness: .9 }); const TERRA_D = new MeshStandardMaterial({ color: 0x8a4524, roughness: .92 });
const GRASS = new MeshStandardMaterial({ color: 0x8dbb7c, map: GRASS_TEX, roughness: .95 }); const GRASS_L = new MeshStandardMaterial({ color: 0xa3d092, map: GRASS_TEX, roughness: .95 });
const LEAF_TEX = speckle('#ffffff', ['#dfe9d0', '#c8d8b8', '#f2f7e8', '#b9cba6'], 1200, 2, 128);
const ROCK = new MeshStandardMaterial({ color: 0xffffff, roughness: .95, map: speckle('#b4afa2', ['#8f8a7e', '#cfcabb', '#a29d90'], 700, 1, 128) });
const eyes = (g, y, z, r = .045, sx = .11) => { const m = new MeshStandardMaterial({ color: 0x2b1608, roughness: .5 }); [-1, 1].forEach((k) => { const e = new Mesh(new SphereGeometry(r, 8, 6), m); e.position.set(k * sx, y, z); g.add(e); }); };
function haniwa(key) { // はにわの立体 (丸や筒を組み合わせた、素朴な形)
  const g = new Group(); const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
  const cyl = (rt, rb, h, seg = 36) => new CylinderGeometry(rt, rb, h, seg); const sph = (r) => new SphereGeometry(r, 40, 28); const box = (w, h, d) => new BoxGeometry(w, h, d);
  const person = (body, headMat = body) => { add(cyl(.2, .26, .52), body, 0, .26, 0); add(sph(.17), headMat, 0, .68, 0); eyes(g, .7, .15); add(cyl(.2, .2, .05), TERRA_D, 0, .3, 0); };
  if (key === 'entou') { add(cyl(.2, .22, .7), TERRA, 0, .35, 0); [.2, .42].forEach((y) => add(new TorusGeometry(.215, .03, 8, 24), TERRA_D, 0, y, 0, Math.PI / 2)); add(cyl(.3, .3, .1), TERRA_D, 0, .05, 0); }
  else if (key === 'ie') { add(box(.55, .35, .45), TERRA, 0, .18, 0); const r = add(new CylinderGeometry(0, .46, .34, 4), TERRA_D, 0, .52, 0, 0, Math.PI / 4); r.scale.set(1.1, 1, .9); add(box(.12, .2, .02), TERRA_D, 0, .12, .23); }
  else if (key === 'tate') { const s = new Shape(); s.moveTo(0, 0); s.lineTo(.3, .08); s.lineTo(.3, .6); s.lineTo(0, .8); s.lineTo(-.3, .6); s.lineTo(-.3, .08); s.closePath(); const m = new Mesh(new ExtrudeGeometry(s, { depth: .1, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 }), TERRA); m.position.z = -.05; g.add(m); add(box(.04, .6, .13), TERRA_D, 0, .4, 0); add(box(.5, .04, .13), TERRA_D, 0, .4, 0); }
  else if (key === 'tori') { add(sph(.26), TERRA, 0, .35, 0).scale.set(1, .8, 1.35); add(sph(.13), TERRA, 0, .62, .22); add(new ConeGeometry(.05, .16, 8), TERRA_D, 0, .6, .38, Math.PI / 2); add(box(.04, .22, .04), TERRA_D, -.07, .12, 0); add(box(.04, .22, .04), TERRA_D, .07, .12, 0); [-1, 1].forEach((k) => add(box(.04, .2, .34), TERRA_D, k * .27, .38, -.02, 0, 0, k * .4)); eyes(g, .66, .31, .025, .06); }
  else if (key === 'inu') { add(sph(.22), TERRA, 0, .32, 0).scale.set(.9, .8, 1.5); add(sph(.14), TERRA, 0, .5, .3); add(new ConeGeometry(.05, .14, 6), TERRA_D, -.07, .66, .28); add(new ConeGeometry(.05, .14, 6), TERRA_D, .07, .66, .28); [-1, 1].forEach((k) => [-.15, .17].forEach((z) => add(box(.07, .24, .07), TERRA_D, k * .1, .12, z))); add(new CylinderGeometry(.03, .03, .22, 6), TERRA_D, 0, .42, -.36, -.8); eyes(g, .54, .41, .025, .06); }
  else if (key === 'heishi') { person(TERRA); add(new ConeGeometry(.19, .16, 14), TERRA_D, 0, .84, 0); add(cyl(.025, .025, .9), TERRA_D, .3, .45, 0); add(new ConeGeometry(.05, .14, 6), TERRA_D, .3, .95, 0); add(box(.4, .07, .3), TERRA_D, 0, .42, 0).scale.set(1, 1, .75); }
  else if (key === 'uma') { add(sph(.26), TERRA, 0, .45, 0).scale.set(1, .75, 1.7); add(cyl(.09, .13, .42), TERRA, 0, .68, .34, .5); add(box(.14, .15, .3), TERRA, 0, .86, .5); [-1, 1].forEach((k) => [-.3, .3].forEach((z) => add(cyl(.045, .05, .35), TERRA_D, k * .13, .17, z))); add(box(.3, .05, .22), TERRA_D, 0, .62, 0); add(new CylinderGeometry(.03, .02, .3, 6), TERRA_D, 0, .55, -.5, -.9); eyes(g, .9, .55, .02, .08); }
  else if (key === 'miko') { add(new ConeGeometry(.3, .62, 20), TERRA, 0, .31, 0); add(sph(.15), TERRA, 0, .72, 0); add(box(.34, .09, .2), TERRA_D, 0, .83, 0); eyes(g, .74, .13, .035, .07); [-1, 1].forEach((k) => add(cyl(.045, .045, .36), TERRA, k * .22, .42, .1, .6, 0, k * .35)); add(new TorusGeometry(.05, .015, 6, 12), TERRA_D, 0, .52, .27); }
  else if (key === 'odori') { person(TERRA); [-1, 1].forEach((k) => add(cyl(.05, .05, .42), TERRA, k * .28, .78, 0, 0, 0, -k * .55)); }
  else if (key === 'rikishi') { add(sph(.34), TERRA, 0, .3, 0).scale.set(1.1, .9, 1); add(sph(.17), TERRA, 0, .68, 0); add(new ConeGeometry(.12, .12, 10), TERRA_D, 0, .88, 0); eyes(g, .7, .15, .035, .07); [-1, 1].forEach((k) => add(sph(.1), TERRA, k * .4, .38, .05)); add(new TorusGeometry(.33, .04, 8, 24), TERRA_D, 0, .22, 0, Math.PI / 2); }
  else if (key === 'kin') { const gold = new MeshStandardMaterial({ color: 0xffc83d, metalness: 1, roughness: .22, envMapIntensity: 1.5 }); person(gold); add(new ConeGeometry(.19, .16, 14), gold, 0, .84, 0); g.userData.glow = 0xffd75a; }
  else if (key === 'magatama') { const jade = new MeshPhysicalMaterial({ color: 0x1fb86a, roughness: .1, clearcoat: 1, metalness: .1, envMapIntensity: 1.5 }); const c = new CatmullRomCurve3([new Vector3(.18, .62, 0), new Vector3(0, .78, 0), new Vector3(-.2, .55, 0), new Vector3(-.05, .3, 0), new Vector3(.16, .38, 0)]); add(new TubeGeometry(c, 40, .1, 12), jade, 0, 0, 0); add(sph(.12), jade, .18, .64, 0); g.userData.glow = 0x5ff0a0; g.userData.float = true; }
  else add(cyl(.2, .22, .6), TERRA, 0, .3, 0);
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}
function moundGroup(level, { mini = false } = {}) {
  const g = new Group(); const R = 1.7 + level * .13; const H = .85 + level * .09;
  const tiers = level >= 6 ? 3 : level >= 3 ? 2 : 1;
  const radii = [[R], [R, R * .62], [R, R * .74, R * .48]][tiers - 1]; const hs = [[H], [H * .5, H], [H * .4, H * .72, H]][tiers - 1];
  const keyhole = level >= 5; let Lf = 0; let w0 = 0; let w1 = 0; let x0 = 0;
  if (keyhole) { Lf = R * 1.61; w0 = R * .65; w1 = R * 1.05; x0 = R * .55; }
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const heightFn = (x, z) => {
    const r = Math.hypot(x, z); let h = 0;
    for (let k = 0; k < tiers; k++) { const dome = 1 - .05 * Math.pow(Math.min(1, r / radii[k]), 2); h = Math.max(h, hs[k] * dome * (1 - ss(radii[k] - .45, radii[k] + .3, r))); }
    if (keyhole && x > x0 - .6) {
      const t = Math.min(1, Math.max(0, (x - x0) / Lf)); const w = w0 + (w1 - w0) * t; const e = ss(-.15, .55, w - Math.abs(z)) * ss(-.15, .55, x0 + Lf - x);
      h = Math.max(h, H * .6 * e * (1 - .04 * t));
      if (level >= 8) { const a = x0 + Lf * .25; const w2 = (w0 + (w1 - w0) * Math.min(1, Math.max(0, (x - a) / (Lf * .6)))) * .7; h = Math.max(h, H * .88 * ss(-.1, .45, w2 - Math.abs(z)) * ss(-.1, .45, x - a) * ss(-.1, .45, a + Lf * .6 - x)); }
    }
    return h > .004 ? h + (fbm(x * 3.1, z * 3.1) - .5) * .05 * Math.min(1, h * 3) : 0;
  };
  { const step = mini ? .13 : .055; const xa = -R - 1; const xb = (keyhole ? x0 + Lf : R) + 1; const za = -(keyhole ? w1 : R) - 1; const zb = (keyhole ? w1 : R) + 1;
    const nx = Math.ceil((xb - xa) / step); const nz = Math.ceil((zb - za) / step); const pos = new Float32Array((nx + 1) * (nz + 1) * 3); const uv = new Float32Array((nx + 1) * (nz + 1) * 2); const col = new Float32Array((nx + 1) * (nz + 1) * 3); const idx = [];
    const ca = new Color(0x5f9a4f); const cb = new Color(0x93c06a); const cc = new Color(0x8a7a52); const cl = new Color();
    for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) { const x = xa + ix * step; const z = za + iz * step; const h = heightFn(x, z); const k = iz * (nx + 1) + ix;
      pos.set([x, h > 0 ? h : -.04, z], k * 3); uv.set([x * .22, z * .22], k * 2);
      const n = fbm(x * 2.3, z * 2.3); cl.copy(ca).lerp(cb, n * 1.2 - .1); const slope = h > 0 ? Math.min(1, Math.abs(heightFn(x + .06, z) - h) / .06 * .9) : 0; cl.lerp(cc, slope * .35); col.set([cl.r, cl.g, cl.b], k * 3); }
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) { const a = iz * (nx + 1) + ix; const b = a + 1; const c = a + nx + 1; const d2 = c + 1; idx.push(a, c, b, b, c, d2); }
    const geo = new BufferGeometry(); geo.setAttribute('position', new BufferAttribute(pos, 3)); geo.setAttribute('uv', new BufferAttribute(uv, 2)); geo.setAttribute('color', new BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    g.add(new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, map: GRASS_TEX, roughness: .96 }))); }
  const cxo = keyhole ? -(Lf + R * .55 - R) / 2 : 0; // 全体の中心を原点へ
  g.children.forEach((c) => { c.position.x += cxo; });
  if (level >= 7 && !mini) { // 堀
    // 後円部を半円で囲み、前方部の両脇は直線、正面は平らにする。
    const shore = (path, gap) => {
      const end = cxo + x0 + Lf + gap;
      path.absarc(cxo, 0, R + gap, Math.PI / 2, 3 * Math.PI / 2);
      path.lineTo(end, -w1 - gap);
      path.lineTo(end, w1 + gap);
      path.closePath();
    };
    const out = new Shape(); const hole = new Path();
    shore(out, 1.1); shore(hole, .38); out.holes.push(hole);
    const water = new Mesh(new ShapeGeometry(out, 64), new MeshStandardMaterial({ color: 0x28675f, roughness: .08, metalness: .25, envMapIntensity: 1.6, transparent: true, opacity: .92 })); water.rotation.x = -Math.PI / 2; water.position.y = .025; g.add(water);
  }
  const trees = mini ? Math.min(4, Math.max(0, level - 4)) : level >= 6 ? 4 + (level - 5) * 2 : 0;
  const rrx = R + (keyhole ? (Lf + R * .55 - R) / 2 : 0) + 2.1; const rry = R + 2.0;
  for (let i = 0; i < trees; i++) {
    const a = (i / trees) * TAU + .4; const sc = .8 + ((i * 37) % 7) / 10; const t = tree(i % 5 === 2 ? 'sakura' : 'pine', sc * .9);
    t.position.set(Math.cos(a) * rrx, 0, Math.sin(a) * rry); g.add(t);
  }
  if (level >= 10 && !mini) { // 最大レベル: 金の旗
    const pole = new Mesh(new CylinderGeometry(.03, .03, 1.6, 8), TERRA_D); pole.position.set(cxo, H + .8, 0); g.add(pole);
    const flag = new Mesh(new PlaneGeometry(.8, .5), new MeshStandardMaterial({ color: 0xffc83d, metalness: .9, roughness: .3, side: DoubleSide, emissive: 0x553300, envMapIntensity: 1.3 })); flag.position.set(cxo + .42, H + 1.35, 0); g.add(flag); g.userData.flag = flag;
  }
  g.userData.dims = { R, H, cxo, keyhole, Lf, radii, hs, rrx, rry };
  return g;
}
const slotsAt = (d) => { // はにわを置く場所 (中心の座標, 高さ)
  const { R, H, cxo, keyhole, Lf, radii, hs } = d; const out = [];
  const top = radii[radii.length - 1]; const topH = hs[hs.length - 1];
  out.push([cxo, topH, 0]);
  for (let i = 0; i < 3; i++) out.push([cxo + Math.cos(i * TAU / 3 + .5) * top * .6, topH, Math.sin(i * TAU / 3 + .5) * top * .6]);
  const midR = radii.length > 1 ? (radii[1] + (radii[2] || radii[1] * .6)) / 2 : R * .6; const midH = radii.length > 1 ? hs[hs.length - 2] : H * .85;
  for (let i = 0; i < 4; i++) out.push([cxo + Math.cos(i * TAU / 4 + 1) * midR, midH, Math.sin(i * TAU / 4 + 1) * midR]);
  for (let i = 0; i < 6; i++) out.push([cxo + Math.cos(i * TAU / 6 + .2) * (R + .5), 0, Math.sin(i * TAU / 6 + .2) * (R + .5) * .95]);
  if (keyhole) for (let i = 0; i < 3; i++) out.push([cxo + R * .55 + Lf * (.3 + i * .25), H * .62, (i - 1) * R * .35]);
  return out;
};

// ---- 空・時間帯・地形・木・雲 ----
const hash2 = (x, z) => { const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return n - Math.floor(n); };
const vnoise = (x, z) => { const xi = Math.floor(x); const zi = Math.floor(z); const xf = x - xi; const zf = z - zi; const u = xf * xf * (3 - 2 * xf); const v = zf * zf * (3 - 2 * zf);
  return MathUtils.lerp(MathUtils.lerp(hash2(xi, zi), hash2(xi + 1, zi), u), MathUtils.lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v); };
const fbm = (x, z) => vnoise(x, z) * .6 + vnoise(x * 2.1, z * 2.1) * .28 + vnoise(x * 4.3, z * 4.3) * .12;
const heightAt = (x, z, flatR) => { const d = Math.hypot(x, z); const k = MathUtils.smoothstep(d, flatR, flatR + 7); return (fbm(x * .16 + 7, z * .16 + 3) - .45) * 2.4 * k; };
function todPalette() {
  const q = new URLSearchParams(location.search).get('tod'); const h = q === 'night' ? 22 : q === 'dusk' ? 17.5 : q === 'dawn' ? 5.8 : q === 'day' ? 12 : new Date().getHours() + new Date().getMinutes() / 60;
  const P = {
    day: { top: '#4f9ee6', bot: '#e3f2f2', fog: 0xcfe6ea, sun: 0xfff1d0, si: 3.1, sp: [5, 8, 4], hemi: [0xdff1ff, 0x6a8a55, .55], env: 1, night: false },
    dusk: { top: '#35407f', bot: '#ffb27a', fog: 0xf0b58d, sun: 0xff9a55, si: 2.4, sp: [8, 2.6, 2], hemi: [0xffd9c0, 0x5a5a6a, .5], env: .7, night: false },
    dawn: { top: '#6a7fc4', bot: '#ffd2b4', fog: 0xf0cdbb, sun: 0xffc08a, si: 2.3, sp: [-8, 2.4, 3], hemi: [0xffe3d2, 0x66707a, .5], env: .75, night: false },
    night: { top: '#050918', bot: '#27386b', fog: 0x1b2850, sun: 0x9db8ff, si: 1.2, sp: [-4, 7, 3], hemi: [0x5b6db0, 0x1c2a3a, .35], env: .22, night: true },
  };
  return h >= 7 && h < 16.5 ? P.day : h >= 16.5 && h < 19 ? P.dusk : h >= 19 || h < 5 ? P.night : P.dawn;
}
function atmosphere(scene, sun, hemi, { shadowR = 0, fogK = .012 } = {}) {
  const P = todPalette(); const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, P.top); gr.addColorStop(.62, P.bot); gr.addColorStop(1, P.bot); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const sky = new CanvasTexture(c); sky.colorSpace = SRGBColorSpace; scene.background = sky; scene.fog = new FogExp2(P.fog, fogK); scene.environmentIntensity = P.env;
  sun.color.setHex(P.sun); sun.intensity = P.si; sun.position.set(...P.sp); hemi.color.setHex(P.hemi[0]); hemi.groundColor.setHex(P.hemi[1]); hemi.intensity = P.hemi[2];
  if (shadowR) { sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -shadowR; sc.right = shadowR; sc.top = shadowR; sc.bottom = -shadowR; sc.near = 1; sc.far = 60; sun.shadow.bias = -.0005; sun.shadow.normalBias = .03; sun.shadow.radius = 3; }
  const dir = sun.position.clone().normalize().multiplyScalar(70);
  const disc = new Sprite(new SpriteMaterial({ map: soft(), color: P.night ? 0xdfe8ff : P.sun, transparent: true, opacity: P.night ? .9 : .8, blending: AdditiveBlending, depthWrite: false, fog: false })); disc.scale.set(P.night ? 11 : 22, P.night ? 11 : 22, 1); disc.position.copy(dir); scene.add(disc);
  if (P.night) { // 星
    const N = 500; const pos = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const a = rnd(0, TAU); const e = rnd(.12, 1.35); const r = 75; pos.set([Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r], i * 3); }
    const geo = new BufferGeometry(); geo.setAttribute('position', new BufferAttribute(pos, 3)); scene.add(new Points(geo, new PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .9 })));
  }
  const clouds = []; const cm = new SpriteMaterial({ map: soft(), color: P.night ? 0x4a5a88 : P.fog === 0xcfe6ea ? 0xffffff : 0xffd9c0, transparent: true, opacity: P.night ? .35 : .85, depthWrite: false, fog: false });
  for (let i = 0; i < 9; i++) { const sp = new Sprite(cm); const a = rnd(0, TAU); const r = rnd(32, 55); sp.scale.set(rnd(14, 26), rnd(5, 9), 1); sp.position.set(Math.cos(a) * r, rnd(13, 22), Math.sin(a) * r); scene.add(sp); clouds.push(sp); }
  // 遠くの山
  { const geo = new CylinderGeometry(54, 54, 1, 180, 10, true); const p = geo.attributes.position; const col = new Float32Array(p.count * 3); const lo = new Color(P.night ? 0x0f1a30 : 0x4d7a56); const hi = new Color(P.night ? 0x18284a : 0x8fb0a0); const cc = new Color();
    for (let i = 0; i < p.count; i++) { const x = p.getX(i); const z = p.getZ(i); const a = Math.atan2(z, x); const y01 = p.getY(i) + .5; const ridge = (vnoise(a * 4 + 3, 1.3) * .65 + vnoise(a * 11, 5.1) * .35) * 13 + 2; p.setY(i, -1 + y01 * ridge); p.setX(i, x * (1 + (1 - y01) * .12)); p.setZ(i, z * (1 + (1 - y01) * .12)); cc.copy(lo).lerp(hi, Math.pow(y01, 1.4)); col.set([cc.r, cc.g, cc.b], i * 3); }
    geo.setAttribute('color', new BufferAttribute(col, 3)); geo.computeVertexNormals(); scene.add(new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide, fog: true }))); }
  return { P, clouds, tick: (dt) => clouds.forEach((cl) => { cl.position.x += dt * .5; if (cl.position.x > 60) cl.position.x = -60; }) };
}
function terrain(radius, flatR) {
  const geo = new PlaneGeometry(radius * 2, radius * 2, 110, 110); geo.rotateX(-Math.PI / 2); const pos = geo.attributes.position; const col = new Float32Array(pos.count * 3); const c = new Color(); const A = new Color(0x4f8f3e); const B = new Color(0x7db34f); const Cc = new Color(0x9aa24f);
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); const z = pos.getZ(i); pos.setY(i, heightAt(x, z, flatR)); const n = fbm(x * .35, z * .35); c.copy(A).lerp(B, n); if (n > .62) c.lerp(Cc, (n - .62) * 2); col.set([c.r, c.g, c.b], i * 3); }
  geo.setAttribute('color', new BufferAttribute(col, 3)); geo.computeVertexNormals();
  const m = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, map: GROUND_TEX, roughness: 1 })); m.receiveShadow = true; return m;
}
function tree(kind, s) {
  const t = new Group(); const bark = new MeshStandardMaterial({ color: 0x5a3f26, roughness: 1, map: CLAY_TEX });
  const trunk = new Mesh(new CylinderGeometry(.05, .12, kind === 'sakura' ? .8 : .55, 12, 3), bark); trunk.position.y = kind === 'sakura' ? .4 : .27; trunk.castShadow = true; t.add(trunk);
  const leaf = (c) => new MeshStandardMaterial({ color: c, roughness: .85, map: LEAF_TEX });
  const blob = (r, x, y, z, c) => { const gm = new IcosahedronGeometry(r, 3); const p = gm.attributes.position; for (let i = 0; i < p.count; i++) { const v = new Vector3(p.getX(i), p.getY(i), p.getZ(i)); const n = 1 + (vnoise(v.x * 6 + x * 3, v.y * 6 + y * 3 + v.z * 5) - .5) * .35; v.multiplyScalar(n); p.setXYZ(i, v.x, v.y, v.z); } gm.computeVertexNormals();
    const m = new Mesh(gm, leaf(c)); m.position.set(x, y, z); m.scale.y = .85; m.castShadow = true; t.add(m); };
  if (kind === 'sakura') { const C = [0xffb7c9, 0xffa3ba, 0xffcfdc, 0xf9b0c4]; [[0, 1.15, 0, .5], [.34, 1.0, .12, .36], [-.32, 1.05, -.1, .38], [.05, 1.5, .05, .36], [-.1, 1.0, .34, .32], [.12, 1.05, -.34, .33], [.3, 1.35, -.2, .26]].forEach(([x, y, z, r], i) => blob(r, x, y, z, C[i % 4])); }
  else { const C = [0x2d6b3a, 0x377a43, 0x285f33]; [[.0, .75, .0, .4], [0, 1.1, 0, .33], [0, 1.4, 0, .25], [.3, .7, .1, .22], [-.28, .72, -.1, .24], [.08, .72, -.3, .22], [-.1, .72, .3, .21]].forEach(([x, y, z, r], i) => blob(r, x, y, z, C[i % 3])); }
  t.userData.sway = rnd(0, TAU); t.scale.setScalar(s); return t;
}
function scatterWorld(scene, radius, flatR, { trees = 14, tufts = 500, shadows = true } = {}) {
  const treeList = [];
  for (let i = 0; i < trees; i++) { const a = (i / trees) * TAU + rnd(-.3, .3); const r = rnd(flatR + 2.5, radius * .8); const x = Math.cos(a) * r; const z = Math.sin(a) * r; const tr = tree(i % 5 === 0 ? 'sakura' : 'pine', rnd(1.1, 1.8)); tr.position.set(x, heightAt(x, z, flatR), z); scene.add(tr); treeList.push(tr); }
  const bg = new PlaneGeometry(.07, .4, 1, 4); bg.translate(0, .2, 0); { const p = bg.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, y * y * .5); p.setX(i, p.getX(i) * (1 - y * 1.8)); } bg.computeVertexNormals(); }
  const tf = new InstancedMesh(bg, new MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: DoubleSide }), tufts * 3); const o = new Object3D(); const c = new Color();
  for (let i = 0; i < tufts; i++) { const a = rnd(0, TAU); const r = flatR * .6 + Math.sqrt(Math.random()) * (radius * .85 - flatR * .6); const x0 = Math.cos(a) * r; const z0 = Math.sin(a) * r; c.setHSL(rnd(.2, .3), rnd(.45, .65), rnd(.3, .45));
    for (let k = 0; k < 3; k++) { const x = x0 + rnd(-.12, .12); const z = z0 + rnd(-.12, .12); o.position.set(x, heightAt(x, z, flatR), z); o.rotation.set(rnd(-.2, .2), rnd(0, TAU), rnd(-.2, .2)); o.scale.setScalar(rnd(.7, 1.7)); o.updateMatrix(); tf.setMatrixAt(i * 3 + k, o.matrix); tf.setColorAt(i * 3 + k, c); } }
  scene.add(tf); return { treeList };
}
function stones(g, d) { // 葺石 (古墳の斜面をおおう石)
  const N = 70; const im = new InstancedMesh(new IcosahedronGeometry(.11, 2), ROCK, N); const o = new Object3D();
  for (let i = 0; i < N; i++) { const a = (i / N) * TAU + rnd(-.04, .04); const k = Math.floor(rnd(0, d.radii.length)); const r = d.radii[k] + rnd(-.02, .12); const y = k ? d.hs[k - 1] * rnd(.2, .9) : d.hs[0] * rnd(.0, .5);
    o.position.set(d.cxo + Math.cos(a) * r, y + .03, Math.sin(a) * r); o.rotation.set(rnd(0, 3), rnd(0, 3), rnd(0, 3)); o.scale.set(rnd(.8, 1.7), rnd(.5, .9), rnd(.8, 1.4)); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
  im.castShadow = true; g.add(im);
}
function buildKofun(data) {
  const scene = new Scene(); scene.environment = env;
  const hemi = new HemisphereLight(0xffffff, 0x666666, .5); scene.add(hemi); const sun = new DirectionalLight(0xffffff, 3); scene.add(sun);
  const g = moundGroup(data.level); scene.add(g); const d = g.userData.dims;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  if (data.level >= 3) stones(g, d);
  const FLAT = d.R + (d.keyhole ? d.Lf * .6 : 0) + 3; const RAD = 32;
  const sky = atmosphere(scene, sun, hemi, { shadowR: FLAT + 5, fogK: .011 });
  const ground = terrain(RAD, FLAT); scene.add(ground);
  const world = scatterWorld(scene, RAD, FLAT, { trees: 16 + data.level, tufts: 650 });
  const slots = slotsAt(d); const items = [];
  const lamps = []; // 夜は、金のはにわと勾玉が光る
  data.placed.slice(0, slots.length).forEach((key, i) => { const h = haniwa(key); const [x, y, z] = slots[i]; h.position.set(x, y, z); const a = Math.atan2(z, x - d.cxo); h.rotation.y = -a + Math.PI / 2; h.scale.setScalar(1.5); h.traverse((o) => { if (o.isMesh) { o.castShadow = true; } }); scene.add(h); items.push(h);
    if (h.userData.glow) { const l = new Sprite(new SpriteMaterial({ map: soft(), color: h.userData.glow, transparent: true, opacity: sky.P.night ? 1 : .6, blending: AdditiveBlending, depthWrite: false })); l.scale.set(1.5, 1.5, 1); l.position.set(0, .5, 0); h.add(l);
      if (sky.P.night) { const pl = new PointLight(h.userData.glow, 2.2, 6, 1.6); pl.position.set(0, .6, 0); h.add(pl); } } });
  // 夜の蛍 / 昼のちょうちょ風の光の粒
  const FN = sky.P.night ? 40 : 14; const fg = new BufferGeometry(); const fp = new Float32Array(FN * 3); fg.setAttribute('position', new BufferAttribute(fp, 3));
  const fm = new PointsMaterial({ map: soft(), color: sky.P.night ? 0xe8ff7a : 0xfff3b0, size: sky.P.night ? .35 : .22, transparent: true, opacity: .95, blending: AdditiveBlending, depthWrite: false }); const fly = new Points(fg, fm); fly.frustumCulled = false; scene.add(fly);
  const fs = Array.from({ length: FN }, () => ({ a: rnd(0, TAU), r: rnd(3, FLAT + 6), y: rnd(.6, 3), sp: rnd(.2, .6), ph: rnd(0, TAU) }));
  const cam = new PerspectiveCamera(34, 1.6, .1, 160); const span = d.R + (d.keyhole ? d.Lf * .6 : 0) + 3.2;
  const st = { yaw: d.keyhole ? 1.47 : .6, pitch: d.keyhole ? 1.05 : .46, dist: span * (d.keyhole ? 2.45 : 1.8), auto: true, drag: 0 };
  const tick = (t, dt) => {
    if (st.auto) st.yaw += dt * .1;
    const bob = Math.sin(t * .5) * .15;
    cam.position.set(Math.sin(st.yaw) * Math.cos(st.pitch) * st.dist, Math.sin(st.pitch) * st.dist + 1 + bob, Math.cos(st.yaw) * Math.cos(st.pitch) * st.dist); cam.lookAt(0, d.H * .45, 0);
    items.forEach((h, i) => { if (h.userData.float) { h.position.y = slots[i][1] + .12 + Math.sin(t * 2 + i) * .06; h.rotation.y += dt * .8; } });
    if (g.userData.flag) g.userData.flag.rotation.y = Math.sin(t * 2.4) * .25;
    world.treeList.forEach((tr) => { tr.rotation.z = Math.sin(t * .9 + tr.userData.sway) * .02; tr.rotation.x = Math.cos(t * .7 + tr.userData.sway) * .015; });
    fs.forEach((f, i) => { fp.set([Math.cos(f.a + t * f.sp) * f.r, f.y + Math.sin(t * 1.3 + f.ph) * .3, Math.sin(f.a + t * f.sp) * f.r], i * 3); }); fg.attributes.position.needsUpdate = true;
    sky.tick(dt);
  };
  return { scene, cam, tick, st };
}
function buildVillage(rows) {
  const scene = new Scene(); scene.environment = env;
  const hemi = new HemisphereLight(0xffffff, 0x666666, .5); scene.add(hemi); const sun = new DirectionalLight(0xffffff, 3); scene.add(sun);
  const n = rows.length; const gap = 7.2; const R = Math.sqrt(n) * gap * .62 + 9;
  const sky = atmosphere(scene, sun, hemi, { fogK: .006 });
  const ground = terrain(R + 30, R * .9); scene.add(ground); scatterWorld(scene, R + 30, R * .9 + 2, { trees: 24 + n, tufts: 900 });
  const hits = []; const labels = []; const golden = Math.PI * (3 - Math.sqrt(5));
  rows.forEach((r, i) => {
    const m = moundGroup(r.level, { mini: true }); const rad = gap * Math.sqrt(i + .6) * .78; const a = i * golden;
    const s = .5 + r.level * .045; m.scale.setScalar(s); m.position.set(Math.cos(a) * rad, 0, Math.sin(a) * rad); m.rotation.y = rnd(0, TAU); scene.add(m);
    const hit = new Mesh(new CylinderGeometry(m.userData.dims.R * s * 1.4, m.userData.dims.R * s * 1.4, 3, 12), new MeshBasicMaterial({ visible: false })); hit.position.copy(m.position); hit.position.y = 1.5; hit.userData.row = r; scene.add(hit); hits.push(hit);
    labels.push({ r, pos: new Vector3(m.position.x, m.userData.dims.H * s + .9, m.position.z) });
    r.placed.slice(0, 1).forEach((k) => { const h = haniwa(k); h.scale.setScalar(.6 * s * 1.3); h.position.set(m.position.x, m.userData.dims.H * s, m.position.z); scene.add(h); });
  });
  const cam = new PerspectiveCamera(38, 1, .5, 300);
  const st = { yaw: .5, pitch: .75, dist: Math.max(24, R * 1.7), auto: true, minD: 8, maxD: R * 3.2 };
  const tick = (t, dt) => { if (st.auto) st.yaw += dt * .05; cam.position.set(Math.sin(st.yaw) * Math.cos(st.pitch) * st.dist, Math.sin(st.pitch) * st.dist, Math.cos(st.yaw) * Math.cos(st.pitch) * st.dist); cam.lookAt(0, 0, 0); };
  return { scene, cam, tick, st, hits, labels };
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
  if (T.type === 'ring') T.b.extra.tick(T.t, dt); else T.b.tick(T.t, dt);
  if (T.type === 'k' || T.type === 'v') { T.b.cam.aspect = T.w / T.h; T.b.cam.updateProjectionMatrix(); }
  draw(T, T.b.scene, T.b.cam);
  if (T.type === 'v') labelsOf(T);
}
// 村の名札 (3D の位置を画面の位置に直して、HTML の札を重ねる)
const _v = new Vector3();
function labelsOf(T) {
  const { cam, labels } = T.b; const W = T.w; const H = T.h; let shown = 0;
  labels.forEach((l) => {
    _v.copy(l.pos).project(cam); const ok = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
    const dist = cam.position.distanceTo(l.pos); const show = ok && dist < T.b.st.dist * 1.15 && shown < 40;
    if (show) shown++; l.el.style.display = show ? '' : 'none';
    if (show) l.el.style.transform = `translate(${(_v.x * .5 + .5) * W}px, ${(-_v.y * .5 + .5) * H}px) translate(-50%, -100%)`;
  });
}
function addKofun(stage) {
  if (stage._k3) return; let data; try { data = JSON.parse(stage.dataset.kofun); } catch { return; }
  renderer();
  const cv = document.createElement('canvas'); cv.className = 'k3d'; cv.setAttribute('aria-hidden', 'true'); stage.appendChild(cv);
  const T = { el: stage, cv, ctx: cv.getContext('2d'), w: 0, h: 0, vis: true, t: 0, type: 'k', b: buildKofun(data) }; stage._k3 = T;
  const resize = () => { const s = sizeOf(stage); if (!s.w) return; const d = DPR(); T.w = s.w; T.h = s.h; cv.width = Math.round(s.w * d); cv.height = Math.round(s.h * d); };
  resize(); new ResizeObserver(resize).observe(stage);
  new IntersectionObserver((e) => { T.vis = e[0].isIntersecting; kick(); }).observe(stage);
  let down = null;
  cv.addEventListener('pointerdown', (e) => { down = { x: e.clientX, id: e.pointerId }; });
  cv.addEventListener('pointermove', (e) => { if (!down) return; const dx = e.clientX - down.x; if (Math.abs(dx) > 2) { T.b.st.auto = false; try { cv.setPointerCapture(e.pointerId); } catch {} } T.b.st.yaw -= dx * .012; down.x = e.clientX; });
  const up = () => { down = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  stage.classList.add('is3d'); targets.add(T); render(T, 0);
}
function addVillage(stage) {
  if (stage._v3) return; let rows; try { rows = JSON.parse(stage.dataset.village); } catch { return; }
  renderer(); stage.textContent = '';
  const cv = document.createElement('canvas'); stage.appendChild(cv);
  const b = buildVillage(rows);
  b.labels.forEach((l) => { const el = document.createElement('div'); el.className = `vlabel${l.r.me ? ' me' : ''}`; el.textContent = `${l.r.name} Lv.${l.r.level}`; el.style.cssText = 'left:0;top:0;display:none'; stage.appendChild(el); l.el = el; });
  const T = { el: stage, cv, ctx: cv.getContext('2d'), w: 0, h: 0, vis: true, t: 0, type: 'v', b }; stage._v3 = T;
  const resize = () => { const s = sizeOf(stage); if (!s.w) return; const d = DPR(); T.w = s.w; T.h = s.h; cv.width = Math.round(s.w * d); cv.height = Math.round(s.h * d); };
  resize(); new ResizeObserver(resize).observe(stage);
  new IntersectionObserver((e) => { T.vis = e[0].isIntersecting; kick(); }).observe(stage);
  // 操作: ドラッグで回す・つまんで/ホイールで寄る・タップで古墳へ
  const ptr = new Map(); let moved = 0; let pinch = 0; const ray = new Raycaster();
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; b.st.auto = false; pinch = 0; });
  cv.addEventListener('pointermove', (e) => {
    const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x; const dy = e.clientY - p.y;
    if (ptr.size === 2) { const [a, c] = [...ptr.values()]; const d0 = Math.hypot(a.x - c.x, a.y - c.y); p.x = e.clientX; p.y = e.clientY; const [a2, c2] = [...ptr.values()]; const d1 = Math.hypot(a2.x - c2.x, a2.y - c2.y); if (d0) b.st.dist = Math.min(b.st.maxD, Math.max(b.st.minD, b.st.dist * (d0 / d1))); moved += 9; return; }
    p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy); b.st.yaw -= dx * .008; b.st.pitch = Math.min(1.25, Math.max(.25, b.st.pitch + dy * .006));
  });
  const end = (e) => {
    const was = ptr.has(e.pointerId); ptr.delete(e.pointerId);
    if (was && ptr.size === 0 && moved < 8 && e.type === 'pointerup') { // タップ
      const r = cv.getBoundingClientRect(); ray.setFromCamera({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 }, b.cam);
      const hit = ray.intersectObjects(b.hits)[0]; if (hit) location.assign(`/kofun/${encodeURIComponent(hit.object.userData.row.username)}`);
    }
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); b.st.dist = Math.min(b.st.maxD, Math.max(b.st.minD, b.st.dist * (1 + e.deltaY * .001))); b.st.auto = false; }, { passive: false });
  targets.add(T); render(T, 0);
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
  document.querySelectorAll('.kofun-stage[data-kofun]').forEach(addKofun);
  document.querySelectorAll('.village-stage[data-village]').forEach(addVillage);
  kick();
}
export function start() { renderer(); scan(); let tm = 0; new MutationObserver(() => { clearTimeout(tm); tm = setTimeout(scan, 60); }).observe(document.documentElement, { childList: true, subtree: true }); document.addEventListener('visibilitychange', kick); }
export const handles = (cv) => ['snow', 'petals', 'stars', 'fireflies', 'bubbles'].includes(cv.dataset.fx);
