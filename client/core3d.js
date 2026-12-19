// 3D の土台: WebGL は1つだけ作って使い回し、描いた絵を各要素の 2D canvas に写す (WebGL の同時個数の上限を避けるため)
import {
  WebGLRenderer, PMREMGenerator, SRGBColorSpace, ACESFilmicToneMapping, PCFSoftShadowMap, CubeCamera, WebGLCubeRenderTarget, HalfFloatType,
  LinearMipmapLinearFilter, CanvasTexture, Scene, Mesh, SphereGeometry, PlaneGeometry, MeshBasicMaterial, BackSide, DoubleSide, RepeatWrapping, ShaderMaterial, Color, Vector3, Curve, Shape, ShapeGeometry, Path, Float32BufferAttribute, ExtrudeGeometry, LatheGeometry, Vector2,
} from 'three';

export const TAU = Math.PI * 2;
export const rnd = (a, b) => a + Math.random() * (b - a);
export const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const DPR = () => Math.min(2, devicePixelRatio || 1);
// 携帯の傾き (-1〜1)。fx3d.src.js が deviceorientation から入れる。輪・板はこれで向きと映り込みを変える
export const tilt = { x: 0, y: 0 };

let R = null; let env = null; let cube = null; let maxW = 0; let maxH = 0;
// 宝飾品を撮る写真スタジオ: 暗い部屋に、強い光の箱 (ソフトボックス) をいくつか置く。明暗の差があるほど金属や宝石が本物らしく光る
function studio() {
  const s = new Scene();
  const bg = new SphereGeometry(30, 32, 16); const col = []; const p = bg.attributes.position; const c = new Color();
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 30; c.setRGB(.05, .05, .06).lerp(new Color(.16, .15, .14), Math.max(0, 1 - Math.abs(y + .05) * 3)); if (y < -.2) c.setRGB(.03, .028, .026); col.push(c.r, c.g, c.b); }
  bg.setAttribute('color', new Float32BufferAttribute(col, 3));
  s.add(new Mesh(bg, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  const box = (w, h, x, y, z, v, tint = 0xffffff) => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(v), side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(14, 5, 0, 16, 4, 5); // 上の大きな光
  box(3, 14, -15, 2, 6, 3.2, 0xfff0dc); box(3, 14, 15, 1, 4, 2.6, 0xdde9ff); // 左右の細長い光 (暖色と寒色)
  box(18, 2, 0, -4, -15, 2.2); box(6, 6, 6, 6, 14, 2.8); box(4, 3, -7, -3, 13, 1.6, 0xffe4ec); // 背面・正面の光
  { // 正面の大きな光 (上が明るく下が暗い)。平らな金属の板に、写真のような明暗のグラデーションが映る
    const g = new PlaneGeometry(30, 14, 1, 8); const cs = []; const pp = g.attributes.position; for (let i = 0; i < pp.count; i++) { const k = (pp.getY(i) + 7) / 14; const v = .15 + 2.6 * k * k; cs.push(v, v * .98, v * .95); }
    g.setAttribute('color', new Float32BufferAttribute(cs, 3)); const m = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide })); m.position.set(0, 3, 18); m.lookAt(0, 0, 0); s.add(m); }
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; box(.9, .9, Math.cos(a) * 18, 7 + Math.sin(i * 2.3) * 6, Math.sin(a) * 18, 14); } // 小さく強い光 (宝石のきらめき)
  return s;
}

export function renderer() {
  if (R) return R;
  R = new WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true });
  R.setClearColor(0x000000, 0); R.outputColorSpace = SRGBColorSpace; R.toneMapping = ACESFilmicToneMapping; R.toneMappingExposure = 1;
  R.shadowMap.enabled = true; R.shadowMap.type = PCFSoftShadowMap;
  const room = studio();
  const pm = new PMREMGenerator(R); env = pm.fromScene(room, 0.03).texture; pm.dispose();
  const crt = new WebGLCubeRenderTarget(256, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  new CubeCamera(0.05, 50, crt).update(R, room); cube = crt.texture; // 宝石の屈折用 (自作のシェーダーで使う)
  R.setScissorTest(true);
  return R;
}
export const getEnv = () => { renderer(); return env; };
export const getCube = () => { renderer(); return cube; };
function fit(w, h) { // 描く領域に合わせて、共有レンダラのバッファを広げる (縮めない)
  const r = renderer(); const d = DPR(); r.setPixelRatio(d);
  if (w > maxW || h > maxH) { maxW = Math.max(w, maxW); maxH = Math.max(h, maxH); r.setSize(maxW, maxH, false); }
  return r;
}
export function draw(target, scene, camera) {
  const { w, h, ctx, cv } = target; const r = fit(w, h); const d = DPR();
  r.setViewport(0, 0, w, h); r.setScissor(0, 0, w, h); r.clear();
  r.render(scene, camera);
  ctx.clearRect(0, 0, cv.width, cv.height);
  const sy = r.domElement.height - h * d; // GL は左下が原点
  ctx.drawImage(r.domElement, 0, sy, w * d, h * d, 0, 0, cv.width, cv.height);
}

// ---------- 絵 (canvas) から作る質感 ----------
export function canvasTex(w, h, paint, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c); if (srgb) t.colorSpace = SRGBColorSpace; if (repeat) { t.wrapS = t.wrapT = RepeatWrapping; } t.anisotropy = 4; return t;
}
const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
export const vnoise = (x, y) => { const xi = Math.floor(x); const yi = Math.floor(y); const xf = x - xi; const yf = y - yi; const u = xf * xf * (3 - 2 * xf); const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi); const b = hash(xi + 1, yi); const c = hash(xi, yi + 1); const d = hash(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
export const fbm = (x, y, o = 5) => { let s = 0; let a = .5; let f = 1; for (let i = 0; i < o; i++) { s += vnoise(x * f, y * f) * a; f *= 2.03; a *= .5; } return s; };
// ノイズを画素ごとに塗る (重いので小さめに作る)
export function noiseTex(size, fn, opts) {
  return canvasTex(size, size, (g, w, h) => { const im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, gg, b, a = 255] = fn(x / w, y / h); const i = (y * w + x) * 4; im.data[i] = r; im.data[i + 1] = gg; im.data[i + 2] = b; im.data[i + 3] = a; } g.putImageData(im, 0, 0); }, opts);
}
let SOFT = null;
export const soft = () => SOFT || (SOFT = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }));
let BRUSH = null; // 細かいヘアライン (金属の roughnessMap)
export const brushed = () => BRUSH || (BRUSH = noiseTex(256, (x, y) => { const v = 175 + 60 * vnoise(x * 6, y * 380) + 20 * vnoise(x * 90, y * 900); return [v, v, v]; }, { repeat: true, srgb: false }));

// ---------- 宝石・ガラス: 部屋の映り込みを、屈折と分光 (虹色のきらめき) つきで描く ----------
export function gemMaterial({ tint = 0xffffff, ior = 2.42, disp = .04, boost = 1.2, alpha = 1, frost = 0, absorb = 0, jit = 1 } = {}) {
  return new ShaderMaterial({
    transparent: alpha < 1, depthWrite: alpha >= 1,
    uniforms: { envMap: { value: getCube() }, tint: { value: new Color(tint) }, ior: { value: ior }, disp: { value: disp }, boost: { value: boost }, rot: { value: 0 }, alpha: { value: alpha }, frost: { value: frost }, absorb: { value: absorb }, jit: { value: jit } },
    vertexShader: `varying vec3 vWP; varying vec3 vWN; varying vec3 vLP;
      void main(){ mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = m * instanceMatrix;
        #endif
        vec4 wp = m * vec4(position, 1.); vWP = wp.xyz; vLP = position; vWN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform samplerCube envMap; uniform vec3 tint; uniform float ior; uniform float disp; uniform float boost; uniform float rot; uniform float alpha; uniform float frost; uniform float absorb; uniform float jit;
      varying vec3 vWP; varying vec3 vWN; varying vec3 vLP;
      vec3 ry(vec3 d){ float c = cos(rot), s = sin(rot); return vec3(c*d.x + s*d.z, d.y, -s*d.x + c*d.z); }
      vec3 envc(vec3 d){ return textureCube(envMap, ry(d)).rgb; }
      float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main(){
        vec3 N = normalize(vWN); vec3 V = normalize(vWP - cameraPosition);
        if (dot(N, V) > 0.) N = -N;
        N = normalize(N + frost * (vec3(h3(vLP*91.), h3(vLP*57.+3.), h3(vLP*73.+7.)) - .5));
        vec3 R = reflect(V, N); vec3 refl = envc(R);
        // 中で何度か跳ね返った光 (ファセットごとに向きがばらけて、きらめく)
        vec3 J = normalize(vec3(h3(floor(vWN*7.)), h3(floor(vWN*7.)+1.7), h3(floor(vWN*7.)+3.1)) - .5) * jit;
        vec3 col;
        for (int i = 0; i < 3; i++) { float e = ior + (float(i) - 1.) * disp; vec3 T = refract(V, N, 1. / e); T = reflect(T, normalize(-N + J * .9)); T = refract(T, normalize(N + J * .5), e * .55); if (dot(T, T) < .01) T = reflect(V, N);
          vec3 c = envc(T); col[i] = c[i]; }
        float f0 = pow((ior - 1.) / (ior + 1.), 2.); float F = f0 + (1. - f0) * pow(1. - max(dot(-V, N), 0.), 5.);
        vec3 body = col * mix(tint, tint * tint, absorb);
        vec3 c = mix(body, refl, F) * boost;
        c += pow(max(dot(R, normalize(vec3(.4, .8, .5))), 0.), 220.) * 6.;
        gl_FragColor = vec4(c, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
// ブリリアントカット (面ごとに平らな法線にして、ファセットを出す)。テーブル面が +z を向く
export function brilliant(seg = 16) {
  const pts = [[0.001, -0.43], [0.5, -0.02], [0.5, 0.02], [0.4, 0.13], [0.29, 0.19], [0.001, 0.19]].map(([x, y]) => new Vector2(x, y));
  const g = new LatheGeometry(pts, seg).toNonIndexed(); g.computeVertexNormals(); g.rotateX(Math.PI / 2); return g;
}
// 円 (半径 r) に沿う道。f を渡すと形を変えられる
export class Loop extends Curve {
  constructor(f) { super(); this.f = f; }
  getPoint(t, o = new Vector3()) { return this.f(t * TAU, o); }
}
export const circle = (r, z = 0) => new Loop((a, o) => o.set(Math.cos(a) * r, Math.sin(a) * r, z));
// 輪っか (ドーナツ形の板) を、面取りして立体に
export function annulus(r1, r2, depth, bevel, seg = 128) {
  const s = new Shape(); s.absarc(0, 0, r2, 0, TAU, false); const h = new Path(); h.absarc(0, 0, r1, 0, TAU, true); s.holes.push(h);
  const g = new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: seg }); g.translate(0, 0, -depth / 2); return g;
}
// 角の丸い長方形 (幅 w・高さ h・角 r)
export function roundRect(w, h, r) {
  const s = new Shape(); const x = -w / 2; const y = -h / 2; r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
// 少し反らせた花びら
export const petalShape = (notch = .06) => { const s = new Shape(); s.moveTo(0, -.34); s.bezierCurveTo(.46, -.38, .44, .3, .07, .4); s.lineTo(0, .4 - notch); s.lineTo(-.07, .4); s.bezierCurveTo(-.44, .3, -.46, -.38, 0, -.34); return s; };
export function bentPetal(cup = 1.1, notch = .06) {
  const g = new ShapeGeometry(petalShape(notch), 10); const p = g.attributes.position; const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); const y = p.getY(i); p.setZ(i, x * x * cup + (y + .34) * (y + .34) * .22); uv.setXY(i, x / .92 + .5, (y + .38) / .78); }
  g.computeVertexNormals(); return g;
}
