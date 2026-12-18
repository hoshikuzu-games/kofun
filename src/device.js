// User-Agent から「どんな端末・ブラウザか」を読みやすくする (管理者がログインの身元を調べるため)
function describeUA(ua) {
  ua = String(ua || '');
  if (!ua) return { device: '不明', browser: '不明' };
  let device = 'その他';
  let m;
  if (/iPhone/.test(ua)) device = `iPhone (iOS ${((ua.match(/OS (\d+)[_\d]*/) || [])[1]) || '?'})`;
  else if (/iPad/.test(ua)) device = `iPad (iPadOS ${((ua.match(/OS (\d+)[_\d]*/) || [])[1]) || '?'})`;
  else if (/Android/.test(ua)) {
    m = ua.match(/Android ([\d.]+); ([^;)]+)/);
    device = m ? `Android ${m[1]} / ${m[2].trim()}` : 'Android';
  } else if (/Windows/.test(ua)) device = 'Windows パソコン';
  else if (/Macintosh|Mac OS X/.test(ua)) device = 'Mac';
  else if (/CrOS/.test(ua)) device = 'Chromebook';
  else if (/Linux/.test(ua)) device = 'Linux';
  let browser = 'その他';
  if (/\bLine\//.test(ua)) browser = 'LINE のアプリ内ブラウザ';
  else if (/Instagram/.test(ua)) browser = 'Instagram のアプリ内ブラウザ';
  else if (/FBAN|FBAV/.test(ua)) browser = 'Facebook のアプリ内ブラウザ';
  else if (/Twitter/.test(ua)) browser = 'X のアプリ内ブラウザ';
  else if (/EdgiOS|Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|OPiOS/.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
  else if (/FxiOS|Firefox/.test(ua)) browser = 'Firefox';
  else if (/CriOS|Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua) || /AppleWebKit/.test(ua)) browser = /Version\/|iPhone|iPad/.test(ua) ? 'Safari' : 'ブラウザ';
  else if (/curl|python|node|bot|spider/i.test(ua)) browser = 'プログラム (ブラウザではない)';
  const ver = (ua.match(/(?:Version|CriOS|Chrome|FxiOS|Firefox|EdgiOS|Edg)\/(\d+)/) || [])[1];
  return { device, browser: ver ? `${browser} ${ver}` : browser };
}
module.exports = { describeUA };

// IP の逆引き (どこの回線か: 携帯会社・プロバイダー・会社名などの手がかり)。外部サービスには送らない
const dns = require('node:dns').promises;
const rdnsCache = new Map();
async function reverseHost(ip) {
  const plain = String(ip || '').replace(/^::ffff:/, '');
  if (!plain) return '';
  if (rdnsCache.has(plain)) return rdnsCache.get(plain);
  const host = await Promise.race([
    dns.reverse(plain).then((h) => h[0] || '').catch(() => ''),
    new Promise((ok) => setTimeout(() => ok(''), 1500)),
  ]);
  if (rdnsCache.size > 500) rdnsCache.clear();
  rdnsCache.set(plain, host);
  return host;
}
module.exports.reverseHost = reverseHost;
