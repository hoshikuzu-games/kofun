// 投稿の翻訳。無料の MyMemory (api.mymemory.translated.net) を使う。鍵は不要。
// 無料の回数には1日の上限がある (メールアドレスを TRANSLATE_EMAIL に入れると上限が増える)。
// 一度訳した投稿は translations 表に残し、同じ投稿を何度も外へ送らない。
const crypto = require('node:crypto');

const CHUNK = 450; // MyMemory は1回 500 バイトまで (日本語は1文字3バイトなので、文字数でなくバイトで分ける)
const LANGS = { ja: '日本語', en: '英語', ko: '韓国語', 'zh-CN': '中国語', zh: '中国語', ru: 'ロシア語', th: 'タイ語', ar: 'アラビア語', fr: 'フランス語', de: 'ドイツ語', es: 'スペイン語', it: 'イタリア語', pt: 'ポルトガル語', vi: 'ベトナム語', id: 'インドネシア語' };

// 文字の種類から、おおよその言語を決める。ラテン文字だけのときは翻訳サービスに判定を任せる ('auto')
function guessLang(text) {
  const s = String(text || '').replace(/https?:\/\/\S+|[@#][\p{L}\p{N}_]+/gu, '');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)) return 'ja';
  if (/\p{Script=Hangul}/u.test(s)) return 'ko';
  if (/\p{Script=Han}/u.test(s)) return 'zh-CN';
  if (/\p{Script=Cyrillic}/u.test(s)) return 'ru';
  if (/\p{Script=Thai}/u.test(s)) return 'th';
  if (/\p{Script=Arabic}/u.test(s)) return 'ar';
  if (/\p{Script=Latin}/u.test(s)) return 'auto';
  return null; // 絵文字や記号だけ: 訳すものがない
}
// 読む人の言語 (ブラウザの Accept-Language の先頭)
function readerLang(req) {
  const first = String(req.get('accept-language') || 'ja').split(',')[0].trim();
  const base = first.split('-')[0].toLowerCase();
  if (base === 'zh') return 'zh-CN';
  return LANGS[base] ? base : 'ja';
}
const nameOf = (code) => LANGS[code] || code;

function chunks(text) {
  const out = []; let cur = '';
  const bytes = (s) => Buffer.byteLength(s);
  for (const piece of text.split(/(?<=[\n。．！？!?.])/u)) {
    if (bytes(cur + piece) <= CHUNK) { cur += piece; continue; }
    if (cur) out.push(cur);
    cur = '';
    let rest = piece; // 1つの文が長すぎるときは、文字の途中で切らないように詰める
    while (bytes(rest) > CHUNK) { let n = Math.min(rest.length, CHUNK); while (bytes(rest.slice(0, n)) > CHUNK) n--; out.push(rest.slice(0, n)); rest = rest.slice(n); }
    cur = rest;
  }
  if (cur) out.push(cur);
  return out;
}

class QuotaError extends Error {}
let quotaUntil = 0; // サーバーの無料の回数が尽きたら、しばらく外へ送らない (その間は、見ている人の端末で訳す)

// 外の翻訳サービスへ送る (テストではこれを差し替える)
let provider = async (text, from, to) => {
  const u = new URL('https://api.mymemory.translated.net/get');
  u.searchParams.set('q', text);
  u.searchParams.set('langpair', `${from === 'auto' ? 'autodetect' : from}|${to}`);
  if (process.env.TRANSLATE_EMAIL) u.searchParams.set('de', process.env.TRANSLATE_EMAIL);
  const res = await fetch(u, { signal: AbortSignal.timeout(10000) });
  const data = await res.json().catch(() => null);
  if (res.status === 429 || data?.quotaFinished || /MYMEMORY WARNING/i.test(data?.responseData?.translatedText || '')) throw new QuotaError('quota');
  if (!data || Number(data.responseStatus) !== 200) throw new Error(`translate ${res.status} ${data?.responseDetails || ''}`);
  return { text: String(data.responseData.translatedText || ''), from: data.responseData.detectedLanguage || from };
};
const setProvider = (fn) => { provider = fn; quotaUntil = 0; };

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// 投稿を訳す。結果は { text, from, to, cached }
async function translatePost(db, post, to) {
  const body = String(post.body || '');
  const hash = crypto.createHash('sha1').update(body).digest('hex');
  const hit = await db.get('SELECT text, src_lang FROM translations WHERE post_id = ? AND lang = ? AND src_hash = ?', [post.id, to, hash]);
  if (hit) return { text: hit.text, from: hit.src_lang, to, cached: true };
  if (Date.now() < quotaUntil) throw new QuotaError('quota');
  const guess = guessLang(body);
  let from = guess;
  const parts = [];
  for (const c of chunks(body)) {
    if (!c.trim()) { parts.push(c); continue; }
    let r;
    try { r = await provider(c.trim(), guess, to); } catch (e) { if (e instanceof QuotaError) quotaUntil = Date.now() + 3600_000; throw e; }
    if (from === 'auto' && r.from && r.from !== 'auto') from = String(r.from).split('-')[0];
    parts.push(c.replace(c.trim(), decode(r.text)));
  }
  const text = parts.join('').trim();
  if (from === 'auto') from = '';
  await db.run(`INSERT INTO translations (post_id, lang, src_hash, src_lang, text) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (post_id, lang) DO UPDATE SET src_hash = excluded.src_hash, src_lang = excluded.src_lang, text = excluded.text, created_at = unixepoch()`, [post.id, to, hash, from, text]);
  return { text, from, to, cached: false };
}

module.exports = { guessLang, readerLang, nameOf, chunks, translatePost, setProvider, QuotaError };
