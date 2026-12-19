// プロフィール上部の背景エフェクト (3D)。背景はシェーダーで描いた「景色」、手前に立体の粒 (雪・花びら・泡など) を重ねる
import {
  Scene, PerspectiveCamera, Mesh, Points, BufferGeometry, BufferAttribute, InstancedMesh, Object3D, Color, PlaneGeometry, SphereGeometry, ShaderMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, AdditiveBlending, DoubleSide, DirectionalLight, HemisphereLight, AmbientLight, MathUtils,
} from 'three';
import { TAU, rnd, DPR, getEnv, canvasTex, bentPetal } from './core3d.js';
import { mapleLeaf } from './rings3d.js';

// ---- 共通の GLSL (ノイズ・星・木のシルエット) ----
const GL = `
uniform float t; uniform float asp; uniform float veil; uniform vec3 flash; varying vec2 vUv;
float S(float a, float b, float x){ x = clamp((x - a) / (b - a), 0., 1.); return x * x * (3. - 2. * x); }
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h2(vec2 p){ float n = h1(p); return vec2(n, h1(p + n)); }
vec3 h3(float p){ vec3 q = fract(vec3(p) * vec3(.1031, .11369, .13787)); q += dot(q, q.yzx + 19.19); return fract(vec3((q.x + q.y) * q.z, (q.x + q.z) * q.y, (q.y + q.z) * q.x)); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p){ float s = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 6; i++){ s += a * n2(p); p = m * p; a *= .5; } return s; }
vec3 starfield(vec2 p, float dens, float tt){ vec2 g = floor(p * dens), f = fract(p * dens) - .5; vec2 o = h2(g) - .5; float d = length(f - o * .8);
  float r = h1(g + 11.3); float br = pow(r, 14.) * 2.6; float tw = .6 + .4 * sin(tt * (1.5 + r * 4.) + r * 40.);
  vec3 c = mix(vec3(.72, .82, 1.), vec3(1., .84, .64), h1(g + 5.1)); return c * br * tw * (exp(-d * d * 1800.) * 1.5 + exp(-d * d * 140.) * .08); }
// 針葉樹の森のシルエット (base: 根元の高さ, hgt: 木の高さ, dens: 横に並ぶ数)
float pines(vec2 p, float base, float hgt, float dens, float seed){
  float x = p.x * dens; float id = floor(x); float lx = fract(x) - .5; float r = h1(vec2(id, seed)); float H = hgt * (.55 + r * .65); float top = base + H;
  float k = clamp((top - p.y) / H, 0., 1.); float w = k * .44 * (1. + .22 * sin(p.y * dens * 30. + r * 9.)) * (.85 + .3 * h1(vec2(id, seed + 3.)));
  float m = S(w + .02, w - .02, abs(lx + (r - .5) * .25)) * step(p.y, top);
  return max(m, S(base + .004, base - .004, p.y)); }
// ぼけた光の玉 (k: 細かさ, blur: ぼけ具合)
vec4 bokeh(vec2 p, float k, float blur, float dens, float seed){
  vec2 g = floor(p * k), f = fract(p * k) - .5; vec2 o = (h2(g + seed) - .5) * .5; float r = .16 + .2 * h1(g + seed + 2.);
  float d = length(f - o); float on = step(1. - dens, h1(g + seed + 9.));
  float b = S(r, r - .03 - blur * .2, d) * on; float rim = S(r - .05, r, d) * b; return vec4(h2(g + seed + 4.), h1(g + seed + 7.), b + rim * .3 * (1. - blur)); }
`;
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy * 2., .9999, 1.); }';

// ---- 景色 (キーごと)。vec4 scene(vec2 uv, vec2 p): p は横を縦横比に合わせた座標 ----
const SCENES = {
  // 天の川と、山の稜線
  stars: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(.012, .016, .05), vec3(.05, .06, .17), uv.y);
  col += vec3(.16, .09, .06) * S(.45, 0., uv.y);
  vec2 q = p - vec2(asp * .5, .55); float ca = cos(.5), sa = sin(.5); q = mat2(ca, -sa, sa, ca) * q;
  float band = exp(-q.y * q.y * 12.); float neb = fb(q * vec2(2.5, 5.) + vec2(t * .004, 0.)); float dust = fb(q * vec2(5., 11.) + 3.1);
  vec3 mw = mix(vec3(.32, .38, .7), vec3(1., .8, .62), S(.4, .8, neb)) * band * neb * 1.1;
  mw *= 1. - S(.42, .72, dust) * band * .92; col += mw * .9;
  col += vec3(.6, .2, .5) * pow(fb(q * 3. + 7.), 3.) * band * .7;
  col += starfield(p + vec2(t * .002, 0.), 55., t) + starfield(p + 3.3, 120., t) * .75 + starfield(p + 7.7, 230., t) * .5 * (.4 + band * 2.);
  float st = fract(t * .12); float id = floor(t * .12);
  vec2 s0 = vec2(asp * (.45 + h1(vec2(id, 1.)) * .55), .97 - h1(vec2(id, 2.)) * .25); vec2 dir = normalize(vec2(-1., -.42));
  vec2 rel = p - (s0 + dir * st * 1.5); float al = dot(rel, -dir); float pr = length(rel + dir * al);
  col += vec3(.9, .95, 1.) * S(.004, 0., pr) * S(.3, 0., al) * step(0., al) * S(0., .04, st) * S(.32, .18, st) * 1.6;
  float r1 = .12 + .12 * fb(vec2(p.x * 2.2, 1.)); float r2 = .04 + .08 * fb(vec2(p.x * 5. + 9., 2.));
  col = mix(col, vec3(.025, .03, .055), S(r1 + .004, r1 - .004, uv.y));
  col = mix(col, vec3(.006, .008, .014), max(S(r2 + .003, r2 - .003, uv.y), pines(p, r2 - .01, .07, 34., 4.)));
  return vec4(col, 1.);
}`,
  // 雪の夜の森 (霧で遠くほど白く)
  snow: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(.5, .6, .78), vec3(.08, .13, .28), pow(uv.y, .8));
  vec2 mp = vec2(asp * .8, .8); float md = length(p - mp); col += vec3(.92, .96, 1.) * (S(.055, .05, md) * .9 + .22 * exp(-md * 7.));
  col += vec3(.7, .8, .95) * fb(p * vec2(2., 5.) + vec2(t * .01, 0.)) * S(.4, 1., uv.y) * .15;
  for (int i = 0; i < 3; i++){ float f = float(i);
    float m = pines(p + vec2(f * 3.7 + t * .002 * (f + 1.), 0.), .3 - f * .12, .2 + f * .14, 15. - f * 4.5, f + 1.) * step(.25, h1(vec2(floor((p.x + f * 3.7 + t * .002 * (f + 1.)) * (15. - f * 4.5)), f + 9.)));
    float snowy = step(.58, n2(p * vec2(130., 210.) + f * 9.)) * .55 + .12;
    vec3 tc = mix(vec3(.07, .11, .17), vec3(.85, .9, .97), snowy);
    tc = mix(tc, col, .55 - f * .22);
    col = mix(col, tc, m);
    col = mix(col, vec3(.6, .68, .82), S(.4, 0., uv.y) * .15 * (1. - f * .3)); }
  col = mix(col, vec3(.82, .88, .96), S(.06, .0, uv.y) * .8);
  return vec4(col, 1.);
}`,
  // 春の空と、ぼけた桜の木
  petals: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(1., .92, .93), vec3(.6, .77, .95), uv.y);
  vec2 sun = vec2(asp * .14, .96); float sd = length(p - sun); col += vec3(1., .95, .85) * (.7 * exp(-sd * 3.5) + .4 * exp(-sd * 14.));
  float canopy = S(.42, .68, fb(p * 2.2 + vec2(0., t * .01)) + (uv.y - .55) * 1.1 + abs(p.x - asp * .5) * .25);
  col = mix(col, vec3(1., .74, .83), canopy * .8);
  for (int i = 0; i < 2; i++){ float f = float(i); vec4 b = bokeh(p + vec2(t * .01 * (f + 1.), 0.), 5. + f * 6., .6 - f * .3, .55, f * 3.);
    col = mix(col, mix(vec3(1., .78, .87), vec3(1., .97, .98), b.z), b.w * (.25 + canopy * .4)); }
  col += vec3(1., .8, .9) * pow(max(0., 1. - length(p - sun) * .9), 3.) * .25;
  return vec4(col, 1.);
}`,
  // 夏の夜の森 (月明かりの筋と霧)
  fireflies: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(.015, .05, .05), vec3(.03, .08, .14), uv.y);
  col += vec3(.45, .65, .75) * pow(max(0., sin((p.x - uv.y * .55) * 8. + fb(vec2(p.x * 3., t * .05)) * 2.)), 10.) * S(0., 1., uv.y) * .12;
  for (int i = 0; i < 3; i++){ float f = float(i); float dens = 3. + f * 2.6; float x = p.x * dens + f * 7.3 + t * .003 * (f + 1.); float id = floor(x); float lx = fract(x) - .5;
    float r = h1(vec2(id, f)); float w = .05 + .09 * r * (1. + f * .3); float m = S(w, w - .03, abs(lx - (r - .5) * .5)) * step(.3, h1(vec2(id, f + 4.)));
    m *= S(0., .25, uv.y + .2) ; vec3 tc = mix(vec3(.06, .13, .13), vec3(.004, .01, .012), f / 2.); col = mix(col, tc, m * (.75 + f * .12));
    col += vec3(.12, .2, .2) * S(.32, 0., abs(uv.y - .2 - f * .08)) * fb(p * 3. + vec2(t * .03, f)) * .35; }
  col = mix(col, vec3(.004, .012, .01), S(.0, -.02, uv.y - .07 - .05 * pow(abs(sin(p.x * 70. + h1(vec2(floor(p.x * 22.), 1.)) * 6.)), 3.) - .03 * fb(vec2(p.x * 8., 0.))));
  col += vec3(.004, .01, .006) * fb(p * 30.);
  return vec4(col, 1.);
}`,
  // 水の中 (水面のゆらめき・光の筋・コースティクス)
  bubbles: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(0., .1, .22), vec3(.05, .46, .62), pow(uv.y, 1.2));
  vec2 cp = p * 4.5; float w1 = fb(cp + vec2(t * .14, t * .05)); float w2 = fb(cp * 1.25 - vec2(t * .1, -t * .08) + 4.);
  float c = pow(clamp(1. - abs(w1 - w2) * 3., 0., 1.), 5.); col += vec3(.55, .92, 1.) * c * S(.25, 1., uv.y) * .16;
  float x = p.x - asp * .62 + (1. - uv.y) * .45; col += vec3(.6, .9, 1.) * pow(n2(vec2(x * 9., t * .15)), 3.) * S(.05, 1., uv.y) * .45;
  col += vec3(.75, .95, 1.) * S(.92, 1., uv.y) * (.35 + .4 * n2(vec2(p.x * 18. + t, t * .7)));
  col += starfield(p + vec2(0., t * .01), 80., t * .3) * vec3(.6, .9, 1.) * .5;
  float sand = .08 + .04 * fb(vec2(p.x * 3., 5.)); col = mix(col, mix(vec3(.08, .22, .28), vec3(.2, .4, .42), c * .6), S(sand + .01, sand - .01, uv.y));
  float kelp = 0.; for (int i = 0; i < 2; i++){ float f = float(i); float xx = p.x * (5. + f * 3.) + sin(uv.y * 6. + t * .8 + f) * .15 * uv.y; float id = floor(xx); float lx = fract(xx) - .5;
    float hgt = .25 + .35 * h1(vec2(id, f + 2.)); kelp = max(kelp, S(.07, .04, abs(lx)) * step(uv.y, hgt) * step(.5, h1(vec2(id, f)))); }
  float rock = .1 + .09 * fb(vec2(p.x * 2.2, 9.)) - .04; col = mix(col, vec3(.02, .1, .14), S(rock + .01, rock - .01, uv.y) * .9);
  return vec4(col, 1.);
}`,
  // オーロラと、湖に映る景色
  aurora: `
vec3 sky(vec2 uv, vec2 p){
  vec3 col = mix(vec3(.01, .02, .05), vec3(.02, .05, .12), uv.y);
  col += starfield(p, 80., t) + starfield(p + 2., 170., t) * .6;
  vec3 au = vec3(0.);
  for (int i = 0; i < 4; i++){ float f = float(i);
    float base = .42 + .1 * f + .09 * sin(p.x * 1.3 + f * 2. + t * .12) + .07 * fb(vec2(p.x * 1.8 + f * 3., t * .05));
    float y = uv.y - base; float cur = S(-.02, .03, y) * exp(-max(y, 0.) * (2.6 + f));
    float rays = pow(.5 + .5 * fb(vec2(p.x * 22. + f * 5. + sin(t * .2 + f) * 1.5, t * .25)), 2.2);
    vec3 c = mix(vec3(.1, 1., .5), vec3(.75, .2, .95), S(.02, .32, y)); au += c * cur * rays * (.55 - f * .09); }
  return col + au * 1.25;
}
vec4 scene(vec2 uv, vec2 p){
  float hz = .2; vec3 col;
  if (uv.y > hz) { col = sky(uv, p); float rg = hz + .02 + .1 * fb(vec2(p.x * 2.5, 3.)); col = mix(col, vec3(.02, .03, .05), S(rg + .004, rg - .004, uv.y));
    col = mix(col, vec3(.25, .3, .38), S(rg + .004, rg - .004, uv.y) * S(rg - .05, rg, uv.y) * step(.6, fb(vec2(p.x * 9., uv.y * 30.))) * .35); }
  else { vec2 ruv = vec2(uv.x, 2. * hz - uv.y + .006 * sin(uv.y * 160. + t * 2.) ); vec2 rp = vec2(ruv.x * asp, ruv.y); col = sky(ruv, rp) * .45; float rg = hz + .02 + .1 * fb(vec2(rp.x * 2.5, 3.));
    col = mix(col, vec3(.01, .015, .025), S(rg + .004, rg - .004, ruv.y)); col *= .7 + .3 * n2(vec2(p.x * 3., uv.y * 90. + t)); }
  col = mix(col, vec3(.005, .008, .012), pines(p, hz - .005, .06, 40., 2.) * step(hz - .01, uv.y));
  return vec4(col, 1.);
}`,
  // 雨の夜、窓ガラス越しの街の光 (しずくがレンズのように景色を映す)
  rain: `
float Saw(float b, float x){ return S(0., b, x) * S(1., b, x); }
vec2 layer(vec2 uv, float tt){
  vec2 UV = uv; uv.y += tt * .75; vec2 a = vec2(6., 1.); vec2 grid = a * 2.; vec2 id = floor(uv * grid); uv.y += h1(vec2(id.x, 3.)); id = floor(uv * grid);
  vec3 n = h3(id.x * 35.2 + id.y * 2376.1); vec2 st = fract(uv * grid) - vec2(.5, 0.); float x = n.x - .5; float y = UV.y * 20.;
  x += sin(y + sin(y)) * (.5 - abs(x)) * (n.z - .5); x *= .7; float ti = fract(tt + n.z); y = (Saw(.85, ti) - .5) * .9 + .5;
  float d = length((st - vec2(x, y)) * a.yx); float main = S(.4, 0., d); float r = sqrt(S(1., y, st.y)); float cd = abs(st.x - x);
  float trail = S(.23 * r, .15 * r * r, cd); float front = S(-.02, .02, st.y - y); trail *= front * r * r;
  float yy = fract(UV.y * 10.) + (st.y - .5); float dd = length(st - vec2(x, yy)); float drop = S(.3, 0., dd);
  return vec2(main + drop * r * front, trail); }
float statics(vec2 uv, float tt){ uv *= 40.; vec2 id = floor(uv); uv = fract(uv) - .5; vec3 n = h3(id.x * 107.45 + id.y * 3543.654); vec2 q = (n.xy - .5) * .7;
  return S(.3, 0., length(uv - q)) * fract(n.z * 10.) * Saw(.025, fract(tt + n.z)); }
vec2 drops(vec2 uv, float tt){ float s = statics(uv, tt); vec2 m1 = layer(uv, tt); vec2 m2 = layer(uv * 1.85, tt); float c = s + m1.x + m2.x; return vec2(S(.3, 1., c), max(m1.y, m2.y)); }
vec3 city(vec2 p, float blur){
  vec3 col = mix(vec3(.04, .03, .07), vec3(.1, .06, .14), p.y); col += vec3(.25, .12, .08) * S(.5, 0., p.y);
  for (int i = 0; i < 3; i++){ float f = float(i); vec4 b = bokeh(p + vec2(f * 1.7, f * .3), 3. + f * 2.5, blur, .45, f * 5.);
    vec3 lc = mix(mix(vec3(1., .62, .25), vec3(.4, .65, 1.), step(.6, b.x)), vec3(1., .3, .45), step(.85, b.y));
    col += lc * b.w * (.55 - f * .12) * (.6 + .4 * S(.9, .2, p.y)); }
  col += vec3(1., .5, .2) * exp(-abs(p.y - .18) * 18.) * .2;
  return col; }
vec4 scene(vec2 uv, vec2 p){
  vec2 q = vec2(p.x, uv.y) * .55; float tt = t * .2;
  vec2 c = drops(q, tt); vec2 e = vec2(.003, 0.); float cx = drops(q + e, tt).x; float cy = drops(q + e.yx, tt).x; vec2 n = vec2(cx - c.x, cy - c.x);
  float focus = mix(1. - c.y, 0., S(.1, .2, c.x));
  vec3 col = city(p + n * 1.4, focus);
  col *= 1. - S(.05, .25, c.x) * S(.9, .3, c.x) * .35; // しずくのふちは暗く
  col += vec3(.9, .95, 1.) * S(.6, 1., c.x) * clamp(-n.x - n.y, 0., .08) * 4.;
  return vec4(col, 1.);
}`,
  // 花火の夜の街 (花火は手前の粒で描く。背景は街並みと、花火に照らされる水面)
  fireworks: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(.02, .02, .06), vec3(.03, .04, .12), uv.y) + flash * .18 * uv.y + vec3(.22, .12, .08) * exp(-(uv.y - .16) * 7.) * step(.16, uv.y);
  col += starfield(p, 70., t) * .5;
  float hz = .16; float x = p.x * 14.; float id = floor(x); float hgt = hz + .04 + .16 * pow(h1(vec2(id, 1.)), 2.); float bld = step(uv.y, hgt) * step(hz, uv.y);
  vec2 wg = vec2(fract(x) * 5., uv.y * 90.); float win = step(.35, fract(wg.x)) * step(.4, fract(wg.y)) * step(.8, h1(floor(wg) + id * 7.)) * step(hz + .01, uv.y) * step(uv.y, hgt - .01);
  col = mix(col, vec3(.015, .018, .03) + flash * .05, bld); col += vec3(1., .78, .45) * win * .55;
  float tower = step(abs(p.x - asp * .7), .006 + (.5 - uv.y) * .02) * step(uv.y, .52) * step(hz, uv.y); col = mix(col, vec3(.02, .02, .035), tower); col += vec3(1., .2, .2) * exp(-length(p - vec2(asp * .7, .53)) * 120.) * (.5 + .5 * sin(t * 3.));
  if (uv.y < hz) { float rip = .5 + .5 * sin(uv.y * 220. + n2(vec2(p.x * 9., t)) * 6. + t * 2.); col = mix(vec3(.01, .015, .04), flash * .55, rip * S(0., hz, uv.y)) ; col += vec3(1., .78, .45) * step(.82, rip) * step(.6, h1(vec2(floor(p.x * 70.), 3.))) * .35; }
  return vec4(col, 1.);
}`,
  // 夕暮れの水面と、空にのぼる灯籠
  lanterns: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(1., .55, .25), vec3(.18, .1, .3), S(.15, .9, uv.y)); col = mix(col, vec3(.04, .04, .14), S(.6, 1., uv.y));
  col += vec3(1., .6, .3) * exp(-abs(uv.y - .2) * 9.) * .25 + starfield(p, 70., t) * S(.6, 1., uv.y) * .6;
  float hz = .2; float hill = hz + .03 + .05 * fb(vec2(p.x * 3., 1.)); col = mix(col, vec3(.08, .05, .1), S(hill + .004, hill - .004, uv.y));
  if (uv.y < hz) { float y2 = 2. * hz - uv.y; vec3 rc = mix(vec3(1., .55, .25), vec3(.18, .1, .3), S(.15, .9, y2)); float rip = n2(vec2(p.x * 6., uv.y * 120. - t * 2.));
    col = rc * (.35 + .25 * rip); for (int i = 0; i < 2; i++){ float f = float(i); vec4 b = bokeh(vec2(p.x + f * 2., uv.y * 4.), 4. + f * 3., .5, .4, f + 8.); col += vec3(1., .6, .25) * b.w * .25 * (.5 + rip); } }
  return vec4(col, 1.);
}`,
  // 秋の森 (ぼけた紅葉と木漏れ日)
  maple: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(.35, .12, .05), vec3(.85, .45, .15), uv.y * .8 + fb(p * 2.) * .3);
  col += vec3(1., .85, .55) * pow(max(0., sin((p.x + uv.y * .4) * 7. + fb(vec2(p.x * 2., t * .04)))), 12.) * .22;
  for (int i = 0; i < 3; i++){ float f = float(i); vec4 b = bokeh(p + vec2(t * .006 * (f + 1.), 0.), 3. + f * 4., .7 - f * .25, .6, f * 4.);
    vec3 c = mix(mix(vec3(.85, .15, .05), vec3(1., .55, .1), b.x), vec3(1., .85, .3), step(.8, b.y)); col = mix(col, c, b.w * (.45 - f * .08)); }
  float tr = 0.; for (int i = 0; i < 2; i++){ float f = float(i); float x = p.x * (2. + f * 2.) + f * 3.; float id = floor(x); float lx = fract(x) - .5; float r = h1(vec2(id, f + 7.));
    tr = max(tr, S(.1 + .04 * r, .02 + .03 * r, abs(lx - (r - .5) * .5)) * step(.45, r) * (.5 + f * .4)); }
  col = mix(col, vec3(.16, .07, .04), tr * .8);
  col = mix(col, vec3(.45, .12, .04), S(.12, 0., uv.y) * (.6 + .4 * fb(p * 12.)));
  return vec4(col, 1.);
}`,
  // 夕焼けの雲 (夕日に照らされた縁が光る)
  clouds: `
float dens(vec2 q){ return S(.42, .75, fb(q)); }
vec4 scene(vec2 uv, vec2 p){
  vec2 sun = vec2(asp * .72, .16); float sd = length(p - sun);
  vec3 col = mix(vec3(1., .62, .3), vec3(.95, .42, .45), S(.1, .45, uv.y)); col = mix(col, vec3(.22, .25, .52), S(.4, 1., uv.y));
  col += vec3(1., .85, .55) * (exp(-sd * 5.) * .7 + S(.05, .04, sd) * 1.2);
  for (int i = 0; i < 2; i++){ float f = float(i); vec2 q = p * vec2(1.6, 4.) * (1. + f * .6) + vec2(t * .012 * (f + 1.) + f * 5., f * 2.);
    float d = dens(q) * S(.15, .45, uv.y + f * .1); vec2 toSun = normalize(sun - p) * .08; float d2 = dens(q + toSun * vec2(1.6, 4.));
    float lit = clamp((d - d2) * 3. + .35, 0., 1.); vec3 under = mix(vec3(.35, .2, .38), vec3(.5, .25, .3), 1. - uv.y);
    vec3 cc = mix(under, vec3(1., .72, .45), lit) + vec3(1., .9, .7) * exp(-sd * 4.) * lit * .8; col = mix(col, cc, d * (.85 - f * .2)); }
  col = mix(col, vec3(.08, .05, .08), S(.06, .03, uv.y - .03 * fb(vec2(p.x * 4., 2.))));
  return vec4(col, 1.);
}`,
  // 金色のきらめき (ビロードの暗がりに、ぼけた金の光)
  sparkle: `
vec4 scene(vec2 uv, vec2 p){
  vec3 col = mix(vec3(.03, .015, .02), vec3(.1, .06, .03), uv.y) + vec3(.25, .15, .05) * exp(-length(p - vec2(asp * .5, .4)) * 2.5) * .5;
  for (int i = 0; i < 3; i++){ float f = float(i); vec4 b = bokeh(p + vec2(sin(t * .1 + f) * .1, t * .01 * (f + 1.)), 4. + f * 5., .65 - f * .25, .5, f * 6. + 1.);
    vec3 c = mix(vec3(1., .7, .25), vec3(1., .92, .7), b.x); col += c * b.w * (.28 - f * .05) * (.7 + .3 * sin(t + b.y * 9.)); }
  return vec4(col, 1.);
}`,
};
export const FX_KEYS = Object.keys(SCENES);

function bgMesh(kind, aspect, veil) {
  // 不透明として最初に描く (透明にすると、手前の立体より後に描かれて隠してしまう)。色は自分で α を掛けておく
  const mat = new ShaderMaterial({ transparent: false, depthWrite: false, depthTest: false, toneMapped: false,
    uniforms: { t: { value: 0 }, asp: { value: aspect }, veil: { value: veil }, flash: { value: new Color(0, 0, 0) } },
    vertexShader: VS, fragmentShader: `${GL}\n${SCENES[kind]}\nvoid main(){ vec2 uv = vUv; vec4 c = scene(uv, vec2(uv.x * asp, uv.y)); c.rgb += (h1(gl_FragCoord.xy) - .5) / 255.; float a = c.a * veil; gl_FragColor = vec4(c.rgb * a, a); }` });
  const m = new Mesh(new PlaneGeometry(1, 1), mat); m.frustumCulled = false; m.renderOrder = -10; return m;
}
// 光の粒 (ぼけの丸・星形のきらめき)。手前ほど大きくぼける
function points(scene, N, { color = 0xffffff, additive = true, glint = 0, soft = 1 } = {}) {
  const geo = new BufferGeometry(); const P = new Float32Array(N * 3); const SZ = new Float32Array(N); const PH = new Float32Array(N); const A = new Float32Array(N).fill(1);
  geo.setAttribute('position', new BufferAttribute(P, 3)); geo.setAttribute('size', new BufferAttribute(SZ, 1)); geo.setAttribute('ph', new BufferAttribute(PH, 1)); geo.setAttribute('al', new BufferAttribute(A, 1));
  const mat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : 1, toneMapped: false,
    uniforms: { t: { value: 0 }, px: { value: DPR() }, col: { value: new Color(color) }, glint: { value: glint }, soft: { value: soft } },
    vertexShader: `attribute float size; attribute float ph; attribute float al; uniform float t; uniform float px; varying float vA; varying float vB;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); float z = -mv.z; vB = clamp(abs(z - 8.) / 9., 0., 1.); vA = al * (.6 + .4 * sin(t * (1. + ph * 2.) + ph * 6.28));
        gl_PointSize = size * px * (8. / z) * (1. + vB * .8); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 col; uniform float glint; uniform float soft; varying float vA; varying float vB;
      void main(){ vec2 q = gl_PointCoord - .5; float d = length(q) * 2.; float e = mix(.15, .9, vB) * soft; float disc = 1. - smoothstep(1. - e, 1., d);
        float core = exp(-d * d * 6.); float a = mix(core, disc * (.55 + .45 * smoothstep(.6, 1., d)), vB * soft);
        float g = (1. - smoothstep(0., .07, abs(q.x))) * (1. - smoothstep(0., .5, abs(q.y))) + (1. - smoothstep(0., .07, abs(q.y))) * (1. - smoothstep(0., .5, abs(q.x)));
        a += g * glint * pow(vA, 3.); a *= vA * (1. - vB * .45); gl_FragColor = vec4(col * a, a); }` });
  mat.premultipliedAlpha = true; // 色は α を掛けて出しているので、そのまま重ねる
  const pts = new Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
  return { P, SZ, PH, A, geo, mat, upd() { geo.attributes.position.needsUpdate = true; } };
}
// 雪の結晶 (6本の枝) の絵
let FLAKE = null;
const flakeTex = () => FLAKE || (FLAKE = canvasTex(128, 128, (g) => { g.translate(64, 64); g.strokeStyle = '#fff'; g.lineCap = 'round'; g.shadowColor = 'rgba(200,230,255,.9)'; g.shadowBlur = 4;
  for (let i = 0; i < 6; i++) { g.save(); g.rotate((i * TAU) / 6); g.lineWidth = 4; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -54); g.stroke(); g.lineWidth = 3;
    [[-18, 12], [-32, 10], [-44, 7]].forEach(([y, l]) => { g.beginPath(); g.moveTo(0, y); g.lineTo(l, y - l * .8); g.moveTo(0, y); g.lineTo(-l, y - l * .8); g.stroke(); }); g.restore(); }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 7, 0, TAU); g.fill(); }));

export function buildFx(kind, aspect, { veil = 1 } = {}) {
  const scene = new Scene(); scene.environment = getEnv();
  const cam = new PerspectiveCamera(48, aspect, .1, 80); cam.position.set(0, 0, 8);
  const hh = Math.tan(MathUtils.degToRad(24)) * 8; const hw = hh * aspect;
  const bg = bgMesh(kind, aspect, veil); scene.add(bg); const U = bg.material.uniforms;
  const upd = [(t) => { U.t.value = t; }];
  const o = new Object3D();
  const lights = (sky = 0xffffff, ground = 0x553344, key = 0xffffff, k = 1.4) => { scene.add(new HemisphereLight(sky, ground, .7)); const d = new DirectionalLight(key, k); d.position.set(3, 5, 6); scene.add(d); };
  // 上から下へ落ちる/漂う物を動かす共通の仕組み
  const fall = (N, mk, step) => { const s = Array.from({ length: N }, () => mk(true)); upd.push((t, dt) => s.forEach((p, i) => step(p, i, t, dt, () => Object.assign(p, mk(false))))); return s; };
  if (kind === 'snow') {
    const N = 220; const o2 = points(scene, N, { color: 0xffffff, additive: false, soft: 1.2 });
    const s = fall(N, (init) => ({ x: rnd(-hw * 1.5, hw * 1.5), y: init ? rnd(-hh * 1.3, hh * 1.3) : hh * 1.35, z: rnd(-14, 6.5), vy: rnd(.45, 1.1), ph: rnd(0, TAU) }), (p, i, t, dt, re) => {
      p.y -= p.vy * dt * (1 + (p.z + 14) / 18); p.x += Math.sin(t * .7 + p.ph) * .3 * dt; if (p.y < -hh * 1.35) re(); o2.P.set([p.x, p.y, p.z], i * 3); });
    s.forEach((p, i) => { o2.SZ[i] = rnd(.18, .4) * 24; o2.PH[i] = 0; }); o2.geo.attributes.size.needsUpdate = true; upd.push((t) => { o2.mat.uniforms.t.value = 0; o2.upd(); });
    const fm = new MeshStandardMaterial({ map: flakeTex(), transparent: true, depthWrite: false, side: DoubleSide, emissive: 0xbfdfff, emissiveMap: flakeTex(), emissiveIntensity: .4, roughness: .3, metalness: .1 });
    const F = 7; const im = new InstancedMesh(new PlaneGeometry(1, 1), fm, F); scene.add(im); lights(0xdde8ff, 0x334466);
    const fs = fall(F, (init) => ({ x: rnd(-hw, hw), y: init ? rnd(-hh, hh) : hh * 1.3, z: rnd(1, 5), vy: rnd(.3, .6), r: rnd(0, TAU), w: rnd(-.8, .8), s: rnd(.35, .6) }), (p, i, t, dt, re) => {
      p.y -= p.vy * dt; p.r += p.w * dt; if (p.y < -hh * 1.3) re(); o.position.set(p.x + Math.sin(t * .5 + i) * .3, p.y, p.z); o.rotation.set(Math.sin(t * .8 + i) * .9, Math.cos(t * .6 + i) * .9, p.r); o.scale.setScalar(p.s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    upd.push(() => { im.instanceMatrix.needsUpdate = true; }); void fs;
    upd.push((t) => { cam.position.x = Math.sin(t * .2) * .4; });
  } else if (kind === 'stars' || kind === 'aurora') {
    upd.push((t) => { cam.position.x = Math.sin(t * .1) * .2; });
  } else if (kind === 'fireflies') {
    const N = 40; const o2 = points(scene, N, { color: 0xd6ff6a, glint: 0, soft: .6 });
    const s = Array.from({ length: N }, () => ({ x: rnd(-hw, hw), y: rnd(-hh * .9, hh * .5), z: rnd(-10, 5), ax: rnd(.3, 1.2), ay: rnd(.2, .7), sp: rnd(.2, .6), ph: rnd(0, TAU), bl: rnd(.6, 1.4) }));
    s.forEach((p, i) => { o2.SZ[i] = rnd(2, 4) * 7; o2.PH[i] = Math.random(); }); o2.geo.attributes.size.needsUpdate = true;
    upd.push((t) => { o2.mat.uniforms.t.value = 0; s.forEach((p, i) => { o2.P.set([p.x + Math.sin(t * p.sp + p.ph) * p.ax, p.y + Math.cos(t * p.sp * 1.3 + p.ph) * p.ay, p.z + Math.sin(t * p.sp * .7 + p.ph)], i * 3);
      const b = Math.max(0, Math.sin(t * p.bl + p.ph * 3)); o2.A[i] = .15 + Math.pow(b, 4) * 1.4; }); o2.geo.attributes.al.needsUpdate = true; o2.upd(); });
  } else if (kind === 'petals') {
    lights(0xfff0f4, 0x885566, 0xfff4e8, 1.6);
    const N = 60; const geo = bentPetal(1.2);
    const tex = canvasTex(128, 128, (g) => { const gr = g.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, '#ffffff'); gr.addColorStop(.25, '#ffe4ee'); gr.addColorStop(1, '#ff9ec0'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); g.strokeStyle = 'rgba(220,100,140,.18)'; for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(64, 128); g.quadraticCurveTo(64 + i * 9, 70, 64 + i * 14, 6); g.stroke(); } });
    const mat = new MeshPhysicalMaterial({ map: tex, side: DoubleSide, roughness: .55, sheen: 1, sheenColor: 0xffd6e6, emissive: 0xff9ab8, emissiveMap: tex, emissiveIntensity: .35 });
    const im = new InstancedMesh(geo, mat, N); scene.add(im); const c = new Color();
    for (let i = 0; i < N; i++) { c.setHSL(rnd(.94, 1), rnd(.3, .6), rnd(.85, .95)); im.setColorAt(i, c); }
    fall(N, (init) => ({ x: init ? rnd(-hw * 1.5, hw * 1.5) : rnd(-hw * 1.8, hw * .8), y: init ? rnd(-hh * 1.4, hh * 1.4) : hh * 1.5, z: rnd(-10, 5), vy: rnd(.3, .8), vx: rnd(.15, .5), rx: rnd(0, TAU), ry: rnd(0, TAU), wx: rnd(.6, 2), wy: rnd(.6, 2), wz: rnd(.3, 1.2), sc: rnd(.45, .8) }), (p, i, t, dt, re) => {
      p.y -= p.vy * dt; p.x += (p.vx + Math.sin(t * .9 + i) * .35) * dt; if (p.y < -hh * 1.5 || p.x > hw * 1.7) re();
      o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx + t * p.wx, p.ry + t * p.wy, t * p.wz); o.scale.setScalar(p.sc); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    upd.push(() => { im.instanceMatrix.needsUpdate = true; });
  } else if (kind === 'maple') {
    lights(0xffe8cc, 0x553311, 0xffd9a0, 1.6);
    const { geo, tex } = mapleLeaf(); const N = 26; const mat = new MeshPhysicalMaterial({ map: tex, side: DoubleSide, roughness: .6, sheen: .5, sheenColor: 0xffc080 });
    const im = new InstancedMesh(geo, mat, N); scene.add(im); const c = new Color(); const tints = [0xffffff, 0xffb0a0, 0xffe08a, 0xff8a6a, 0xffd0a0];
    for (let i = 0; i < N; i++) im.setColorAt(i, c.set(tints[i % tints.length]));
    fall(N, (init) => ({ x: rnd(-hw * 1.4, hw * 1.4), y: init ? rnd(-hh * 1.4, hh * 1.4) : hh * 1.5, z: rnd(-8, 5), vy: rnd(.35, .7), ph: rnd(0, TAU), sw: rnd(.6, 1.3), sc: rnd(.55, .9), r: rnd(0, TAU) }), (p, i, t, dt, re) => {
      p.y -= p.vy * dt; if (p.y < -hh * 1.5) re(); const sw = Math.sin(t * p.sw + p.ph);
      o.position.set(p.x + sw * .8, p.y, p.z); o.rotation.set(sw * .9, Math.cos(t * p.sw + p.ph) * .6, p.r + sw * .7); o.scale.setScalar(p.sc); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    upd.push(() => { im.instanceMatrix.needsUpdate = true; });
  } else if (kind === 'bubbles') {
    scene.add(new AmbientLight(0xffffff, .4));
    const N = 24; const geo = new SphereGeometry(1, 32, 24);
    const mat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { t: { value: 0 } }, toneMapped: false,
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ mat4 m = modelViewMatrix * instanceMatrix; vec4 mv = m * vec4(position,1.); vN = normalize(mat3(m) * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float t; varying vec3 vN; varying vec3 vV; void main(){ vec3 N = normalize(vN); vec3 V = normalize(vV); float f = pow(1. - abs(dot(N, V)), 2.6);
        vec3 irid = .5 + .5 * cos(6.2831 * (f * 1.1 + vec3(0., .33, .67) + t * .04)); vec3 L = normalize(vec3(-.4, .8, .6)); vec3 R = reflect(-L, N);
        float sp = pow(max(dot(R, V), 0.), 90.) * 2.; float sp2 = pow(max(dot(reflect(-normalize(vec3(.5, -.6, .4)), N), V), 0.), 30.) * .4;
        float ring = smoothstep(.55, .8, f) * (1. - smoothstep(.85, 1., f)); vec3 col = mix(vec3(.6, .9, 1.), irid, .5) * (f * .7 + ring * .5) + vec3(sp + sp2);
        gl_FragColor = vec4(col * 1.4, f * .8 + sp + .05); }` });
    const im = new InstancedMesh(geo, mat, N); scene.add(im);
    const s = fall(N, (init) => ({ x: rnd(-hw, hw), y: init ? rnd(-hh * 1.4, hh * 1.4) : -hh * 1.4, z: rnd(-8, 4), r: rnd(.08, .45), ph: rnd(0, TAU) }), (p, i, t, dt, re) => {
      p.y += (.5 + p.r * 1.4) * dt; if (p.y > hh * 1.5) re(); const w = Math.sin(t * 4 + p.ph) * .06;
      o.position.set(p.x + Math.sin(t * 1.3 + p.ph) * .2, p.y, p.z); o.rotation.set(0, 0, 0); o.scale.set(p.r * (1 + w), p.r * (1 - w), p.r); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    void s; upd.push((t) => { mat.uniforms.t.value = t; im.instanceMatrix.needsUpdate = true; });
    const dust = points(scene, 40, { color: 0xbfefff, soft: .5 }); for (let i = 0; i < 40; i++) { dust.P.set([rnd(-hw, hw), rnd(-hh, hh), rnd(-6, 5)], i * 3); dust.SZ[i] = rnd(.3, 1); dust.PH[i] = Math.random(); }
    dust.geo.attributes.size.needsUpdate = true; upd.push((t) => { dust.mat.uniforms.t.value = t; for (let i = 0; i < 40; i++) dust.P[i * 3 + 1] += Math.sin(t + i) * .002; dust.upd(); });
  } else if (kind === 'fireworks') {
    const SP = 60; const B = 3; const TR = 7; const N = SP * B * TR; const o2 = points(scene, N, { color: 0xffffff, soft: .3 });
    const colA = new Float32Array(N * 3); o2.geo.setAttribute('color', new BufferAttribute(colA, 3));
    o2.mat.vertexShader = o2.mat.vertexShader.replace('varying float vB;', 'varying float vB; attribute vec3 color; varying vec3 vC;').replace('gl_Position =', 'vC = color; gl_Position =');
    o2.mat.fragmentShader = o2.mat.fragmentShader.replace('varying float vB;', 'varying float vB; varying vec3 vC;').replace('gl_FragColor = vec4(col * a, a)', 'gl_FragColor = vec4(vC * a, a)');
    const pal = [[1, .18, .12], [1, .62, .12], [.2, .5, 1], [.4, 1, .3], [1, .25, .85], [1, .9, .6]];
    const bursts = Array.from({ length: B }, (_, b) => ({ age: -b * 1.1 - rnd(0, .6), x: 0, y: 0, z: 0, c: pal[0], c2: pal[1], v: [] }));
    const reset = (bu) => { bu.age = 0; bu.x = rnd(-hw * .8, hw * .8); bu.y = rnd(hh * .1, hh * .6); bu.z = rnd(-1.5, .5); bu.c = pal[Math.floor(rnd(0, pal.length))]; bu.c2 = pal[Math.floor(rnd(0, pal.length))]; const sp = rnd(3.6, 5.2);
      bu.v = Array.from({ length: SP }, () => { const u = rnd(-1, 1); const a = rnd(0, TAU); const r = Math.sqrt(1 - u * u); return [Math.cos(a) * r * sp, u * sp, Math.sin(a) * r * sp * .5]; }); };
    bursts.forEach((bu, b) => { reset(bu); bu.age = .4 - b * 1.05; });
    const fl = new Color();
    upd.push((t, dt) => { o2.mat.uniforms.t.value = 0; fl.setRGB(0, 0, 0); let k = 0;
      bursts.forEach((bu) => { bu.age += dt; if (bu.age > 3.2) reset(bu); const a = bu.age; const life = Math.max(0, 1 - a / 2.6);
        if (a > 0 && a < .5) fl.add(new Color(...bu.c).multiplyScalar((.5 - a) * 1.2));
        for (let i = 0; i < SP; i++) { const v = bu.v[i] || [0, 0, 0];
          for (let j = 0; j < TR; j++) { const tt = Math.max(0, a - j * .035); const drag = (1 - Math.exp(-tt * 1.6)) / 1.6;
            o2.P.set([bu.x + v[0] * drag, bu.y + v[1] * drag - .35 * tt * tt, bu.z + v[2] * drag], k * 3);
            const cc = i % 3 ? bu.c : bu.c2; const tw = a > 1.4 && Math.random() < .3 ? .3 : 1; const al = a < 0 ? 0 : life * (1 - j / TR) * tw;
            colA.set([cc[0], cc[1], cc[2]], k * 3); o2.A[k] = al * .8; o2.SZ[k] = (12 - j * 1.3) * (1 + (1 - life) * .4); k++; } } });
      o2.geo.attributes.color.needsUpdate = o2.geo.attributes.al.needsUpdate = o2.geo.attributes.size.needsUpdate = true; o2.upd(); U.flash.value.copy(fl); });
  } else if (kind === 'lanterns') {
    const N = 16; const geo = new PlaneGeometry(.42, .6);
    const mat = new ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying float vI; void main(){ vUv = uv; vI = float(gl_InstanceID); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float t; varying vec2 vUv; varying float vI; void main(){ vec2 p = vUv - .5; float w = mix(.36, .44, vUv.y); float body = (1. - smoothstep(w - .03, w, abs(p.x))) * (1. - smoothstep(.42, .45, abs(p.y)));
        float fl = .85 + .15 * sin(t * 9. + vI * 3.) * sin(t * 5.3 + vI); vec3 c = mix(vec3(1., .95, .7), vec3(1., .45, .12), smoothstep(-.4, .45, p.y)) * (1.3 - abs(p.x) * 1.2) * fl;
        c += vec3(1., .9, .6) * exp(-length((p - vec2(0., -.35)) * vec2(3., 6.)) * 3.) * 2.; float rib = .9 + .1 * sin(p.x * 60.); float glow = exp(-length(p * vec2(1.6, 1.)) * 3.2) * .55 * fl;
        float a = body * .97 * rib + glow * (1. - body); gl_FragColor = vec4(mix(vec3(1., .55, .2) * glow * 2., c, body), a); }` });
    const im = new InstancedMesh(geo, mat, N); scene.add(im);
    fall(N, (init) => ({ x: rnd(-hw * 1.2, hw * 1.2), y: init ? rnd(-hh * .6, hh * 1.3) : -hh * .55, z: rnd(-10, 4), v: rnd(.15, .35), ph: rnd(0, TAU), s: rnd(1, 1.7) }), (p, i, t, dt, re) => {
      p.y += p.v * dt; if (p.y > hh * 1.5 + (-p.z) * .3) re(); o.position.set(p.x + Math.sin(t * .4 + p.ph) * .3, p.y, p.z); o.rotation.set(0, 0, Math.sin(t * .7 + p.ph) * .06); o.scale.setScalar(p.s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    upd.push((t) => { mat.uniforms.t.value = t; im.instanceMatrix.needsUpdate = true; });
  } else if (kind === 'sparkle') {
    const N = 90; const o2 = points(scene, N, { color: 0xffd98a, glint: 1.4, soft: .5 });
    const s = Array.from({ length: N }, () => ({ x: rnd(-hw * 1.3, hw * 1.3), y: rnd(-hh * 1.3, hh * 1.3), z: rnd(-10, 5), vy: rnd(-.12, .05), ph: rnd(0, TAU) }));
    s.forEach((p, i) => { o2.SZ[i] = rnd(.8, 2.6) * 5; o2.PH[i] = Math.random(); }); o2.geo.attributes.size.needsUpdate = true;
    upd.push((t, dt) => { o2.mat.uniforms.t.value = t * 1.6; s.forEach((p, i) => { p.y += p.vy * dt; if (p.y < -hh * 1.3) p.y = hh * 1.3; if (p.y > hh * 1.3) p.y = -hh * 1.3; o2.P.set([p.x + Math.sin(t * .3 + p.ph) * .3, p.y, p.z], i * 3); }); o2.upd(); });
  }
  return { scene, cam, tick: (t, dt) => upd.forEach((f) => f(t, dt)), setVeil(v) { U.veil.value = v; } };
}
