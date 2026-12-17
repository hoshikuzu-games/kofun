// Helsinki スキン用: 画面に出す文言の「はにわ」「古墳」「kofun」を Helsinki 風に言い換える。
// 人が書いた文章 (投稿・自己紹介・メッセージ・名前) は絶対に書き換えない。
// 文字として表示される部分 (タグの外) と、aria-label / title / placeholder など表示用の属性だけを対象にする。
const WORDS = [[/はにわる/g, 'Helsinkiする'], [/はにわ/g, 'Helsinki'], [/古墳/g, 'ヘルシンキ'], [/kofun/g, 'Helsinki']];
const say = (s) => WORDS.reduce((t, [a, b]) => t.replace(a, b), s);
const UGC = /\b(?:body|cm-body|bubble|bio|name|dname|handle|note|quote-body)\b/; // 人が書いた文章が入る要素のクラス
const RAW = new Set(['script', 'style', 'textarea']);
const VOID = new Set(['br', 'img', 'input', 'meta', 'link', 'hr', 'source', 'path', 'circle', 'rect', 'use']);

function helsinkiText(html) {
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
module.exports = { helsinkiText, say };
