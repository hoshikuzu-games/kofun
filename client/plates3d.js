// ネームプレート (3D)。名前の後ろに、面取りした本物の板 (金・大理石・漆・翡翠など) を置く
import {
  Scene, OrthographicCamera, Group, Mesh, ExtrudeGeometry, TubeGeometry, CurvePath, LineCurve3, QuadraticBezierCurve3, Vector3, Color, Path,
  MeshPhysicalMaterial, MeshBasicMaterial, DirectionalLight, AmbientLight, AdditiveBlending, RepeatWrapping,
} from 'three';
import { TAU, rnd, tilt as TL, getEnv, canvasTex, noiseTex, fbm, vnoise, brushed, gemMaterial, roundRect } from './core3d.js';

const lin = (r, g, b) => new Color().setRGB(r, g, b);
// 板の表面の絵 (大きさに関係なく使えるよう、くり返しの模様にする)
const cache = {};
const tex = (k, make) => cache[k] || (cache[k] = make());
const T = {
  granite: () => tex('granite', () => noiseTex(256, (x, y) => { const n = fbm(x * 16, y * 16, 4); const sp = vnoise(x * 160, y * 160); const v = 80 + 60 * n + (sp > .82 ? 70 : sp < .12 ? -40 : 0); return [v * .92, v, v * .95]; }, { repeat: true })),
  marble: () => tex('marble', () => noiseTex(256, (x, y) => { const n = fbm(x * 3, y * 3); const v = Math.abs(Math.sin((x * 3 + y * 1.5 + n * 4) * 3.2)); const vein = Math.pow(1 - v, 14); const base = 238 - 18 * fbm(x * 8, y * 8);
    const gold = Math.pow(1 - Math.abs(Math.sin((x * 2 - y * 2.5 + n * 3) * 2.1)), 40); return [base - vein * 120 + gold * 10, base - vein * 118 - gold * 30, base - vein * 112 - gold * 120]; }, { repeat: true })),
  marbleRough: () => tex('marbleR', () => noiseTex(256, (x, y) => { const n = fbm(x * 3, y * 3); const gold = Math.pow(1 - Math.abs(Math.sin((x * 2 - y * 2.5 + n * 3) * 2.1)), 40); return [0, gold > .3 ? 60 : 30, gold > .3 ? 255 : 0]; }, { repeat: true, srgb: false })),
  walnut: () => tex('walnut', () => noiseTex(256, (x, y) => { const n = fbm(x * 2, y * 10); const r = .5 + .5 * Math.sin((y * 18 + n * 6 + Math.sin(x * 4) * .6) * 3.14); const k = .5 + .5 * r; const pore = vnoise(x * 200, y * 30) > .8 ? .8 : 1;
    return [(90 * k + 30) * pore, (52 * k + 18) * pore, (30 * k + 10) * pore]; }, { repeat: true })),
  jade: () => tex('jade', () => noiseTex(256, (x, y) => { const n = fbm(x * 5, y * 5); const v = fbm(x * 2 + n * 2, y * 2 - n); const k = Math.pow(Math.abs(Math.sin(v * 9)), 6); return [40 + 60 * n + 90 * k, 120 + 70 * n + 70 * k, 75 + 40 * n + 60 * k]; }, { repeat: true })),
  lapis: () => tex('lapis', () => noiseTex(256, (x, y) => { const n = fbm(x * 6, y * 6); const g = vnoise(x * 140, y * 140); const py = g > .9 ? (g - .9) * 10 : 0; const cal = Math.pow(Math.max(0, fbm(x * 4 + 9, y * 4) - .55) * 3, 2);
    return [20 + 30 * n + 230 * py + 120 * cal, 40 + 40 * n + 190 * py + 120 * cal, 120 + 80 * n + 60 * py + 120 * cal]; }, { repeat: true })),
  lapisMR: () => tex('lapisMR', () => noiseTex(256, (x, y) => { const g = vnoise(x * 140, y * 140); return g > .9 ? [0, 60, 255] : [0, 90, 0]; }, { repeat: true, srgb: false })),
  carbon: () => tex('carbon', () => canvasTex(64, 64, (g) => { g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, 64, 64); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const h = (x + y) % 2; const gr = h ? g.createLinearGradient(x * 16, 0, x * 16 + 16, 0) : g.createLinearGradient(0, y * 16, 0, y * 16 + 16);
    gr.addColorStop(0, '#15171b'); gr.addColorStop(.5, '#3a3f48'); gr.addColorStop(1, '#15171b'); g.fillStyle = gr; g.fillRect(x * 16 + .5, y * 16 + .5, 15, 15); } }, { repeat: true })),
  enamel: () => tex('enamel', () => canvasTex(512, 64, (g) => { const gr = g.createLinearGradient(0, 0, 512, 0); gr.addColorStop(0, '#ff8a1e'); gr.addColorStop(.45, '#f43f6e'); gr.addColorStop(1, '#6d28d9'); g.fillStyle = gr; g.fillRect(0, 0, 512, 64);
    const sun = g.createRadialGradient(440, 70, 4, 440, 70, 60); sun.addColorStop(0, 'rgba(255,236,150,1)'); sun.addColorStop(.4, 'rgba(255,200,90,.7)'); sun.addColorStop(1, 'rgba(255,200,90,0)'); g.fillStyle = sun; g.fillRect(0, 0, 512, 64); })),
  wires: () => tex('wires', () => canvasTex(512, 64, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 512, 64); g.strokeStyle = '#fff'; g.lineWidth = 2.4; for (let i = 0; i < 5; i++) { g.beginPath(); for (let x = 0; x <= 512; x += 8) g.lineTo(x, 14 + i * 10 + Math.sin(x / 40 + i) * 4); g.stroke(); }
    g.beginPath(); g.arc(440, 70, 30, Math.PI, TAU); g.stroke(); }, { srgb: false })),
  makie: () => tex('makie', () => canvasTex(256, 64, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 256, 64); g.strokeStyle = '#fff'; g.lineWidth = 1.6; // 青海波 (波の模様)
    for (let row = 0; row < 5; row++) for (let i = -1; i < 18; i++) { const cx = i * 16 + (row % 2) * 8; const cy = row * 14 + 6; for (let r = 4; r <= 10; r += 3) { g.beginPath(); g.arc(cx, cy, r, Math.PI, TAU); g.stroke(); } } }, { repeat: true, srgb: false })),
  blossom: () => tex('blossom', () => canvasTex(256, 64, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#fff';
    [[28, 40, 9], [92, 18, 6], [150, 44, 8], [214, 22, 7], [60, 12, 4], [184, 56, 4]].forEach(([x, y, r]) => { for (let k = 0; k < 5; k++) { const a = (k * TAU) / 5; g.beginPath(); g.ellipse(x + Math.cos(a) * r * .7, y + Math.sin(a) * r * .7, r * .55, r * .38, a, 0, TAU); g.fill(); } }); }, { repeat: true, srgb: false })),
};
const rep = (t, w, h, k = 1) => { const c = t.clone(); c.wrapS = c.wrapT = RepeatWrapping; c.repeat.set((w / h) * k * .35, k * .35); c.needsUpdate = true; return c; };
const fit = (t) => { const c = t.clone(); c.repeat.set(1, 1); c.needsUpdate = true; return c; };
const metalM = (col, rough = .18, extra = {}) => new MeshPhysicalMaterial({ color: col, metalness: 1, roughness: rough, roughnessMap: brushed(), ...extra });
const GOLD = lin(1, .71, .29); const SILVER = lin(.95, .94, .92); const BRONZE = lin(.74, .46, .22); const COPPER = lin(.95, .55, .42);

// キーごとの板: face (表面), rim (縁の金具), text (文字の雰囲気は CSS 側)
const PLATES = {
  kofun: { r: .22, face: (w, h) => new MeshPhysicalMaterial({ map: rep(T.granite(), w, h), color: 0x9fb3a6, roughness: .55, clearcoat: .6, clearcoatRoughness: .25, bumpMap: rep(T.granite(), w, h), bumpScale: .6 }), rim: () => metalM(BRONZE, .3) },
  sunset: { r: .5, face: () => new MeshPhysicalMaterial({ map: fit(T.enamel()), roughness: .25, clearcoat: 1, clearcoatRoughness: .02, metalnessMap: fit(T.wires()), metalness: 1, color: 0xffffff }), rim: () => metalM(GOLD, .12) },
  ocean: { r: .5, gem: { tint: 0x2f86ff, ior: 1.5, disp: .02, absorb: .9, boost: 1.15 }, rim: () => metalM(SILVER, .1) },
  night: { r: .5, face: (w, h) => new MeshPhysicalMaterial({ map: rep(T.lapis(), w, h), metalnessMap: rep(T.lapisMR(), w, h), roughnessMap: rep(T.lapisMR(), w, h), metalness: 1, roughness: 1, clearcoat: 1, clearcoatRoughness: .03 }), rim: () => metalM(GOLD, .14) },
  sakura: { r: .5, face: (w, h) => new MeshPhysicalMaterial({ color: 0xffc6d8, roughness: .2, clearcoat: 1, clearcoatRoughness: .02, iridescence: 1, iridescenceIOR: 1.4, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 700, sheen: .6, sheenColor: 0xffffff, emissive: 0x2a0812, emissiveMap: null, map: null, metalnessMap: rep(T.blossom(), w, h, 2), metalness: .9 }), rim: () => metalM(lin(.95, .6, .5), .14) },
  gold: { r: .18, face: () => metalM(GOLD, .16), rim: () => metalM(GOLD, .05) },
  silver: { r: .18, face: () => metalM(SILVER, .2), rim: () => metalM(SILVER, .05) },
  marble: { r: .14, face: (w, h) => new MeshPhysicalMaterial({ map: rep(T.marble(), w, h, .6), metalnessMap: rep(T.marbleRough(), w, h, .6), metalness: 1, roughness: .2, clearcoat: 1, clearcoatRoughness: .04 }), rim: () => metalM(GOLD, .12) },
  lacquer: { r: .3, face: (w, h) => new MeshPhysicalMaterial({ color: 0x0c0606, roughness: .3, clearcoat: 1, clearcoatRoughness: .01, metalnessMap: rep(T.makie(), w, h, 1.6), metalness: 1, roughnessMap: rep(T.makie(), w, h, 1.6), sheen: 0 }), makie: true, rim: () => new MeshPhysicalMaterial({ color: 0x8a0d0d, roughness: .25, clearcoat: 1, clearcoatRoughness: .02 }) },
  wood: { r: .2, face: (w, h) => new MeshPhysicalMaterial({ map: rep(T.walnut(), w, h, .8), roughness: .5, clearcoat: 1, clearcoatRoughness: .06 }), rim: () => metalM(BRONZE, .25) },
  neon: { r: .5, face: () => new MeshPhysicalMaterial({ color: 0x07070c, roughness: .15, metalness: .3, clearcoat: 1, clearcoatRoughness: .02 }), neon: true },
  hisui: { r: .5, face: (w, h) => new MeshPhysicalMaterial({ map: rep(T.jade(), w, h, .8), roughness: .15, clearcoat: 1, clearcoatRoughness: .04, sheen: .5, sheenColor: 0xa8ffd0, emissive: 0x0a3a20, emissiveIntensity: .5 }), rim: () => metalM(GOLD, .12) },
  crystal: { r: .3, gem: { tint: 0xeef6ff, ior: 1.9, disp: .05, boost: 1.25 }, rim: () => metalM(SILVER, .06) },
  carbon: { r: .3, face: (w, h) => new MeshPhysicalMaterial({ map: rep(T.carbon(), w, h, 3), roughness: .35, metalness: .4, clearcoat: 1, clearcoatRoughness: .02, anisotropy: .6 }), rim: () => metalM(lin(.6, .6, .62), .2) },
  copper: { r: .22, face: () => metalM(COPPER, .22), rim: () => metalM(COPPER, .08) },
};
export const PLATE_KEYS = Object.keys(PLATES);

// 角の丸い四角に沿った輪の道 (ネオン管・縁の金具に使う)
function rectPath(w, h, r, z) {
  const p = new CurvePath(); const x0 = -w / 2; const y0 = -h / 2; const v = (x, y) => new Vector3(x, y, z);
  p.add(new LineCurve3(v(x0 + r, y0), v(x0 + w - r, y0))); p.add(new QuadraticBezierCurve3(v(x0 + w - r, y0), v(x0 + w, y0), v(x0 + w, y0 + r)));
  p.add(new LineCurve3(v(x0 + w, y0 + r), v(x0 + w, y0 + h - r))); p.add(new QuadraticBezierCurve3(v(x0 + w, y0 + h - r), v(x0 + w, y0 + h), v(x0 + w - r, y0 + h)));
  p.add(new LineCurve3(v(x0 + w - r, y0 + h), v(x0 + r, y0 + h))); p.add(new QuadraticBezierCurve3(v(x0 + r, y0 + h), v(x0, y0 + h), v(x0, y0 + h - r)));
  p.add(new LineCurve3(v(x0, y0 + h - r), v(x0, y0 + r))); p.add(new QuadraticBezierCurve3(v(x0, y0 + r), v(x0, y0), v(x0 + r, y0)));
  return p;
}

// w, h: 板の大きさ (CSS ピクセル)。pad: 影や縁のための余白
export function buildPlate(kind, w, h, pad) {
  const def = PLATES[kind]; const scene = new Scene(); scene.environment = getEnv(); scene.environmentIntensity = 1.1;
  const W = w + pad * 2; const H = h + pad * 2;
  const cam = new OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -200, 200); cam.position.z = 100;
  const key = new DirectionalLight(0xffffff, 1.3); key.position.set(-1, 2, 3); scene.add(key, new AmbientLight(0xffffff, .08));
  const g = new Group(); scene.add(g); const gems = [];
  const r = Math.min(h / 2, h * def.r * 2); const depth = Math.max(3, h * .12); const bevel = Math.max(1.6, h * .09);
  const iw = w - bevel * 2; const ih = h - bevel * 2;
  const shape = roundRect(iw, ih, Math.max(0, r - bevel));
  const geo = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 16 });
  // UV を板の大きさで 0..1 に (絵の向きをそろえる)
  { const p = geo.attributes.position; const uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / w, (p.getY(i) + h / 2) / h); }
  geo.translate(0, 0, -depth);
  let face;
  if (def.gem) { face = gemMaterial(def.gem); gems.push(face); } else face = def.face(w, h);
  g.add(new Mesh(geo, face));
  if (def.rim) { // 縁の金具 (細い管を板のふちに沿わせる)
    const rt = Math.max(1, h * .055); const rim = new Mesh(new TubeGeometry(rectPath(w - rt * 1.2, h - rt * 1.2, Math.max(rt, r - rt * .6), bevel * .7), 160, rt, 8, true), def.rim()); g.add(rim);
  }
  let neon = null;
  if (def.neon) {
    const path = rectPath(w - h * .28, h - h * .28, Math.max(1, r - h * .14), bevel + 1.2); const tw = Math.max(.9, h * .04);
    const core = new Mesh(new TubeGeometry(path, 200, tw, 6, true), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); g.add(core);
    const glowM = new MeshBasicMaterial({ color: 0xff3df0, transparent: true, opacity: .45, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    const glow = new Mesh(new TubeGeometry(path, 200, tw * 3.2, 8, true), glowM); g.add(glow);
    const glow2M = glowM.clone(); glow2M.opacity = .14; g.add(new Mesh(new TubeGeometry(path, 200, tw * 7, 8, true), glow2M));
    neon = { core, glowM, glow2M };
  }
  // 板の下の影 (やわらかい黒い板をずらして置く)
  const shM = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .22, depthWrite: false });
  const sh = new Mesh(new ExtrudeGeometry(roundRect(w * .98, h * .9, r), { depth: 0, bevelEnabled: false, curveSegments: 12 }), shM); sh.position.set(0, -pad * .45, -depth - bevel * 2 - 2); scene.add(sh);
  const tilt = Math.min(.5, 22 / w); // 横長の板ほど小さく傾ける (はみ出さないように)
  const ph = rnd(0, TAU);
  const tick = (t) => {
    g.rotation.y = Math.sin(t * .5 + ph) * tilt * .6 + TL.x * tilt * 1.1; g.rotation.x = -.14 + Math.cos(t * .4 + ph) * .06 + TL.y * .16;
    key.position.set(Math.cos(t * .35 + ph) * 3 + TL.x * 3, 2 - TL.y * 1.5, 3); scene.environmentRotation.y = t * .3 + ph + TL.x * 1.4; scene.environmentRotation.x = TL.y * .45; // 光が板の上をゆっくり流れ、携帯を傾けると映り込みが動く
    gems.forEach((m) => { m.uniforms.rot.value = t * .3 + ph + TL.x * 1.4; });
    if (neon) { const hue = (.85 + .12 * Math.sin(t * .4)) % 1; neon.glowM.color.setHSL(hue, 1, .55); neon.glow2M.color.setHSL(hue, 1, .55); neon.core.material.color.setHSL(hue, .6, .85); }
  };
  return { scene, cam, tick };
}
