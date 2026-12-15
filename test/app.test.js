const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth');

async function setup() {
  const db = await openDb(':memory:');
  await db.run('INSERT INTO users (username, display_name, password_hash, is_admin) VALUES (?, ?, ?, 1)',
    ['admin', '管理人', hashPassword('adminpass')]);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, server, base };
}

// Cookie を持ち回る小さなクライアント
function client(base) {
  const jar = {};
  return async function req(path, { method = 'GET', form } = {}) {
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: {
        cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '),
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const [k, ...v] = pair.split('=');
      jar[k] = v.join('=');
    }
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
}

test('招待制SNSの基本フロー', async (t) => {
  const { db, server, base } = await setup();
  t.after(() => server.close());

  const guest = client(base);
  // 未ログインでは中身が見えない
  assert.equal((await guest('/')).location, '/login');
  assert.equal((await guest('/members')).location, '/login');

  // 招待コードなしでは登録できない
  await guest('/register', { method: 'POST', form: { code: 'NOPE-NOPE-NOPE', username: 'alice', display_name: 'Alice', password: 'password1' } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM users WHERE username='alice'")).n, 0);

  // 管理者でログインし招待コード発行
  const admin = client(base);
  let r = await admin('/login', { method: 'POST', form: { username: 'admin', password: 'adminpass' } });
  assert.equal(r.location, '/');
  await admin('/admin/invites', { method: 'POST', form: { note: 'Aliceへ', days: '7' } });
  const { code } = await db.get('SELECT code FROM invites');

  // 招待コードで登録
  const alice = client(base);
  r = await alice('/register', { method: 'POST', form: { code, username: 'alice', display_name: 'Alice', password: 'password1' } });
  assert.equal(r.location, '/');

  // 同じコードは2回使えない
  const bob = client(base);
  await bob('/register', { method: 'POST', form: { code, username: 'bob', display_name: 'Bob', password: 'password1' } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM users WHERE username='bob'")).n, 0);

  // 投稿 → タイムラインに出る (HTML はエスケープされる)
  await alice('/posts', { method: 'POST', form: { body: 'こんにちは <script>x</script> @admin' } });
  r = await admin('/');
  assert.match(r.text, /こんにちは &lt;script&gt;/);
  assert.match(r.text, /<a href="\/u\/admin">@admin<\/a>/);

  // いいね・返信
  const postId = (await db.get('SELECT id FROM posts')).id;
  await admin(`/posts/${postId}/like`, { method: 'POST' });
  await admin('/posts', { method: 'POST', form: { body: 'ようこそ！', reply_to: String(postId) } });
  r = await alice(`/posts/${postId}`);
  assert.match(r.text, /ようこそ！/);
  assert.match(r.text, /♡ 1/);

  // 他人の投稿は消せない
  const replyId = (await db.get('SELECT id FROM posts WHERE reply_to IS NOT NULL')).id;
  r = await alice(`/posts/${replyId}/delete`, { method: 'POST' });
  assert.equal(r.status, 404);

  // 元の投稿を消すと返信もいいねも一緒に消える
  r = await alice(`/posts/${postId}/delete`, { method: 'POST' });
  assert.equal(r.location, '/');
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM likes')).n, 0);

  // 一般ユーザーは管理画面に入れない
  assert.equal((await alice('/admin')).status, 404);

  // 利用停止すると即ログアウト
  const aliceId = (await db.get("SELECT id FROM users WHERE username='alice'")).id;
  await admin(`/admin/users/${aliceId}/toggle`, { method: 'POST' });
  assert.equal((await alice('/')).location, '/login');
});

test('別サイトからの POST は拒否', async (t) => {
  const { server, base } = await setup();
  t.after(() => server.close());
  const res = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' },
    body: 'username=admin&password=adminpass',
    redirect: 'manual',
  });
  assert.equal(res.status, 403);
});
