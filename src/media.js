// 画像の受け取り。ブラウザ側で縮小した画像を data URL (base64) で受け取る
const MAX_BYTES = 3 * 1024 * 1024; // 1枚 3MB まで
const MAX_IMAGES = 4;

// 中身の先頭バイトで種類を判定する (申告された種類は信用しない)
function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 6 && buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// 動画 (MP4 / MOV / WebM)。中身の先頭で種類を判定する
const CHUNK = 2 * 1024 * 1024; // 動画を送る・保存する1かたまりの大きさ
// 1本の上限。無料の通信量(月5GB)を守るため小さめにしてある。720pで1分ほどなら 10MB 前後。すでに保存してある大きい動画は、そのまま見られる
const MAX_VIDEO_BYTES = 24 * 1024 * 1024;
const MAX_POSTER_BYTES = 400 * 1024;
const MAX_VIDEO_SECONDS = 60;
function sniffVideo(buf) {
  if (buf.length > 12 && buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'video/mp4'; // MP4・iPhoneのMOVもこれで再生できる
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  return null;
}

function decodeImage(dataUrl) {
  const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const data = Buffer.from(m[1], 'base64');
  if (!data.length || data.length > MAX_BYTES) return null;
  const mime = sniff(data);
  return mime ? { mime, data } : null;
}

// フォームの images (1つでも複数でも) を検証して返す。不正なら { error }
function parseImages(field) {
  const list = (Array.isArray(field) ? field : field ? [field] : []).filter(Boolean);
  if (list.length > MAX_IMAGES) return { error: `画像は ${MAX_IMAGES} 枚までです。` };
  const images = list.map(decodeImage);
  if (images.some((i) => !i)) return { error: '画像を読み込めませんでした (JPEG / PNG / GIF / WebP、3MB まで)。' };
  return { images };
}

async function saveMedia(db, userId, { mime, data }) {
  const { lastInsertRowid } = await db.run('INSERT INTO media (user_id, mime, data) VALUES (?, ?, ?)', [userId, mime, data]);
  return lastInsertRowid;
}

module.exports = { MAX_IMAGES, CHUNK, MAX_VIDEO_BYTES, MAX_POSTER_BYTES, MAX_VIDEO_SECONDS, sniffVideo, decodeImage, parseImages, saveMedia };
