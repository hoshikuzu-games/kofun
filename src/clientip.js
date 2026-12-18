// 本当の利用者の IP を取る。Render は Cloudflare などを何段か通ってくるので、req.ip だけだと
// みんな同じ (中継サーバーの) IP になってしまう。中継が付けてくれる印を順に見る。
const clean = (s) => String(s || '').trim().replace(/^::ffff:/, '').slice(0, 64);
function clientIp(req) {
  const h = (n) => clean(req.get(n));
  const xff = String(req.get('x-forwarded-for') || '').split(',').map(clean).filter(Boolean);
  return h('cf-connecting-ip') || h('true-client-ip') || xff[0] || clean(req.ip) || null;
}
// 管理画面の確認用: いま届いている中継の情報
function ipDebug(req) {
  return {
    使われるIP: clientIp(req),
    'req.ip (TRUST_PROXY の設定どおり)': clean(req.ip),
    'CF-Connecting-IP': clean(req.get('cf-connecting-ip')),
    'True-Client-IP': clean(req.get('true-client-ip')),
    'X-Forwarded-For': String(req.get('x-forwarded-for') || '').slice(0, 200),
  };
}
module.exports = { clientIp, ipDebug };
