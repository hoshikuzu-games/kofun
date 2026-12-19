// 古墳ワールドの絵 (SVG)。2D 表示と、3D が使えないときの代わりに使う
const T = '#c4693d'; const D = '#8a4524'; const L = '#e08a58'; // はにわの土色 (明・暗)
const ART = {
  entou: `<rect x="15" y="10" width="18" height="30" rx="3" fill="${T}"/><rect x="15" y="16" width="18" height="3" fill="${D}"/><rect x="15" y="28" width="18" height="3" fill="${D}"/><rect x="12" y="38" width="24" height="5" rx="2" fill="${D}"/><rect x="18" y="10" width="4" height="30" fill="${L}" opacity=".5"/>`,
  ie: `<rect x="10" y="22" width="28" height="19" fill="${T}"/><path d="M6 24 24 8l18 16z" fill="${D}"/><rect x="20" y="29" width="8" height="12" rx="1" fill="${D}"/><path d="M14 22 24 13" stroke="${L}" stroke-width="2" opacity=".6"/>`,
  tate: `<path d="M24 5c8 4 13 4 15 5v14c0 10-8 16-15 19C17 40 9 34 9 24V10c2-1 7-1 15-5z" fill="${T}"/><path d="M24 9v30M13 18h22" stroke="${D}" stroke-width="2.2"/><path d="M24 5c8 4 13 4 15 5v14" fill="none" stroke="${L}" stroke-width="2" opacity=".5"/>`,
  tori: `<ellipse cx="22" cy="28" rx="13" ry="9" fill="${T}"/><circle cx="34" cy="17" r="6" fill="${T}"/><path d="M39 16l7 2-7 3z" fill="${D}"/><path d="M8 27 3 21l11 3z" fill="${D}"/><path d="M18 28c4 5 10 5 13 0" fill="none" stroke="${D}" stroke-width="2"/><circle cx="35" cy="15.5" r="1.3" fill="#2b1608"/><rect x="19" y="36" width="3" height="7" fill="${D}"/><rect x="26" y="36" width="3" height="7" fill="${D}"/>`,
  inu: `<ellipse cx="22" cy="28" rx="14" ry="8" fill="${T}"/><circle cx="36" cy="21" r="6.5" fill="${T}"/><path d="M38 14l4 4-6 1zM33 15l-3 4 5 .5z" fill="${D}"/><path d="M41 22l5 2-5 3z" fill="${D}"/><circle cx="37" cy="20" r="1.3" fill="#2b1608"/><rect x="11" y="33" width="4" height="9" fill="${D}"/><rect x="29" y="33" width="4" height="9" fill="${D}"/><path d="M8 25c-3-3-3-7-1-9" fill="none" stroke="${D}" stroke-width="3" stroke-linecap="round"/>`,
  heishi: `<rect x="15" y="22" width="18" height="19" rx="3" fill="${T}"/><circle cx="24" cy="14" r="7" fill="${T}"/><path d="M16 13c0-8 16-8 16 0z" fill="${D}"/><rect x="15" y="25" width="18" height="3" fill="${D}"/><rect x="15" y="32" width="18" height="3" fill="${D}"/><circle cx="21.5" cy="15" r="1.2" fill="#2b1608"/><circle cx="26.5" cy="15" r="1.2" fill="#2b1608"/><rect x="36" y="9" width="3" height="32" fill="${D}"/><path d="M37.5 4l3 6h-6z" fill="${L}"/>`,
  uma: `<ellipse cx="23" cy="26" rx="14" ry="7.5" fill="${T}"/><path d="M33 22l5-12 5 3-4 14z" fill="${T}"/><path d="M38 10l4 2 3 5-5-1z" fill="${T}"/><path d="M33 22l5-12" stroke="${D}" stroke-width="3"/><rect x="11" y="31" width="4" height="11" fill="${D}"/><rect x="31" y="31" width="4" height="11" fill="${D}"/><path d="M9 24c-4 2-5 6-4 9" fill="none" stroke="${D}" stroke-width="3" stroke-linecap="round"/><rect x="18" y="19" width="10" height="4" rx="2" fill="${D}"/>`,
  miko: `<path d="M24 20 12 42h24z" fill="${T}"/><circle cx="24" cy="12" r="6.5" fill="${T}"/><path d="M17 11c0-7 14-7 14 0v3c-3-5-11-5-14 0z" fill="${D}"/><circle cx="24" cy="31" r="2.2" fill="${L}"/><path d="M17 24c-5 3-7 6-7 9M31 24c5 3 7 6 7 9" fill="none" stroke="${T}" stroke-width="4" stroke-linecap="round"/><path d="M12 38h24" stroke="${D}" stroke-width="2"/>`,
  odori: `<rect x="17" y="21" width="14" height="20" rx="3" fill="${T}"/><circle cx="24" cy="14" r="6" fill="${T}"/><path d="M17 20 8 6M31 20 40 6" stroke="${T}" stroke-width="5" stroke-linecap="round"/><circle cx="21.5" cy="14" r="1.1" fill="#2b1608"/><circle cx="26.5" cy="14" r="1.1" fill="#2b1608"/><path d="M21 17c2 2 4 2 6 0" fill="none" stroke="${D}" stroke-width="1.6"/><rect x="17" y="30" width="14" height="3" fill="${D}"/>`,
  rikishi: `<ellipse cx="24" cy="31" rx="15" ry="11" fill="${T}"/><circle cx="24" cy="15" r="7" fill="${T}"/><path d="M17 13c0-7 14-7 14 0-4-2-10-2-14 0z" fill="${D}"/><rect x="14" y="31" width="20" height="5" fill="${D}"/><circle cx="21" cy="16" r="1.2" fill="#2b1608"/><circle cx="27" cy="16" r="1.2" fill="#2b1608"/><path d="M10 26c-4 0-5 5-3 8M38 26c4 0 5 5 3 8" fill="none" stroke="${T}" stroke-width="5" stroke-linecap="round"/>`,
  kin: `<defs><linearGradient id="kg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3a8"/><stop offset=".5" stop-color="#e8b923"/><stop offset="1" stop-color="#8f5f00"/></linearGradient></defs><rect x="15" y="22" width="18" height="19" rx="3" fill="url(#kg)"/><circle cx="24" cy="14" r="7" fill="url(#kg)"/><path d="M16 13c0-8 16-8 16 0z" fill="#8f5f00"/><circle cx="21.5" cy="15" r="1.2" fill="#3a2600"/><circle cx="26.5" cy="15" r="1.2" fill="#3a2600"/><path d="M39 6l1.2 3 3 1.2-3 1.2L39 14.4l-1.2-3-3-1.2 3-1.2zM8 30l1 2.4 2.4 1-2.4 1L8 37l-1-2.6-2.4-1 2.4-1z" fill="#ffe27a"/>`,
  magatama: `<defs><linearGradient id="mg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9af0c0"/><stop offset=".6" stop-color="#1fa862"/><stop offset="1" stop-color="#0d5a33"/></linearGradient></defs><path d="M30 9C16 6 8 18 14 30c4 8 14 10 18 3 3-5-1-9-5-8-3 .6-4 3-2 5-5-3-4-9 0-12 3-2 8-1 10 2 3-3 2-9-5-11z" fill="url(#mg)"/><circle cx="33" cy="13" r="2" fill="#0d5a33"/><path d="M17 17c2-4 6-5 10-4" fill="none" stroke="#fff" stroke-width="2" opacity=".5" stroke-linecap="round"/>`,
};
const sprite = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(ART).map(([k, v]) => `<symbol id="hn-${k}" viewBox="0 0 48 48">${v}</symbol>`).join('')}</svg>`;
const hn = (key, cls = '') => `<svg class="hn ${cls}" viewBox="0 0 48 48" role="img" aria-hidden="true"><use href="#hn-${key}"/></svg>`;

// 古墳の絵 (レベルで姿が変わる): 円墳から前方後円墳へ
function kofunSvg(level, placed = [], { w = 320, h = 200 } = {}) {
  const gy = 150;
  const mound = (cx, rx, ry, c1, c2) => `<path d="M${cx - rx} ${gy}C${cx - rx * .7} ${gy - ry * .1} ${cx - rx * .5} ${gy - ry} ${cx} ${gy - ry}S${cx + rx * .7} ${gy - ry * .1} ${cx + rx} ${gy}z" fill="${c1}"/><path d="M${cx - rx * .5} ${gy - ry * .85}C${cx - rx * .2} ${gy - ry * 1.02} ${cx + rx * .2} ${gy - ry * 1.02} ${cx + rx * .5} ${gy - ry * .85}" fill="none" stroke="${c2}" stroke-width="2" opacity=".5"/>`;
  let g = `<defs><linearGradient id="sk${level}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd3f0"/><stop offset="1" stop-color="#e9f6ec"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#sk${level})"/>`;
  g += `<circle cx="266" cy="42" r="17" fill="#fff3b0" opacity=".9"/>`;
  g += `<ellipse cx="${w / 2}" cy="${gy + 14}" rx="${w * .62}" ry="26" fill="#6fae5a"/>`;
  const R = 52 + level * 5; const cx = 160;
  let spots;
  if (level < 5) {
    g += mound(cx, R, 36 + level * 5, '#4a9a52', '#b6f0be');
    if (level >= 3) g += mound(cx, R * .62, 52 + level * 5.5, '#57a85e', '#c9f6cf');
    spots = [[128, 148], [192, 148], [160, 120 - level * 5.5], [140, 116], [180, 117], [216, 148]];
  } else {
    // 斜め上から見た墳丘。後円部と前方部は一続きの輪郭にする。
    g += '<path fill="#80b76c" d="M0 74Q95 46 320 72V200H0Z"/>';
    if (level >= 7) g += '<path fill="#246a61" stroke="#d1e590" stroke-width="4" d="M48 184L65 77A95 51 0 0 1 255 77L272 184Z"/><path fill="#418b75" d="M59 177L74 78A86 45 0 0 1 246 78L261 177Z"/>';
    const hill = 'M116 103A64 39 0 1 1 204 103L231 162H89Z';
    g += `<path fill="#205c43" d="${hill}"/><path fill="#46894a" transform="translate(0 -7)" d="${hill}"/><path fill="#72ae57" transform="translate(0 -14)" d="${hill}"/>`;
    if (level >= 6) g += '<path fill="#a4cd69" d="M127 82A49 29 0 1 1 193 82L213 132H107Z"/>';
    if (level >= 8) g += '<ellipse cx="160" cy="56" rx="33" ry="18" fill="#c5df83"/>';
    if (level >= 6) for (const [x,y] of [[48,91],[23,163],[277,105],[296,173]]) {
      g += `<g transform="translate(${x} ${y})"><rect x="-2" y="-8" width="4" height="12" fill="#6b4a2b"/><path d="M0-34-10-6h20z" fill="#2f7a3f"/><path d="M0-26-8-4h16z" fill="#3b9150"/></g>`;
    }
    if (level >= 10) g += '<path stroke="#8a4524" stroke-width="3" d="M160 12V50"/><path fill="#ffca46" d="M161 12h26l-6 8 6 8h-26Z"/>';
    spots = [[135,126],[185,126],[160,64],[122,73],[198,73],[160,101],[110,149],[210,149],[160,150],[130,99],[190,99],[160,128]];
  }
  placed.slice(0, spots.length).forEach((k, i) => { const [x, y] = spots[i]; g += `<svg x="${x - 13}" y="${y - 25}" width="26" height="26" viewBox="0 0 48 48"><use href="#hn-${k}"/></svg>`; });
  return `<svg class="kofun-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="古墳 レベル${level}" preserveAspectRatio="xMidYMid slice">${g}</svg>`;
}
module.exports = { ART, sprite, hn, kofunSvg };
