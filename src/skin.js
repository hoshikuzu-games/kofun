// Helsinki スキン用: 画面に出す文言の「はにわ」「古墳」「kofun」を Helsinki 風に言い換える。
// 人が書いた文章 (投稿・自己紹介・メッセージ・名前) は絶対に書き換えない。
// 文字として表示される部分 (タグの外) と、aria-label / title / placeholder など表示用の属性だけを対象にする。
// いいね → Moi (フィンランド語のあいさつ)。ハートのアイコン → 大聖堂 (線画)
const HEART = '<path d="M12 21C9.8 19.4 2 14.4 2 8.6 2 2.9 9 1.1 12 6c3-4.9 10-3.1 10 2.6C22 14.4 14.2 19.4 12 21Z"/>';
const CATHEDRAL = '<path d="M8.5 9.5V7.5a3.5 3.5 0 0 1 7 0v2"/><path d="M12 4V2"/><path d="M4.5 21v-9.5h15V21"/><path d="M2.5 21h19"/><path d="M9.5 21v-3.5a2.5 2.5 0 0 1 5 0V21"/><path d="M5.5 11.5V10a1.2 1.2 0 0 1 2.4 0v1.5M16.1 11.5V10a1.2 1.2 0 0 1 2.4 0v1.5"/>';
const WORDS = [[/いいね/g, 'Moi'], [/はにわる/g, 'Helsinkiする'], [/はにわ/g, 'Helsinki'], [/古墳/g, 'ヘルシンキ'], [/kofun/g, 'Helsinki']];
// 既定 (kofun) の見た目: いいね → 古墳、ハート → 古墳(前方後円墳のような鍵穴形)のアイコン
const KOFUN_ICON = '<path stroke-width="1.55" d="M3.5 21.5 4.4 9a7.6 7.6 0 0 1 15.2 0l.9 12.5Z"/><path class="mound-core" stroke-width="1.45" d="M9.4 12.4a4.2 4.2 0 1 1 5.2 0l1.7 5.8H7.7Z"/>';
const KOFUN_WORDS = [[/いいね/g, '古墳']];
let words = WORDS;
const say = (s, hel, plain = false) => (hel === undefined ? words : hel ? WORDS : plain ? [] : KOFUN_WORDS).reduce((t, [a, b]) => t.replace(a, b), s);
const UGC = /\b(?:body|cm-body|bubble|bio|name|dname|handle|note|quote-body)\b/; // 人が書いた文章が入る要素のクラス
const RAW = new Set(['script', 'style', 'textarea']);
const VOID = new Set(['br', 'img', 'input', 'meta', 'link', 'hr', 'source', 'path', 'circle', 'rect', 'use']);

function helsinkiText(html, kofun = false) {
  words = kofun ? KOFUN_WORDS : WORDS;
  html = html.split(HEART).join(kofun ? KOFUN_ICON : CATHEDRAL);
  const out = []; const stack = []; // stack: 保護中の要素 (タグ名)
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</g;
  let m; let guard = 0; let rawUntil = null;
  while ((m = re.exec(html))) {
    const t = m[0];
    if (rawUntil) { // script/style/textarea の中身はそのまま
      out.push(t);
      if (m[2] && m[1] && m[2].toLowerCase() === rawUntil) rawUntil = null;
      continue;
    }
    if (m[2] === undefined) { // 文字 / コメント
      out.push(stack.length || t.startsWith('<!--') || t === '<' ? t : say(t));
      continue;
    }
    const name = m[2].toLowerCase(); const closing = m[1] === '/';
    if (closing) {
      if (stack.length && stack[stack.length - 1] === name) stack.pop();
      out.push(t); continue;
    }
    let tag = t;
    if (!stack.length) tag = t.replace(/\b(aria-label|title|placeholder|alt|data-confirm)=("[^"]*"|'[^']*')/g, (a, k, v) => `${k}=${say(v)}`);
    const cls = /\bclass="([^"]*)"/.exec(t)?.[1] || '';
    const selfClosed = VOID.has(name) || t.endsWith('/>');
    if (!selfClosed && (stack.length || UGC.test(cls))) stack.push(name);
    else if (!selfClosed && RAW.has(name)) rawUntil = name;
    out.push(tag);
    if (++guard > 5e6) break;
  }
  return out.join('');
}
const localize = (html, hel, plain = false) => (!hel && plain ? html : helsinkiText(html, !hel)); // スキンに合わせて言葉と絵を入れ替える
module.exports = { helsinkiText, localize, say };
