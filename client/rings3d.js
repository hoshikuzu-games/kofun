// アイコンの飾り (3D)。宝飾品のように、金属・宝石・真珠・翡翠などの質感を本物に近づける
import {
  Scene, PerspectiveCamera, Group, Mesh, InstancedMesh, Object3D, Color, Vector3, Points, BufferGeometry, BufferAttribute, InstancedBufferAttribute,
  TorusGeometry, SphereGeometry, CylinderGeometry, PlaneGeometry, TubeGeometry, ExtrudeGeometry, IcosahedronGeometry, LatheGeometry, CapsuleGeometry, ShapeGeometry, Shape, Vector2,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, DirectionalLight, AmbientLight, AdditiveBlending, DoubleSide, Sprite, SpriteMaterial, RepeatWrapping,
} from 'three';
import { TAU, rnd, DPR, getEnv, canvasTex, noiseTex, fbm, vnoise, soft, brushed, gemMaterial, brilliant, Loop, circle, annulus, bentPetal } from './core3d.js';

const lin = (r, g, b) => new Color().setRGB(r, g, b);
const GOLD = lin(1, .71, .29); const ROSE = lin(.95, .6, .5); const PLAT = lin(.8, .79, .78); const SILVER = lin(.97, .96, .92); const BRONZE = lin(.74, .46, .22);
const metal = (c, rough = .15, extra = {}) => new MeshPhysicalMaterial({ color: c, metalness: 1, roughness: rough, roughnessMap: brushed(), ...extra });
const pearlMat = (tint = 0xf6efe6) => new MeshPhysicalMaterial({ color: tint, roughness: .2, metalness: 0, iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 620, sheen: .7, sheenColor: 0xffe8f0, clearcoat: 1, clearcoatRoughness: .08 });
const at = (a, r, z = 0) => new Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
const o3 = new Object3D();
// 円に沿って同じ物を並べる
function around(c, geo, mat, n, r, { z = 0, a0 = 0, span = TAU, orient = null, scale = null, skip = null } = {}) {
  const list = []; for (let i = 0; i < n; i++) { const a = a0 + (span * i) / (span >= TAU - 1e-6 ? n : n - 1); if (!skip || !skip(a)) list.push([a, i]); }
  const im = new InstancedMesh(geo, mat, list.length);
  list.forEach(([a, i], k) => { o3.position.copy(at(a, r, z)); o3.rotation.set(0, 0, 0); o3.scale.setScalar(1); if (orient) orient(o3, a, i); if (scale) { const s = scale(i); typeof s === 'number' ? o3.scale.setScalar(s) : o3.scale.set(...s); } o3.updateMatrix(); im.setMatrixAt(k, o3.matrix); });
  c.g.add(im); return im;
}
const beads = (c, r, size, n, mat, z = 0) => around(c, new SphereGeometry(size, 14, 10), mat, n, r, { z });
const band = (c, r, tube, mat, z = 0) => { const m = new Mesh(new TorusGeometry(r, tube, 32, 220), mat); m.position.z = z; c.g.add(m); return m; };

// 落ちてくる/舞う小さな物 (花びら・葉など)
function drifters(c, geo, mat, n, { r0 = .7, r1 = 1, sp = .5, size = [.08, .13], colors = null } = {}) {
  const im = new InstancedMesh(geo, mat, n); c.g.add(im);
  const ps = Array.from({ length: n }, (_, i) => ({ a: (i / n) * TAU, r: rnd(r0, r1), z: rnd(-.15, .2), sp: rnd(.6, 1.2) * sp, tw: rnd(0, TAU), s: rnd(...size) }));
  if (colors) ps.forEach((_, i) => im.setColorAt(i, new Color(colors[i % colors.length])));
  c.upd.push((t) => { ps.forEach((p, i) => { const a = p.a + t * p.sp * .5; o3.position.set(Math.cos(a) * p.r, Math.sin(a) * p.r - ((t * .12 * p.sp + p.tw) % 1) * .05, p.z + Math.sin(t * 1.7 + p.tw) * .06); o3.rotation.set(t * 1.3 + p.tw, t * .9 + p.tw, a + t * .6); o3.scale.setScalar(p.s); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); }); im.instanceMatrix.needsUpdate = true; });
  return im;
}
// 光の粒 (きらめき)
function sparkles(c, n, { r0 = .6, r1 = 1, color = 0xffffff, size = 10, z = .2 } = {}) {
  const geo = new BufferGeometry(); const P = new Float32Array(n * 3); const PH = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = rnd(0, TAU); const r = rnd(r0, r1); P.set([Math.cos(a) * r, Math.sin(a) * r, rnd(-z, z)], i * 3); PH[i] = rnd(0, TAU); }
  geo.setAttribute('position', new BufferAttribute(P, 3)); geo.setAttribute('ph', new BufferAttribute(PH, 1));
  const mat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { t: { value: 0 }, col: { value: new Color(color) }, px: { value: size * DPR() } },
    vertexShader: 'attribute float ph; uniform float t; uniform float px; varying float vA; void main(){ vA = pow(max(0., sin(t*2.3 + ph*3.)), 6.); gl_PointSize = px*(.4+vA); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 col; varying float vA; void main(){ vec2 p = gl_PointCoord-.5; float d = length(p)*2.; float s = (1.-smoothstep(0.,1.,d))*.4 + (1.-smoothstep(0.,.08,abs(p.x)))*(1.-smoothstep(0.,.5,abs(p.y))) + (1.-smoothstep(0.,.08,abs(p.y)))*(1.-smoothstep(0.,.5,abs(p.x))); gl_FragColor = vec4(col*s*vA, s*vA); }' });
  const pts = new Points(geo, mat); pts.renderOrder = 9; c.g.add(pts); c.upd.push((t) => { mat.uniforms.t.value = t; }); return pts;
}
// 2D の形を厚みのある板に (葉・勾玉など)
const slab = (shape, depth, bevel, seg = 3) => { const g = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: seg, curveSegments: 16 }); g.translate(0, 0, -depth / 2); return g; };
const bend = (g, f) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + f(p.getX(i), p.getY(i))); g.computeVertexNormals(); return g; };
// UV を形の外枠に合わせる (ShapeGeometry / Extrude の前面は x,y がそのまま入っているため)
const fitUV = (g) => { g.computeBoundingBox(); const b = g.boundingBox; const uv = g.attributes.uv; const p = g.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p.getY(i) - b.min.y) / (b.max.y - b.min.y)); return g; };

// ---------- 質感の絵 ----------
let JADE = null; const jadeTex = () => JADE || (JADE = noiseTex(256, (x, y) => { const n = fbm(x * 5, y * 5); const v = fbm(x * 2 + n * 2, y * 2 - n); const k = Math.pow(Math.abs(Math.sin(v * 9)), 6); return [Math.round(14 + 40 * n + 70 * k), Math.round(80 + 70 * n + 70 * k), Math.round(44 + 36 * n + 50 * k)]; }, { repeat: true }));
const tileUV = (t, r) => { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(.5 / r, .5 / r); t.offset.set(.5, .5); return t; };

// 紅葉の葉 (形と絵)。背景のエフェクトでも使う
export function mapleLeaf() {
  // 5つの葉先 (上・左右・下の左右) を、ふくらみのある形とぎざぎざの縁で
  const lobes = [[Math.PI / 2, 1], [Math.PI / 2 + 1.08, .9], [Math.PI / 2 - 1.08, .9], [Math.PI / 2 + 2.1, .62], [Math.PI / 2 - 2.1, .62]];
  const pts = []; const N = 180;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * TAU; let r = .22; lobes.forEach(([c, w]) => { let d = Math.atan2(Math.sin(a - c), Math.cos(a - c)); r = Math.max(r, .22 + w * .78 * Math.exp(-Math.pow(d / .42, 2)) * (1 - Math.abs(d) * .3)); });
    r *= 1 + .05 * Math.sin(a * 34) * (r > .3 ? 1 : 0); pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const s = new Shape(); s.moveTo(.02, -.16); s.lineTo(.015, -.42); s.lineTo(-.015, -.42); s.lineTo(-.02, -.16); pts.reverse().forEach(([x, y]) => s.lineTo(x, y));
    const lg = fitUV(bend(slab(s, .004, .004, 1), (x, y) => (x * x) * .25 - y * .05));
    const tex = canvasTex(256, 256, (g) => { const gr = g.createRadialGradient(128, 200, 10, 128, 140, 170); gr.addColorStop(0, '#ffd24a'); gr.addColorStop(.35, '#ff8a1a'); gr.addColorStop(1, '#c41a10'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); g.strokeStyle = 'rgba(255,230,160,.55)'; g.lineWidth = 2; [[128, 0], [36, 40], [230, 40], [20, 150], [236, 150]].forEach(([x, y]) => { g.beginPath(); g.moveTo(128, 210); g.quadraticCurveTo((128 + x) / 2, (210 + y) / 2 + 10, x, y); g.stroke(); }); });
  return { geo: lg, tex };
}

// ---------- 輪の作り方 (キーごと) ----------
const RINGS = {
  // 3本撚りの金の縄と、粒の縁取り (ミル打ち)
  gold: { glow: '#ffcf4a', build(c) {
    const m = metal(GOLD, .13); const R = .8; const w = .033; const k = 22;
    for (let s = 0; s < 3; s++) { const ph = (s * TAU) / 3; c.g.add(new Mesh(new TubeGeometry(new Loop((a, o) => { const q = k * a + ph; const rr = R + w * Math.cos(q); return o.set(Math.cos(a) * rr, Math.sin(a) * rr, w * Math.sin(q)); }), 900, .026, 10, true), m)); }
    beads(c, R + .077, .0135, 150, m); beads(c, R - .077, .0135, 124, m);
  } },
  // 翡翠の璧 (穀物の粒の浮き彫り) と金の縁
  kofun: { glow: '#3fd98a', build(c) {
    const grain = canvasTex(512, 512, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); for (let y = 0; y < 512; y += 14) for (let x = (y / 14) % 2 ? 7 : 0; x < 512; x += 14) { const gr = g.createRadialGradient(x, y, 0, x, y, 5); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, 5, 0, TAU); g.fill(); } }, { srgb: false });
    const m = new MeshPhysicalMaterial({ map: tileUV(jadeTex().clone(), .93), bumpMap: tileUV(grain, .93), bumpScale: .5, roughness: .25, clearcoat: 1, clearcoatRoughness: .04, sheen: .4, sheenColor: 0x9affc8, emissive: 0x04301a, emissiveIntensity: .6 });
    c.g.add(new Mesh(annulus(.71, .92, .06, .022), m));
    const gm = metal(GOLD, .12); band(c, .703, .011, gm, .0); band(c, .927, .011, gm, .0);
  } },
  // 桜の花 (5枚の花びら・しべ) を、ローズゴールドの細い輪に
  sakura: { glow: '#ff8fbf', build(c) {
    band(c, .8, .017, metal(ROSE, .14));
    const pg = bentPetal(1.3); pg.translate(0, .34, 0);
    const col = new Float32Array(pg.attributes.position.count * 3); const pp = pg.attributes.position; const cc = new Color();
    for (let i = 0; i < pp.count; i++) { const k = Math.min(1, pp.getY(i) / .74); cc.setHSL(.95, .75, .62 + k * .3); col.set([cc.r, cc.g, cc.b], i * 3); }
    pg.setAttribute('color', new BufferAttribute(col, 3));
    const vein = canvasTex(128, 128, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(200,90,130,.25)'; g.lineWidth = 1; for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(64, 128); g.quadraticCurveTo(64 + i * 9, 70, 64 + i * 14, 6); g.stroke(); } });
    const pm = new MeshPhysicalMaterial({ vertexColors: true, map: vein, roughness: .5, sheen: 1, sheenColor: 0xffd6e6, sheenRoughness: .4, side: DoubleSide, emissive: 0x3a0d1c, emissiveIntensity: .4 });
    const stamenM = new MeshStandardMaterial({ color: 0xfff2c0, roughness: .6 }); const antherM = new MeshStandardMaterial({ color: 0xf7b733, roughness: .5, emissive: 0x3a2000 });
    const blossom = (a, s, spin) => {
      const b = new Group(); for (let i = 0; i < 5; i++) { const piv = new Group(); piv.rotation.z = (i * TAU) / 5 + spin; const m = new Mesh(pg, pm); m.rotation.x = .5; piv.add(m); b.add(piv); }
      b.add(new Mesh(new SphereGeometry(.06, 16, 12), new MeshStandardMaterial({ color: 0xd6e86a, roughness: .5 })));
      const sg = new CylinderGeometry(.006, .006, .22, 5); sg.translate(0, .11, 0); const st = new InstancedMesh(sg, stamenM, 14); const an = new InstancedMesh(new SphereGeometry(.018, 8, 6), antherM, 14);
      for (let i = 0; i < 14; i++) { const q = (i / 14) * TAU; o3.position.set(0, 0, .02); o3.rotation.set(0, 0, 0); o3.rotateZ(q); o3.rotateX(.7 + (i % 3) * .12); o3.scale.setScalar(1); o3.updateMatrix(); st.setMatrixAt(i, o3.matrix); const tip = new Vector3(0, .22, 0).applyMatrix4(o3.matrix); o3.position.copy(tip); o3.updateMatrix(); an.setMatrixAt(i, o3.matrix); }
      b.add(st, an); b.position.copy(at(a, .8, .05)); b.scale.setScalar(s); b.rotation.set(rnd(-.2, .2), rnd(-.2, .2), 0); c.g.add(b);
    };
    [[.35, .25], [1.4, .21], [2.3, .23], [3.3, .2], [4.25, .24], [5.3, .21]].forEach(([a, s], i) => blossom(a, s, i));
    const bud = new MeshPhysicalMaterial({ color: 0xff7fa8, roughness: .45, sheen: 1, sheenColor: 0xffc0d8 });
    [.9, 2.8, 4.8].forEach((a) => { const m = new Mesh(new SphereGeometry(.035, 16, 12), bud); m.scale.set(1, 1.5, 1); m.position.copy(at(a, .81, .03)); m.rotation.z = a; c.g.add(m); });
    const fp = bentPetal(1.1); drifters(c, fp, pm.clone(), 7, { size: [.11, .16] });
  } },
  // 水のガラスの輪 (波打つ) と泡、真珠
  ocean: { glow: '#38a8ff', build(c) {
    const geo = new TorusGeometry(.8, .075, 40, 220); const base = geo.attributes.position.array.slice(); const nrm = geo.attributes.normal.array.slice(); const uv = geo.attributes.uv.array;
    const gm = c.gem({ tint: 0x7fdcff, ior: 1.33, disp: .012, boost: 1.1, absorb: .6, jit: 0 }); const m = new Mesh(geo, gm); c.g.add(m);
    const pos = geo.attributes.position;
    c.upd.push((t) => { for (let i = 0; i < pos.count; i++) { const u = uv[i * 2] * TAU; const v = uv[i * 2 + 1] * TAU; const d = .009 * Math.sin(u * 14 - t * 2.2) * (.6 + .4 * Math.cos(v)) + .004 * Math.sin(u * 31 + t * 3.1); pos.setXYZ(i, base[i * 3] + nrm[i * 3] * d, base[i * 3 + 1] + nrm[i * 3 + 1] * d, base[i * 3 + 2] + nrm[i * 3 + 2] * d); } pos.needsUpdate = true; geo.computeVertexNormals(); });
    const bm = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0, transparent: true, opacity: .55, envMapIntensity: 2.2 }); const n = 14; const im = new InstancedMesh(new SphereGeometry(1, 14, 10), bm, n); c.g.add(im);
    const bs = Array.from({ length: n }, () => ({ a: rnd(0, TAU), o: rnd(-.04, .04), s: rnd(.008, .02), sp: rnd(.15, .4), z: rnd(-.03, .03) }));
    c.upd.push((t) => { bs.forEach((b, i) => { const a = b.a + t * b.sp; o3.position.copy(at(a, .8 + b.o, b.z)); o3.rotation.set(0, 0, 0); o3.scale.setScalar(b.s); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); }); im.instanceMatrix.needsUpdate = true; });
    const pearl = new Mesh(new SphereGeometry(.055, 32, 24), pearlMat()); pearl.position.copy(at(.75, .8, .07)); c.g.add(pearl);
    sparkles(c, 10, { r0: .72, r1: .9, color: 0xcff4ff, size: 12 });
  } },
  // 陽極酸化したチタン (見る角度で虹色に変わる)
  aurora: { glow: '#b48cff', build(c) {
    const m = new MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: .12, roughnessMap: brushed(), iridescence: .6, iridescenceIOR: 1.8, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 800, flatShading: true });
    const tg = new TorusGeometry(.8, .062, 6, 120); { const p = tg.attributes.position; const col = []; const cc = new Color(); // 焼き色のチタン (金→紫→青→水色)
      const stops = [[.08, .55, .55], [.8, .45, .45], [.62, .6, .5], [.5, .55, .55], [.13, .6, .55]];
      for (let i = 0; i < p.count; i++) { const u = ((Math.atan2(p.getY(i), p.getX(i)) / TAU + 1) % 1) * (stops.length - 1); const k = Math.floor(u); const f = u - k; const [h0, s0, l0] = stops[k]; const [h1, s1, l1] = stops[Math.min(k + 1, stops.length - 1)];
        let dh = h1 - h0; if (dh > .5) dh -= 1; if (dh < -.5) dh += 1; cc.setHSL((h0 + dh * f + 1) % 1, s0 + (s1 - s0) * f, l0 + (l1 - l0) * f); col.push(cc.r, cc.g, cc.b); }
      tg.setAttribute('color', new BufferAttribute(new Float32Array(col), 3)); }
    c.g.add(new Mesh(tg, m));
    const fine = band(c, .8, .02, metal(PLAT, .1)); fine.position.z = .055;
    
  } },
  // 焼けた鉄の輪と、本物らしく揺れる炎
  flame: { glow: '#ff7a1a', build(c) {
    const cracks = canvasTex(1024, 64, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 64); g.strokeStyle = '#fff'; for (let k = 0; k < 70; k++) { let x = rnd(0, 1024); let y = rnd(0, 64); g.lineWidth = rnd(.6, 2.2); g.beginPath(); g.moveTo(x, y); for (let s = 0; s < 8; s++) { x += rnd(-12, 12); y += rnd(-6, 6); g.lineTo(x, y); } g.stroke(); } });
    const im = metal(lin(.09, .075, .065), .5, { emissive: 0xff5a10, emissiveMap: cracks, emissiveIntensity: 1.6 }); band(c, .8, .05, im);
    const N = 46; const geo = new PlaneGeometry(.2, .42); geo.translate(0, .17, 0);
    const seed = new Float32Array(N); for (let i = 0; i < N; i++) seed[i] = Math.random(); geo.setAttribute('seed', new InstancedBufferAttribute(seed, 1));
    const fm = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, side: DoubleSide, uniforms: { t: { value: 0 } },
      vertexShader: 'attribute float seed; varying vec2 vUv; varying float vS; void main(){ vUv = uv; vS = seed; gl_Position = projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float t; varying vec2 vUv; varying float vS;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float fb(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += n(p)*a; p *= 2.07; a *= .5; } return s; }
        void main(){ vec2 uv = vUv; float y = uv.y; float x = (uv.x - .5) * 2.;
          float q = fb(vec2(uv.x*3. + vS*17., y*2.2 - t*2.1 + vS*9.)); float q2 = fb(vec2(uv.x*6. - vS*5., y*4. - t*3.3));
          float w = (1. - y) * (1.05 - y*.35); float shape = 1. - smoothstep(w*.55, w, abs(x + (q - .5)*.6*y));
          float f = shape * (1.25 - y*1.1) - q2*.55*y; f = clamp(f, 0., 1.);
          vec3 col = mix(vec3(.75, .08, 0.), vec3(1., .45, .04), smoothstep(.15, .5, f)); col = mix(col, vec3(1., .92, .65), smoothstep(.55, .9, f));
          float a = smoothstep(.08, .4, f) * smoothstep(0., .12, y);
          gl_FragColor = vec4(col * a * 1.5, a); }` });
    const fire = new InstancedMesh(geo, fm, N); fire.renderOrder = 5; c.g.add(fire);
    for (let i = 0; i < N; i++) { const a = (i / N) * TAU; const rad = new Vector3(Math.cos(a), Math.sin(a), 0); const up = rad.clone().multiplyScalar(.5).add(new Vector3(0, .8, 0)).normalize(); o3.position.copy(at(a, .8, .02 + (i % 2) * .02)); o3.rotation.set(0, 0, Math.atan2(-up.x, up.y)); o3.scale.setScalar(.55 + .5 * Math.max(0, Math.sin(a)) + .25 * Math.random()); o3.updateMatrix(); fire.setMatrixAt(i, o3.matrix); }
    c.upd.push((t) => { fm.uniforms.t.value = t; im.emissiveIntensity = 1.3 + .5 * Math.sin(t * 7) * Math.sin(t * 3.1); });
    sparkles(c, 16, { r0: .8, r1: 1, color: 0xffb060, size: 7 });
  } },
  // ネオン管 (ガラス管・光る芯・電極)
  neon: { glow: '#37e0ff', build(c) {
    const gap = .16; const arc = (r, z = 0) => new Loop((a, o) => { const q = -Math.PI / 2 + gap + (a / TAU) * (TAU - gap * 2); return o.set(Math.cos(q) * r, Math.sin(q) * r, z); });
    const core = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    c.g.add(new Mesh(new TubeGeometry(arc(.8), 300, .014, 10, false), core));
    const glass = new Mesh(new TubeGeometry(arc(.8), 300, .032, 14, false), c.gem({ ior: 1.5, disp: .02, alpha: .32, boost: 1.1, jit: .1 })); glass.renderOrder = 3; c.g.add(glass);
    const glow = (w, o) => { const m = new MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: o, blending: AdditiveBlending, depthWrite: false, toneMapped: false }); const me = new Mesh(new TubeGeometry(arc(.8), 300, w, 10, false), m); me.renderOrder = 4; c.g.add(me); return m; };
    const g1 = glow(.03, .6); const g2 = glow(.075, .2); const g3 = glow(.14, .07);
    const sm = metal(SILVER, .25); [-1, 1].forEach((k) => { const q = -Math.PI / 2 + k * gap; const m = new Mesh(new CylinderGeometry(.036, .036, .07, 24), sm); m.position.copy(at(q, .8)); m.rotation.z = q; c.g.add(m); });
    let flick = 0;
    c.upd.push((t, dt) => { const hue = (.5 + .42 * (.5 + .5 * Math.sin(t * .35))) % 1; if (Math.random() < dt * .25) flick = .25; flick = Math.max(0, flick - dt); const on = flick > 0 && Math.sin(t * 90) > 0 ? .35 : 1;
      [g1, g2, g3].forEach((m) => m.color.setHSL(hue, 1, .55)); core.color.setHSL(hue, .7, .82).multiplyScalar(on); g1.opacity = .6 * on; g2.opacity = .2 * on; g3.opacity = .07 * on; });
  } },
  // プラチナに、ブリリアントカットのダイヤを一周 (爪留め)
  diamond: { glow: '#dff4ff', build(c) {
    const pm = metal(PLAT, .07); band(c, .8, .03, pm);
    const n = 28; const gm = c.gem({ ior: 2.42, disp: .05, boost: 2 });
    around(c, brilliant(16), gm, n, .8, { z: .05, scale: () => .118 });
    const prong = new CylinderGeometry(.007, .009, .07, 8); prong.rotateX(Math.PI / 2);
    const im = new InstancedMesh(prong, pm, n * 4); let k = 0;
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; for (let j = 0; j < 4; j++) { const q = a + (j + .5) * (TAU / 4); const p = at(a, .8, .05).add(new Vector3(Math.cos(q) * .058, Math.sin(q) * .058, 0)); o3.position.copy(p); o3.rotation.set(0, 0, 0); o3.scale.setScalar(1); o3.updateMatrix(); im.setMatrixAt(k++, o3.matrix); } }
    c.g.add(im); sparkles(c, 14, { r0: .75, r1: .88, size: 14 });
  } },
  // ルビー・サファイア・エメラルドを交互に (金の覆輪留め)
  gems: { glow: '#ff6a8a', build(c) {
    const gm = metal(GOLD, .14); band(c, .8, .03, gm);
    const kinds = [{ tint: 0xff1638, ior: 1.77, absorb: .7, boost: 2.4 }, { tint: 0x2a5cff, ior: 1.77, absorb: .7, boost: 2.6 }, { tint: 0x14c46a, ior: 1.58, absorb: .7, boost: 2.4 }];
    kinds.forEach((kd, j) => around(c, brilliant(14), c.gem({ ...kd, disp: .03 }), 4, .8, { z: .05, a0: (j * TAU) / 12, orient: (o, a) => { o.rotation.z = a + Math.PI / 2; }, scale: () => [.2, .15, .16] }));
    const bez = new TorusGeometry(.5, .06, 10, 40); around(c, bez, gm, 12, .8, { z: .045, orient: (o, a) => { o.rotation.z = a + Math.PI / 2; }, scale: () => [.2, .155, .2] });
    around(c, brilliant(12), c.gem({ ior: 2.42, disp: .05, boost: 2 }), 12, .8, { z: .045, a0: TAU / 24, scale: () => .07 });
    sparkles(c, 10, { r0: .75, r1: .9, size: 12 });
  } },
  // 王冠 (金の冠・宝石・真珠・ビロード)
  crown: { glow: '#ffd36a', build(c) {
    const r0 = .3; const C = TAU * r0; const H = .1; const P = .3; const pts = [];
    const seg = (x0, y0, x1, y1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / .012)); for (let i = 1; i <= n; i++) pts.push(new Vector2(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n)); };
    pts.push(new Vector2(0, 0)); seg(0, 0, C, 0); seg(C, 0, C, H);
    for (let i = 4; i >= 0; i--) { const x0 = ((i + 1) * C) / 5; const xm = ((i + .5) * C) / 5; const x1 = (i * C) / 5; seg(x0, H, (x0 + xm) / 2 + .01, (H + P) / 2 - .02); seg((x0 + xm) / 2 + .01, (H + P) / 2 - .02, xm, P); seg(xm, P, (xm + x1) / 2 - .01, (H + P) / 2 - .02); seg((xm + x1) / 2 - .01, (H + P) / 2 - .02, x1, H); }
    seg(0, H, 0, 0);
    const shape = new Shape(pts); const geo = new ExtrudeGeometry(shape, { depth: .016, bevelEnabled: true, bevelThickness: .007, bevelSize: .006, bevelSegments: 2 });
    const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const a = p.getX(i) / r0; const rr = r0 + p.getZ(i); p.setXYZ(i, Math.sin(a) * rr, p.getY(i), Math.cos(a) * rr); } geo.computeVertexNormals();
    const crown = new Group(); const gm = metal(GOLD, .12); crown.add(new Mesh(geo, gm));
    const rim = new Mesh(new TorusGeometry(r0 + .012, .012, 12, 80), gm); rim.rotation.x = Math.PI / 2; crown.add(rim); const rim2 = rim.clone(); rim2.position.y = H; crown.add(rim2);
    const tips = new InstancedMesh(new SphereGeometry(.026, 20, 14), pearlMat(), 5); const stones = [c.gem({ tint: 0xff1638, ior: 1.77, absorb: .7, boost: 2.4 }), c.gem({ tint: 0x2a5cff, ior: 1.77, absorb: .7, boost: 2.6 })];
    for (let i = 0; i < 5; i++) { const a = ((i + .5) * TAU) / 5; o3.position.set(Math.sin(a) * (r0 + .01), P + .022, Math.cos(a) * (r0 + .01)); o3.rotation.set(0, 0, 0); o3.scale.setScalar(1); o3.updateMatrix(); tips.setMatrixAt(i, o3.matrix);
      const s = new Mesh(brilliant(12), stones[i % 2]); s.scale.setScalar(.07); s.position.set(Math.sin(a) * (r0 + .028), H * .55, Math.cos(a) * (r0 + .028)); s.rotation.y = a; crown.add(s); }
    crown.add(tips);
    const cap = new Mesh(new SphereGeometry(r0 * .96, 40, 20, 0, TAU, 0, Math.PI / 2), new MeshPhysicalMaterial({ color: 0x6a0618, roughness: .9, sheen: 1, sheenColor: 0xff3d64, sheenRoughness: .5 })); cap.scale.y = .72; cap.position.y = .05; crown.add(cap);
    const orb = new Mesh(new SphereGeometry(.035, 24, 16), gm); orb.position.y = .05 + r0 * .96 * .72 + .03; crown.add(orb);
    crown.scale.setScalar(.95); crown.position.set(-.05, .6, 0); crown.rotation.set(.38, 0, .2); c.g.add(crown);
    c.sway = .08; sparkles(c, 10, { r0: .55, r1: 1, size: 12 });
  } },
  // 勾玉と管玉の首飾り
  magatama: { glow: '#5fe0a0', build(c) {
    c.g.add(new Mesh(new TubeGeometry(circle(.8), 300, .007, 6, true), new MeshStandardMaterial({ color: 0x4a2c18, roughness: .9 })));
    const skip = (a) => { const d = Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2)); return Math.abs(d) < .42; };
    const jasper = new MeshPhysicalMaterial({ map: jadeTex(), color: 0x6fa58a, roughness: .35, clearcoat: .6 });
    const tube = new CylinderGeometry(.022, .022, .085, 18); around(c, tube, jasper, 18, .8, { a0: 0, skip, orient: (o, a) => { o.rotation.z = a; } });
    around(c, new SphereGeometry(.022, 16, 12), c.gem({ tint: 0x3d7dff, ior: 1.5, disp: .01, absorb: .9, boost: 1.3 }), 18, .8, { a0: TAU / 36, skip });
    const mag = new Shape(); mag.absarc(0, 0, .5, -Math.PI / 2, Math.PI, false); mag.bezierCurveTo(-.5, -.62, -.12, -1.02, .38, -1.06); mag.bezierCurveTo(.06, -.86, .02, -.7, 0, -.5);
    const hole = new Shape(); hole.absarc(0, .12, .1, 0, TAU, true); mag.holes.push(hole);
    const mg = slab(mag, .3, .14, 5);
    const jade = new MeshPhysicalMaterial({ map: jadeTex(), roughness: .15, clearcoat: 1, clearcoatRoughness: .05, sheen: .5, sheenColor: 0xa8ffd0, emissive: 0x0a3a20, emissiveIntensity: .5 });
    const carn = new MeshPhysicalMaterial({ color: 0xc8401a, roughness: .2, clearcoat: 1, emissive: 0x4a0d00, emissiveIntensity: .6, sheen: .4, sheenColor: 0xffa070 });
    [[0, .15, jade], [-.32, .1, carn], [.32, .1, carn]].forEach(([d, s, m]) => { const me = new Mesh(mg, m); me.scale.setScalar(s); const a = -Math.PI / 2 + d; me.position.copy(at(a, .8 - s * .12, .03)); me.rotation.z = a + Math.PI / 2 + (d ? -d * .6 : 0); c.g.add(me); });
  } },
  // 真珠の首飾り
  pearl: { glow: '#fff0f6', build(c) {
    const n = 46; const im = around(c, new SphereGeometry(.048, 32, 22), pearlMat(0xffffff), n, .8, { scale: (i) => .92 + .1 * Math.sin(i * 1.7) });
    const tints = [0xf6efe6, 0xfbe9ee, 0xeef0f4, 0xf8f0dc]; for (let i = 0; i < n; i++) im.setColorAt(i, new Color(tints[i % 4]));
    const gm = metal(GOLD, .14); const cl = new Mesh(new CylinderGeometry(.026, .026, .07, 24), gm); cl.position.copy(at(-Math.PI / 2, .8, .02)); cl.rotation.z = Math.PI / 2; c.g.add(cl);
  } },
  // 金の月桂冠
  laurel: { glow: '#ffd76a', build(c) {
    const gm = metal(GOLD, .2); const leaf = new Shape(); leaf.moveTo(0, 0); leaf.quadraticCurveTo(.03, .07, 0, .15); leaf.quadraticCurveTo(-.03, .07, 0, 0);
    const lg = bend(slab(leaf, .006, .005, 2), (x, y) => -y * y * 1.2 + Math.abs(x) * .3);
    const leaves = [];
    [1, -1].forEach((side) => { const a0 = -Math.PI / 2 + side * .12; const a1 = Math.PI / 2 - side * .22; const n = 15;
      const stem = new Loop((t, o) => { const q = a0 + ((a1 - a0) * t) / TAU; return o.set(Math.cos(q) * .8, Math.sin(q) * .8, 0); }); c.g.add(new Mesh(new TubeGeometry(stem, 120, .008, 6, false), gm));
      for (let i = 0; i < n; i++) { const q = a0 + ((a1 - a0) * (i + .5)) / n; const tang = q + side * Math.PI / 2; [1, -1].forEach((k) => leaves.push([at(q, .8 + k * .012, .01), tang + (side > 0 ? 0 : Math.PI) - Math.PI / 2 + k * .55 * side, 1 - i * .02])); } });
    const im = new InstancedMesh(lg, gm, leaves.length); leaves.forEach(([p, rz, s], i) => { o3.position.copy(p); o3.rotation.set(rnd(-.3, .3), rnd(-.3, .3), rz); o3.scale.setScalar(s * 1.05); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); }); c.g.add(im);
    around(c, new SphereGeometry(.016, 14, 10), gm, 10, .84, { a0: .3, span: TAU - .6 });
  } },
  // 天使の輪
  halo: { glow: '#fff1b0', build(c) {
    const m = new MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: .15, emissive: 0xffc860, emissiveIntensity: 1.4 });
    const h = new Group(); h.add(new Mesh(new TorusGeometry(.4, .045, 32, 160), m));
    const line = new Mesh(new TorusGeometry(.4, .012, 12, 160), new MeshBasicMaterial({ color: 0xfff6d0, toneMapped: false })); line.position.z = .04; h.add(line);
    const gl = new Sprite(new SpriteMaterial({ map: soft(), color: 0xffd770, transparent: true, opacity: .55, blending: AdditiveBlending, depthWrite: false })); gl.scale.set(1.3, .55, 1); h.add(gl);
    h.position.set(0, .8, 0); h.rotation.x = 1.18; c.g.add(h); c.sway = .06;
    c.upd.push((t) => { h.position.y = .8 + Math.sin(t * 1.6) * .02; gl.material.opacity = .45 + .15 * Math.sin(t * 2.3); });
    sparkles(c, 18, { r0: .3, r1: .55, color: 0xfff0b0, size: 11, z: .1 }).position.y = .8;
  } },
  // 氷の結晶 (すりガラスの輪と、六角柱の結晶)
  ice: { glow: '#bfeaff', build(c) {
    c.g.add(new Mesh(new TorusGeometry(.8, .045, 32, 200), c.gem({ tint: 0xcfefff, ior: 1.31, disp: .02, frost: .3, boost: 1.6, jit: .3 })));
    const cg = new LatheGeometry([[0.001, -.5], [.13, -.36], [.13, .36], [0.001, .5]].map(([x, y]) => new Vector2(x, y)), 6).toNonIndexed(); cg.computeVertexNormals();
    const n = 34; const im = new InstancedMesh(cg, c.gem({ tint: 0xd8f6ff, ior: 1.31, disp: .03, boost: 1.8 }), n);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd(-.05, .05); const out = i % 3 !== 2; const len = out ? rnd(.09, .24) : rnd(.05, .1); const dir = a + (out ? 0 : Math.PI) + rnd(-.5, .5); o3.position.copy(at(a, .8, rnd(-.02, .03))).add(new Vector3(Math.cos(dir), Math.sin(dir), 0).multiplyScalar(len * .45)); o3.rotation.set(rnd(-.4, .4), 0, dir - Math.PI / 2); o3.scale.set(len * .9, len, len * .9); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); }
    c.g.add(im); sparkles(c, 20, { r0: .7, r1: 1, color: 0xe8fbff, size: 11 });
  } },
  // 金の鎖
  chain: { glow: '#ffcf4a', build(c) {
    const n = 30; around(c, new TorusGeometry(.05, .014, 16, 40), metal(GOLD, .11), n, .8, { orient: (o, a, i) => { o.rotation.set(0, 0, a + Math.PI / 2); if (i % 2) o.rotateX(Math.PI / 2); }, scale: () => [1.65, 1, 1] });
  } },
  // 惑星の環 (氷と岩の粒・小さな月)
  planet: { glow: '#e8c98a', build(c) {
    const rock = new IcosahedronGeometry(1, 0); const rm = new MeshStandardMaterial({ roughness: .85, flatShading: true });
    const bands = [[.73, .82, 420, .22], [.865, .95, 480, .14], [.83, .855, 60, .18]]; const col = new Color();
    const grp = new Group(); grp.rotation.x = .32; c.g.add(grp);
    bands.forEach(([r0, r1, n, sp]) => { const im = new InstancedMesh(rock, rm, n); const g = new Group(); g.add(im); grp.add(g);
      for (let i = 0; i < n; i++) { const a = rnd(0, TAU); const r = rnd(r0, r1); o3.position.copy(at(a, r, rnd(-.012, .012))); o3.rotation.set(rnd(0, 3), rnd(0, 3), rnd(0, 3)); const s = rnd(.003, .01) * (Math.random() < .06 ? 2 : 1); o3.scale.set(s, s * rnd(.6, 1), s); o3.updateMatrix(); im.setMatrixAt(i, o3.matrix); col.setHSL(rnd(.07, .11), rnd(.2, .5), rnd(.35, .7)); im.setColorAt(i, col); }
      c.upd.push((t) => { g.rotation.z = t * sp; }); });
    const crat = noiseTex(128, (x, y) => { let v = 150 + 60 * fbm(x * 6, y * 6); for (let k = 0; k < 7; k++) { const cx = (Math.sin(k * 12.9) * .5 + .5); const cy = (Math.sin(k * 7.3 + 1) * .5 + .5); const d = Math.hypot(x - cx, y - cy); if (d < .09) v -= 60 * (1 - d / .09); } return [v, v, v]; }, { srgb: false });
    const moon = new Mesh(new SphereGeometry(.07, 32, 24), new MeshStandardMaterial({ color: 0xd9d4cc, roughness: .9, bumpMap: crat, bumpScale: 2 })); grp.add(moon);
    c.upd.push((t) => { const a = t * .5; moon.position.set(Math.cos(a) * .93, Math.sin(a) * .93, Math.sin(a * 1.3) * .08); moon.rotation.y = t * .3; });
  } },
  // 銅鏡 (青銅の浮き彫りと緑青)
  mirror: { glow: '#7fd8b8', build(c) {
    const S = 256; const R2 = .95; const pol = (x, y) => { const X = (x - .5) * 2 * R2; const Y = (.5 - y) * 2 * R2; return [Math.hypot(X, Y), Math.atan2(Y, X)]; };
    const height = (r, a) => { if (r > .905) return .9; if (r > .845) { const tri = Math.abs(((a / TAU) * 64) % 1 - .5) * 2; return (r - .845) / .06 < tri ? .75 : .35; } if (r > .79) { const d = Math.hypot(r - .8175, ((((a / TAU) * 40) % 1) - .5) * TAU * .8175 / 40); return d < .018 ? .9 - d * 20 : .3; } const k = Math.abs(Math.cos((a * 8) / 2)); return r > .72 + .05 * k ? .55 : .35; };
    const bump = noiseTex(S, (x, y) => { const [r, a] = pol(x, y); const v = Math.round(255 * height(r, a)); return [v, v, v]; }, { srgb: false });
    const pat = (x, y) => { const [r, a] = pol(x, y); return (height(r, a) < .4 ? .3 : 0) + fbm(x * 9, y * 9) * .5; }; // 緑青は彫りのくぼみにたまる
    const map = noiseTex(S, (x, y) => { const p = pat(x, y); const k = fbm(x * 30, y * 30) * .25; return p > .62 ? [60 + 50 * p, 140 + 50 * p, 118 + 30 * p] : [214 - 40 * k, 156 - 40 * k, 92 - 30 * k]; });
    const mr = noiseTex(S, (x, y) => { const p = pat(x, y); return p > .62 ? [0, 220, 0] : [0, 70 + fbm(x * 40, y * 40) * 60, 255]; }, { srgb: false });
    [bump, map, mr].forEach((t) => tileUV(t, R2));
    c.g.add(new Mesh(annulus(.7, .95, .07, .02), new MeshPhysicalMaterial({ map, bumpMap: bump, bumpScale: 4, metalness: 1, metalnessMap: mr, roughness: 1, roughnessMap: mr })));
  } },
  // 磨いた木の輪 (年輪) と金の象嵌
  wood: { glow: '#d9a066', build(c) {
    const R2 = .93; const map = noiseTex(256, (x, y) => { const X = (x - .5) * 2 * R2; const Y = (.5 - y) * 2 * R2; const r = Math.hypot(X, Y) + .03 * fbm(X * 4, Y * 4); const ring = .5 + .5 * Math.sin(r * 140 + fbm(X * 9, Y * 9) * 3); const k = .55 + .45 * ring; return [Math.round(120 * k + 20), Math.round(70 * k + 12), Math.round(38 * k + 8)]; });
    tileUV(map, R2); c.g.add(new Mesh(annulus(.71, .93, .1, .03), new MeshPhysicalMaterial({ map, roughness: .45, clearcoat: 1, clearcoatRoughness: .05 })));
    band(c, .82, .006, metal(GOLD, .12), .081);
  } },
  // 雷をまとう鋼の輪
  thunder: { glow: '#7aa8ff', build(c) {
    const ring = metal(lin(.3, .31, .34), .22, { emissive: 0x6a9aff, emissiveIntensity: 0 }); band(c, .8, .036, ring);
    const MAXP = 40; const mk = (w, color, op) => { const geo = new BufferGeometry(); geo.setAttribute('position', new BufferAttribute(new Float32Array(MAXP * 6 * 3), 3)); const m = new Mesh(geo, new MeshBasicMaterial({ color, transparent: true, opacity: op, blending: AdditiveBlending, depthWrite: false, toneMapped: false })); m.renderOrder = 6; m.frustumCulled = false; c.g.add(m); return { geo, m, w }; };
    const bolts = [0, 1, 2].map(() => ({ core: mk(.008, 0xffffff, 1), glow: mk(.04, 0x6aa8ff, .35), life: 0 }));
    const strip = (o, pts) => { const a = o.geo.attributes.position.array; let k = 0; for (let i = 0; i < pts.length - 1; i++) { const [x0, y0] = pts[i]; const [x1, y1] = pts[i + 1]; const dx = x1 - x0; const dy = y1 - y0; const L = Math.hypot(dx, dy) || 1; const nx = (-dy / L) * o.w; const ny = (dx / L) * o.w; a.set([x0 - nx, y0 - ny, .06, x0 + nx, y0 + ny, .06, x1 + nx, y1 + ny, .06, x0 - nx, y0 - ny, .06, x1 + nx, y1 + ny, .06, x1 - nx, y1 - ny, .06], k); k += 18; } o.geo.setDrawRange(0, k / 3); o.geo.attributes.position.needsUpdate = true; };
    const spawn = (b) => { const a0 = rnd(0, TAU); const span = rnd(.4, 1.1); const pts = []; const n = 14; for (let i = 0; i <= n; i++) { const q = a0 + (span * i) / n; const r = .8 + (i === 0 || i === n ? 0 : rnd(-.03, .16)); pts.push([Math.cos(q) * r, Math.sin(q) * r]); } strip(b.core, pts); strip(b.glow, pts); b.life = rnd(.08, .2); };
    c.upd.push((t, dt) => { let lit = 0; bolts.forEach((b) => { b.life -= dt; if (b.life <= 0) { if (Math.random() < .5) spawn(b); else { b.life = rnd(.05, .25); b.core.geo.setDrawRange(0, 0); b.glow.geo.setDrawRange(0, 0); } } else lit++; }); ring.emissiveIntensity = lit * .12; });
    sparkles(c, 10, { r0: .78, r1: .95, color: 0xbad4ff, size: 9 });
  } },
  // 蝶 (モルフォ蝶など、構造色の羽)
  butterfly: { glow: '#4fb0ff', build(c) {
    band(c, .8, .01, metal(SILVER, .12));
    const wing = new Shape(); wing.moveTo(0, 0); wing.bezierCurveTo(.15, .12, .55, .5, .78, .42); wing.bezierCurveTo(.9, .2, .62, .06, .5, 0); wing.bezierCurveTo(.66, -.12, .6, -.42, .36, -.48); wing.bezierCurveTo(.18, -.42, .06, -.2, 0, 0);
    const wg = fitUV(new ShapeGeometry(wing, 24));
    const tex = (c1, c2, edge) => canvasTex(256, 256, (g) => { const gr = g.createRadialGradient(40, 128, 10, 60, 128, 230); gr.addColorStop(0, c1); gr.addColorStop(.6, c2); gr.addColorStop(.85, edge); gr.addColorStop(1, edge); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 2; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(0, 128); g.quadraticCurveTo(110, 128 - (i - 3) * 30, 250, 128 - (i - 3) * 70); g.stroke(); } g.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(200 + Math.cos(i) * 30, 40 + i * 22, 4, 0, TAU); g.fill(); } });
    const kinds = [[ '#9ff0ff', '#1a5cff', '#06123a' ], [ '#ffd27a', '#ff7a12', '#1a0a00' ], [ '#e6ffb0', '#28c27a', '#062a18' ]];
    const flies = kinds.map(([a, b, e], i) => { const m = new MeshPhysicalMaterial({ map: tex(a, b, e), side: DoubleSide, roughness: .35, metalness: .15, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 300, iridescenceThicknessMaximum: 700 });
      const f = new Group(); const L = new Mesh(wg, m); const Rw = new Mesh(wg, m); Rw.scale.x = -1; const lp = new Group(); lp.add(L); const rp = new Group(); rp.add(Rw); f.add(lp, rp);
      const body = new Mesh(new CapsuleGeometry(.03, .22, 6, 12), new MeshStandardMaterial({ color: 0x1a1410, roughness: .6 })); body.rotation.z = 0; f.add(body);
      f.scale.setScalar(.3); c.g.add(f); return { f, lp, rp, a: (i / 3) * TAU + .3, sp: rnd(.18, .28), ph: rnd(0, TAU) }; });
    c.upd.push((t) => { flies.forEach((b) => { const a = b.a + t * b.sp; const flap = Math.sin(t * 11 + b.ph) * .95; b.lp.rotation.y = flap; b.rp.rotation.y = -flap; b.f.position.copy(at(a, .86 + Math.sin(t * 2 + b.ph) * .03, .1)); b.f.rotation.set(.35, 0, a); }); });
  } },
  // 紅葉の輪
  maple: { glow: '#ff7a3a', build(c) {
    const { geo: lg, tex } = mapleLeaf();
    const mats = [0xffffff, 0xffb0a0, 0xffe08a, 0xff8a6a].map((col) => new MeshPhysicalMaterial({ map: tex, color: col, roughness: .55, sheen: .4, sheenColor: 0xffc080, side: DoubleSide }));
    for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; const m = new Mesh(lg, mats[i % 4]); m.position.copy(at(a, .8 + (i % 2) * .03, (i % 3) * .015)); m.rotation.set(rnd(-.4, .4), rnd(-.4, .4), a - Math.PI / 2 + (i % 2 ? .5 : -.4)); m.scale.setScalar(.14 + (i % 3) * .02); c.g.add(m); }
    drifters(c, lg, mats[0], 4, { size: [.09, .12], r0: .85, r1: 1 });
  } },
};
export const RING_KEYS = Object.keys(RINGS);
export const ringGlow = (k) => RINGS[k]?.glow;

export function buildRing(kind) {
  const def = RINGS[kind]; const scene = new Scene(); scene.environment = getEnv(); scene.environmentIntensity = 1.05;
  const cam = new PerspectiveCamera(20, 1, .1, 50); cam.position.z = 5.67;
  const key = new DirectionalLight(0xffffff, 1.5); key.position.set(2, 3, 4); const rim = new DirectionalLight(0xfff0e0, .8); rim.position.set(-3, -2, -1.5);
  scene.add(key, rim, new AmbientLight(0xffffff, .06));
  const g = new Group(); scene.add(g); const gems = [];
  const c = { g, upd: [], sway: .13, gem: (o) => { const m = gemMaterial(o); gems.push(m); return m; } };
  def.build(c);
  const tick = (t, dt, x = 0, y = 0) => { // x, y: 携帯の傾き・指の位置 (-1〜1)
    g.rotation.x = Math.sin(t * .6) * c.sway + y * .42; g.rotation.y = Math.cos(t * .5) * c.sway + x * .5;
    scene.environmentRotation.y = t * .35 + x * 1.3; scene.environmentRotation.x = y * .5; key.position.set(Math.cos(t * .4) * 3 + x * 2.5, 3 - y * 2, 4); // 映り込みがゆっくり流れて、傾けると光沢がきらっと動く
    gems.forEach((m) => { m.uniforms.rot.value = t * .35 + x * 1.3; });
    c.upd.forEach((f) => f(t, dt));
  };
  return { scene, cam, tick };
}
