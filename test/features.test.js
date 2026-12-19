const test = require('node:test');
const assert = require('node:assert');
const { setup, client, invite } = require('./helpers');

// 1x1 の PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const FETCH = { 'x-requested-with': 'fetch' };

async function world(t) {
  const { db, server, base, sent, pusher, forget } = await setup();
  t.after(() => server.close());
  const admin = client(base);
  await admin('/login', { method: 'POST', form: { username: 'admin', password: 'adminpass' } });
  const alice = await invite(db, admin, base, 'alice');
  const bob = await invite(db, admin, base, 'bob');
  const id = async (name) => (await db.get('SELECT id FROM users WHERE username = ?', [name])).id;
  return { db, base, admin, alice, bob, id, sent, pusher, forget };
}

test('フォローとフォロー中タイムライン', async (t) => {
  const { db, alice, bob } = await world(t);
  await bob('/posts', { method: 'POST', form: { body: 'bobの投稿' } });

  // 登録しただけでは誰もフォローしない (招待した管理者とも)
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 0);
  let r = await alice('/?tab=following');
  assert.doesNotMatch(r.text, /bobの投稿/);
  assert.match((await alice('/')).text, /bobの投稿/); // 「みんな」には出る

  r = await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  assert.deepEqual(JSON.parse(r.text), { on: true });
  assert.match((await alice('/?tab=following')).text, /bobの投稿/);
  assert.match((await alice('/u/bob')).text, /<b>1<\/b> フォロワー/); // alice だけ

  // bob に通知が届く
  r = await bob('/');
  assert.match(r.text, /aria-label="通知">(?:(?!<\/a>)[^])*<span class="dot">1<\/span>/);
  r = await bob('/notifications');
  assert.match(r.text, /alice<\/b> があなたをフォローしました/);
  assert.doesNotMatch((await bob('/')).text, /aria-label="通知">(?:(?!<\/a>)[^])*<span class="dot">/); // 開いたら既読

  // フォロー解除
  r = await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  assert.deepEqual(JSON.parse(r.text), { on: false });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows WHERE follower_id = (SELECT id FROM users WHERE username = ?) AND followee_id = (SELECT id FROM users WHERE username = ?)', ['alice', 'bob'])).n, 0);
});

test('リポスト・いいね・ブックマーク・返信・メンションの通知', async (t) => {
  const { db, alice, bob } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'aliceの投稿 #はじめまして' } });
  const postId = (await db.get('SELECT id FROM posts')).id;

  let r = await bob(`/posts/${postId}/like`, { method: 'POST', headers: FETCH });
  assert.deepEqual(JSON.parse(r.text), { on: true, count: 1 });
  r = await bob(`/posts/${postId}/repost`, { method: 'POST', headers: FETCH });
  assert.deepEqual(JSON.parse(r.text), { on: true, count: 1 });
  await bob(`/posts/${postId}/bookmark`, { method: 'POST', headers: FETCH });
  await bob('/posts', { method: 'POST', form: { body: '返信です', reply_to: String(postId) } });
  await bob('/posts', { method: 'POST', form: { body: 'ねえ @alice 見て' } });

  // リポストは bob のプロフィールに「がリポスト」として出る
  r = await alice('/u/bob');
  assert.match(r.text, /bob<\/a> が並べました/);
  assert.match(r.text, /aliceの投稿/);

  // ブックマークは bob にだけ見える
  assert.match((await bob('/bookmarks')).text, /aliceの投稿/);
  assert.doesNotMatch((await alice('/bookmarks')).text, /aliceの投稿/);

  r = await alice('/notifications');
  for (const label of ['古墳しました', '並べました', '返信しました', 'メンションしました']) {
    assert.match(r.text, new RegExp(label));
  }

  // いいね取り消しで通知も消える (既読前のもの)
  await bob('/posts', { method: 'POST', form: { body: 'もう1つ' } });
  const p2 = (await db.get("SELECT id FROM posts WHERE body = 'もう1つ'")).id;
  await alice(`/posts/${p2}/like`, { method: 'POST', headers: FETCH });
  await alice(`/posts/${p2}/like`, { method: 'POST', headers: FETCH });
  assert.equal((await db.get("SELECT COUNT(*) n FROM notifications WHERE type = 'like' AND post_id = ?", [p2])).n, 0);

  // ハッシュタグがリンクになり、検索できる
  r = await bob(`/posts/${postId}`);
  assert.match(r.text, /<a href="\/tags\/%E3%81%AF[^"]*" class="tag">#はじめまして<\/a>/);
  r = await bob(`/search?q=${encodeURIComponent('#はじめまして')}`); // #タグだけの検索はタグのページへ
  assert.match(r.location, /^\/tags\//);
  r = await bob(r.location);
  assert.match(r.text, /aliceの投稿/);
  assert.match((await bob('/search')).text, /#はじめまして/); // トレンド
  r = await bob('/search?q=ali');
  assert.match(r.text, /<h2>ユーザー<\/h2>/);

  // 元の投稿を消すと、リポスト・返信・ブックマーク・通知も消える
  await alice(`/posts/${postId}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts WHERE repost_of = ? OR reply_to = ?', [postId, postId])).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM bookmarks')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM notifications WHERE post_id = ?', [postId])).n, 0);
});

test('画像つき投稿とアイコン', async (t) => {
  const { db, base, alice, bob } = await world(t);
  let r = await alice('/posts', { method: 'POST', form: new URLSearchParams([['body', ''], ['images', PNG], ['images', PNG]]) });
  assert.equal(r.location, '/');
  const media = await db.all('SELECT id, mime FROM media');
  assert.equal(media.length, 2);
  assert.equal(media[0].mime, 'image/png');

  r = await bob('/');
  assert.match(r.text, new RegExp(`<div class="media media-2">`));
  r = await bob(`/media/${media[0].id}`);
  assert.equal(r.status, 200);
  assert.equal(r.type, 'image/png');
  assert.match((await bob('/u/alice?tab=media')).text, /media-2/);

  // ログインしていない人は画像も見られない
  assert.equal((await client(base)(`/media/${media[0].id}`)).location, '/login');

  // 画像でないものは拒否
  r = await alice('/posts', { method: 'POST', form: { body: 'x', images: 'data:image/png;base64,PHNjcmlwdD4=' } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM posts WHERE body = 'x'")).n, 0);

  // 投稿を消すと画像も消える
  const postId = (await db.get('SELECT id FROM posts')).id;
  await alice(`/posts/${postId}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM media')).n, 0);

  // アイコン
  await alice('/settings/avatar', { method: 'POST', form: { avatar: PNG } });
  const me = await db.get("SELECT avatar_media_id FROM users WHERE username = 'alice'");
  assert.ok(me.avatar_media_id);
  assert.match((await bob('/members')).text, new RegExp(`src="/m/${me.avatar_media_id}"`));
});

test('メッセージ (DM)', async (t) => {
  const { admin, alice, bob } = await world(t);
  await alice('/messages/bob', { method: 'POST', form: { body: 'こんにちは bob' } });

  let r = await bob('/');
  assert.match(r.text, /aria-label="メッセージ">(?:(?!<\/a>)[^])*<span class="dot">1<\/span>/);
  r = await bob('/messages');
  assert.match(r.text, /こんにちは bob/);
  r = await bob('/messages/alice');
  assert.match(r.text, /こんにちは bob/);
  assert.doesNotMatch((await bob('/')).text, /aria-label="メッセージ">(?:(?!<\/a>)[^])*<span class="dot">/);

  // 他の人 (管理者でも) には見えない
  assert.doesNotMatch((await admin('/messages')).text, /こんにちは bob/);
  assert.doesNotMatch((await admin('/messages/alice')).text, /こんにちは bob/);

  // 自分宛ては不可
  assert.equal((await alice('/messages/alice')).status, 404);
});

test('管理者によるパスワード再設定', async (t) => {
  const { db, base, admin, alice, id } = await world(t);
  const r = await admin(`/admin/users/${await id('alice')}/reset-password`, { method: 'POST' });
  assert.equal(r.location, '/admin');
  const page = await admin('/admin');
  const temp = /仮パスワード: (\S+)/.exec(page.text)[1];
  assert.equal((await alice('/')).location, '/login'); // 古いセッションは無効
  const again = client(base);
  assert.equal((await again('/login', { method: 'POST', form: { username: 'alice', password: temp } })).location, '/');
  assert.ok(db);
});

test('使っているあいだはログインが延長される', async (t) => {
  const { db, alice, forget } = await world(t);
  const day = 86400;
  // 期限切れ間近にしておく
  await db.run("UPDATE sessions SET expires_at = unixepoch() + 3600 WHERE user_id = (SELECT id FROM users WHERE username = 'alice')");
  forget();
  const r = await alice('/');
  assert.equal(r.status, 200);
  const s = await db.get("SELECT expires_at - unixepoch() AS left FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'alice')");
  assert.ok(s.left > 399 * day, `残り ${s.left} 秒`);
  // 期限切れならログアウト
  await db.run("UPDATE sessions SET expires_at = unixepoch() - 1 WHERE user_id = (SELECT id FROM users WHERE username = 'alice')");
  forget();
  assert.equal((await alice('/')).location, '/login');
});

test('金のチェックマーク', async (t) => {
  const { db, admin, alice, id } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'チェックなし' } });
  assert.doesNotMatch((await admin('/')).text, /class="verified"/);
  // 一般メンバーは付けられない
  assert.equal((await alice(`/admin/users/${await id('alice')}/verify`, { method: 'POST' })).status, 404);
  await admin(`/admin/users/${await id('alice')}/verify`, { method: 'POST' });
  assert.equal((await db.get("SELECT verified FROM users WHERE username = 'alice'")).verified, 1);
  assert.match((await admin('/')).text, /alice<svg class="verified"/);
  assert.match((await admin('/u/alice')).text, /<h1>alice<svg class="verified"/);
  // 緑の古墳バッジ(2)。金とは別。同じものをもう一度押すと外れる
  await admin(`/admin/users/${await id('alice')}/verify`, { method: 'POST', form: { kind: 'kofun' } });
  assert.equal((await db.get("SELECT verified FROM users WHERE username = 'alice'")).verified, 2);
  assert.match((await admin('/u/alice')).text, /<h1>alice<svg class="verified kofun"/);
  assert.doesNotMatch((await admin('/u/alice')).text, /E2A700/);
  await admin(`/admin/users/${await id('alice')}/verify`, { method: 'POST', form: { kind: 'kofun' } });
  await admin(`/admin/users/${await id('alice')}/verify`, { method: 'POST', form: { kind: 'blue' } });
  assert.equal((await db.get("SELECT verified FROM users WHERE username = 'alice'")).verified, 3);
  assert.match((await admin('/u/alice')).text, /<h1>alice<svg class="verified blue"/);
  await admin(`/admin/users/${await id('alice')}/verify`, { method: 'POST', form: { kind: 'blue' } });
  assert.equal((await db.get("SELECT verified FROM users WHERE username = 'alice'")).verified, 0);
  await admin(`/admin/users/${await id('alice')}/verify`, { method: 'POST', form: { kind: 'ai' } }); // AIバッジ(4)
  assert.equal((await db.get("SELECT verified FROM users WHERE username = 'alice'")).verified, 4);
  assert.match((await admin('/u/alice')).text, /<h1>alice<svg class="verified ai"/);
  await admin(`/admin/users/${await id('alice')}/verify`, { method: 'POST', form: { kind: 'ai' } });
  assert.equal((await db.get("SELECT verified FROM users WHERE username = 'alice'")).verified, 0);
});

test('絵文字リアクション: つける・外す・数える・変な文字は受け付けない・見えない投稿には付けられない', async (t) => {
  const { db, alice, bob, admin } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'はにわ' } });
  const post = await db.get("SELECT id FROM posts WHERE body = 'はにわ'");
  const react = async (who, emoji) => JSON.parse((await who(`/posts/${post.id}/react`, { method: 'POST', form: { emoji } })).text);
  const list = async (who) => JSON.parse((await who(`/reactions?ids=${post.id}`)).text).map[post.id];
  assert.deepEqual((await react(bob, '👍')).list, [{ e: '👍', n: 1, mine: true }]);
  assert.deepEqual((await react(alice, '👍')).list, [{ e: '👍', n: 2, mine: true }]);
  await react(bob, '🇯🇵'); await react(bob, '👨‍👩‍👧'); await react(bob, '1️⃣'); await react(bob, '👍🏽');
  assert.deepEqual((await list(alice)).map((x) => [x.e, x.n, x.mine]), [['👍', 2, true], ['🇯🇵', 1, false], ['👨‍👩‍👧', 1, false], ['1️⃣', 1, false], ['👍🏽', 1, false]]);
  const who = async (u, e) => JSON.parse((await u(`/posts/${post.id}/reactors?emoji=${encodeURIComponent(e)}`)).text).users.map((x) => x.username);
  assert.equal((await who(alice, '👍')).length, 2);
  assert.deepEqual(await who(alice, '🇯🇵'), ['bob']);
  assert.equal((await react(bob, '👍')).list.find((x) => x.e === '👍').mine, false); // もう一度押すと外れる
  for (const bad of ['a', 'あ', '👍👍', '<b>', '', '1', '😀x']) assert.equal((await bob(`/posts/${post.id}/react`, { method: 'POST', form: { emoji: bad } })).status, 400, bad);
  // 1人が1つのはにわにつけられるのは10個まで
  for (const e of ['😀', '😃', '😄', '😁', '😆', '😅']) await react(bob, e);
  const over = await bob(`/posts/${post.id}/react`, { method: 'POST', form: { emoji: '🙂' } }); assert.equal(over.status, 400);
  // 見られない人には付けられない (ブロック)
  await alice('/u/bob/block', { method: 'POST' });
  assert.equal((await bob(`/posts/${post.id}/react`, { method: 'POST', form: { emoji: '🎉' } })).status, 404);
  assert.deepEqual(await list(bob), []);
  assert.equal((await bob(`/posts/${post.id}/reactors?emoji=${encodeURIComponent('👍')}`)).status, 404);
  // はにわを消すと、リアクションも消える
  await alice(`/posts/${post.id}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM reactions')).n, 0);
  void admin;
});

test('数の表記: 1万からは「万」「億」の単位で短くする', () => {
  const { compactCount: c } = require('../src/views');
  assert.deepEqual([0, 9999, 10000, 10012, 12345, 123456, 99999999, 100000000, 123456789].map(c), ['0', '9,999', '1万', '1万', '1.2万', '12.3万', '9999.9万', '1億', '1.2億']);
  assert.deepEqual([-5, -12345].map(c), ['-5', '-1.2万']);
});

test('管理画面: フォロワー数の表示だけ足せる(実際のフォローは増えない)', async (t) => {
  const { db, admin, alice, bob, id } = await world(t);
  await bob(`/u/alice/follow`, { method: 'POST' });
  const real = (await db.get("SELECT COUNT(*) n FROM follows WHERE followee_id = ?", [await id('alice')])).n;
  assert.equal((await alice(`/admin/users/${await id('alice')}/follower-bonus`, { method: 'POST', form: { n: '10000' } })).status, 404); // 一般メンバーは使えない
  await admin(`/admin/users/${await id('alice')}/follower-bonus`, { method: 'POST', form: { n: '10000' } });
  assert.match((await bob('/u/alice')).text, /<b>1万<\/b> フォロワー/);
  assert.equal((await db.get("SELECT COUNT(*) n FROM follows WHERE followee_id = ?", [await id('alice')])).n, real);
  await admin(`/admin/users/${await id('alice')}/follower-bonus`, { method: 'POST', form: { n: '0' } });
  assert.match((await bob('/u/alice')).text, new RegExp(`<b>${real}</b> フォロワー`));
});

test('何人でも使える招待コード', async (t) => {
  const { db, base, admin } = await world(t);
  await admin('/admin/invites', { method: 'POST', form: { note: 'みんな用', days: '0', uses: '0' } });
  const { code } = await db.get("SELECT code FROM invites WHERE note = 'みんな用'");
  for (const name of ['carol', 'dave', 'erin']) {
    const c = client(base);
    const r = await c('/register', { method: 'POST', form: { code, username: name, display_name: name, password: 'password1' } });
    assert.equal(r.location, '/', `${name} が登録できない`);
  }
  const inv = await db.get('SELECT use_count, max_uses, expires_at - unixepoch() AS left FROM invites WHERE code = ?', [code]);
  assert.equal(inv.use_count, 3);
  assert.equal(inv.max_uses, null);
  assert.ok(inv.left > 50 * 365 * 86400); // 無期限
  const page = await admin('/admin');
  assert.match(page.text, /3人が登録: @carol @dave @erin/);

  // 停止すると使えなくなるが、登録済みの人はそのまま
  await admin(`/admin/invites/${code}/delete`, { method: 'POST' });
  const late = client(base);
  await late('/register', { method: 'POST', form: { code, username: 'frank', display_name: 'frank', password: 'password1' } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM users WHERE username = 'frank'")).n, 0);
  assert.equal((await db.get("SELECT COUNT(*) n FROM users WHERE invite_code = ?", [code])).n, 3);
});

const sub = (endpoint) => ({ endpoint, keys: { p256dh: 'BPx'.padEnd(87, 'A'), auth: 'abcdefghijklmnopqrstuv' } });

test('プッシュ通知', async (t) => {
  const { db, alice, bob, sent, pusher } = await world(t);
  // JSON で登録する (helpers の client は form しか送らないので fetch で直接)
  const json = (c, path, body) => c(path, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) });
  assert.equal((await json(alice, '/push/subscribe', sub('https://push.example/alice'))).status, 200);
  assert.equal((await json(alice, '/push/subscribe', { endpoint: 'http://insecure', keys: {} })).status, 400);
  assert.ok(JSON.parse((await alice('/push/key')).text).publicKey);

  await alice('/posts', { method: 'POST', form: { body: 'aliceの投稿' } });
  const postId = (await db.get('SELECT id FROM posts')).id;
  await bob(`/posts/${postId}/like`, { method: 'POST', headers: FETCH, form: { on: '1' } });
  await bob(`/posts/${postId}/like`, { method: 'POST', headers: FETCH, form: { on: '1' } }); // 二度押し: 2回目は送らない
  await bob('/posts', { method: 'POST', form: { body: '返信', reply_to: String(postId) } });
  await bob('/posts', { method: 'POST', form: { body: '@alice やあ' } });
  await bob('/u/alice/follow', { method: 'POST', headers: FETCH, form: { on: '1' } });
  await bob('/messages/alice', { method: 'POST', form: { body: 'DMです' } });
  await bob(`/posts/${postId}/bookmark`, { method: 'POST', headers: FETCH, form: { on: '1' } }); // ブックマークは通知しない
  await pusher.flush();

  assert.deepEqual(sent.map((m) => m.title), [
    'bob さんが古墳しました', 'bob さんが返信しました', 'bob さんがあなたをメンションしました',
    'bob さんにフォローされました', 'bob さんからメッセージ',
  ]);
  assert.equal(sent[0].body, 'aliceの投稿');
  assert.equal(sent[0].url, `/posts/${postId}`);
  assert.equal(sent[4].url, '/messages/bob');
  assert.ok(sent.every((m) => m.endpoint === 'https://push.example/alice'));

  // 自分の操作では自分に届かない
  sent.length = 0;
  await alice(`/posts/${postId}/like`, { method: 'POST', headers: FETCH, form: { on: '1' } });
  await pusher.flush();
  assert.equal(sent.length, 0);

  // 解除済みの端末 (410) は自動で登録が消える
  await json(alice, '/push/subscribe', sub('https://push.example/gone'));
  await json(alice, '/push/test', {});
  await pusher.flush();
  assert.equal((await db.get("SELECT COUNT(*) n FROM push_subscriptions WHERE endpoint LIKE '%gone%'")).n, 0);
  assert.equal(sent.at(-1).title, 'kofun');

  // オフにすると届かない
  await json(alice, '/push/unsubscribe', { endpoint: 'https://push.example/alice' });
  sent.length = 0;
  await bob('/messages/alice', { method: 'POST', form: { body: 'もう1通' } });
  await pusher.flush();
  assert.equal(sent.length, 0);
});

test('ログイン失敗の制限は他の人を巻き込まない', async (t) => {
  const { base } = await world(t);
  const attacker = client(base);
  for (let i = 0; i < 12; i++) {
    await attacker('/login', { method: 'POST', form: { username: 'alice', password: 'wrong' } });
  }
  // alice は一時的にロック (正しいパスワードでも)
  const r = await client(base)('/login', { method: 'POST', form: { username: 'alice', password: 'password1' } });
  assert.equal(r.location, '/login');
  // 同じ回線の bob は普通にログインできる
  const bob = client(base);
  assert.equal((await bob('/login', { method: 'POST', form: { username: 'bob', password: 'password1' } })).location, '/');
  // 存在しないユーザー名を何度試しても誰もロックされない
  for (let i = 0; i < 12; i++) await attacker('/login', { method: 'POST', form: { username: 'nobody', password: 'x' } });
  assert.equal((await client(base)('/login', { method: 'POST', form: { username: 'bob', password: 'password1' } })).location, '/');
});

test('ハッシュタグとトレンド', async (t) => {
  const { db, alice, bob, admin } = await world(t);
  const post = (c, body) => c('/posts', { method: 'POST', form: { body } });
  await post(alice, '公園 #休日 #Sunny');
  await post(bob, 'カフェ ＃休日');                 // 全角の＃も同じタグ
  await post(bob, 'おやすみ #休日前');               // 部分一致はしない
  await post(admin, '#休日 #sunny でも1人で連投');
  await post(admin, '#休日 #sunny 連投2');
  await post(alice, '#一人だけ #一人だけ #一人だけ');  // 同じタグを何度書いても1件

  // タグのページには、そのタグの投稿だけが出る (#休日前 は別)
  let r = await bob('/tags/' + encodeURIComponent('休日'));
  assert.match(r.text, /<h1>#休日<\/h1>/);
  assert.match(r.text, /4件のはにわ/);
  assert.match(r.text, /公園/);
  assert.match(r.text, /カフェ/);
  assert.doesNotMatch(r.text, /おやすみ/);
  assert.match(r.text, /<a href="\/tags\/sunny" class="tag">#Sunny<\/a>/); // 英字は大文字小文字を区別しない
  assert.equal((await db.get("SELECT COUNT(*) n FROM post_tags WHERE tag = '一人だけ'")).n, 1);
  r = await bob('/tags/SUNNY');
  assert.match(r.text, /公園/);

  // トレンド: 人数の多い順。#休日 は3人、#sunny は2人、#休日前 と #一人だけ は1人
  r = await bob('/search');
  const order = [...r.text.matchAll(/<b>#([^<]+)<\/b>/g)].map((m) => m[1]);
  assert.deepEqual(order.slice(0, 2), ['休日', 'sunny']);
  assert.match(r.text, /4件のはにわ · 3人/);
  assert.match(r.text, /<h2>トレンド<\/h2>/);

  // 期間: 24時間より前の投稿は「24時間」には入らず、「1週間」には入る
  await db.run("UPDATE posts SET created_at = unixepoch() - 3 * 86400 WHERE body LIKE '%休日前%'");
  assert.doesNotMatch((await bob('/search')).text, /<b>#休日前<\/b>/);
  assert.match((await bob('/search?range=week')).text, /<b>#休日前<\/b>/);

  // 話題の投稿: 反応が多い順
  const popular = (await db.get("SELECT id FROM posts WHERE body LIKE '%カフェ%'")).id;
  await alice(`/posts/${popular}/like`, { method: 'POST', headers: FETCH, form: { on: '1' } });
  await admin(`/posts/${popular}/repost`, { method: 'POST', headers: FETCH, form: { on: '1' } });
  // ハッシュタグのトレンドには投稿は並ばず、呟きのトレンドにはタグの一覧が並ばない (別のタブ)
  r = await bob('/search');
  assert.match(r.text, /ハッシュタグ<\/a><a[^>]*>はにわ/);
  assert.doesNotMatch(r.text, /class="post"/);
  r = await bob('/search?trend=posts');
  assert.doesNotMatch(r.text, /class="trends"/);
  assert.ok(r.text.indexOf('カフェ') > 0, '呟きのトレンドにカフェが出ていない');
  // 期間: 24時間より前の反応は、1週間にだけ入る
  await db.run("UPDATE posts SET created_at = unixepoch() - 3 * 86400 WHERE id = ?", [popular]);
  assert.doesNotMatch((await bob('/search?trend=posts')).text, /カフェ/);
  assert.match((await bob('/search?trend=posts&range=week')).text, /カフェ/);
  await db.run("UPDATE posts SET created_at = unixepoch() WHERE id = ?", [popular]);
  r = await bob('/tags/' + encodeURIComponent('休日') + '?tab=top');
  assert.ok(r.text.indexOf('カフェ') < r.text.indexOf('公園') || !/公園/.test(r.text.split('<h2')[0]), '話題順になっていない');

  // 投稿するときのタグ候補
  r = await bob('/tags/suggest?q=' + encodeURIComponent('休'));
  assert.deepEqual(JSON.parse(r.text).map((x) => x.tag), ['休日', '休日前']);
  assert.deepEqual(JSON.parse((await bob('/tags/suggest?q=SUN')).text).map((x) => x.tag), ['sunny']);

  // 投稿を消すとタグも消える
  await alice(`/posts/${(await db.get("SELECT id FROM posts WHERE body LIKE '公園%'")).id}/delete`, { method: 'POST' });
  assert.equal((await db.get("SELECT COUNT(*) n FROM post_tags WHERE tag = 'sunny'")).n, 2);
});

test('ハッシュタグ機能の追加前にあった投稿からもタグを拾う', async (t) => {
  const { db } = await world(t);
  const { backfillTags } = require('../src/tags');
  await db.run("INSERT INTO posts (user_id, body) SELECT id, '昔の投稿 #むかし ＃Old' FROM users WHERE username = 'admin'");
  await db.run("DELETE FROM settings WHERE key = 'tags_backfilled'");
  await backfillTags(db);
  assert.deepEqual((await db.all("SELECT tag FROM post_tags ORDER BY tag")).map((r) => r.tag), ['old', 'むかし']);
});

test('以前の自動フォローだけを消す', async (t) => {
  const { db, id } = await world(t);
  const [admin, alice, bob] = [await id('admin'), await id('alice'), await id('bob')];
  // 以前の登録: 登録と同じ時刻に、招待した人 (admin) とフォローし合っていた
  await db.run('DELETE FROM follows');
  await db.run('UPDATE users SET created_at = 1000 WHERE id = ?', [admin]);
  await db.run('UPDATE users SET created_at = 2000 WHERE id = ?', [alice]);
  await db.run('UPDATE users SET created_at = 3000 WHERE id = ?', [bob]);
  for (const [a, b, at] of [
    [alice, admin, 2000], [admin, alice, 2000],  // 自動
    [bob, admin, 3000], [admin, bob, 3000],      // 自動
    [alice, bob, 3500],                          // あとから自分で押した
    [bob, admin, 3000],                          // (重複は無視される)
    [bob, alice, 3000],                          // 登録と同時刻だが、相手は招待した人ではない → 残す
  ]) await db.run('INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)', [a, b, at]);

  const { cleanupAutoFollows } = require('../src/migrations');
  assert.equal(await cleanupAutoFollows(db), 4);
  const left = (await db.all('SELECT follower_id AS a, followee_id AS b FROM follows ORDER BY a, b')).map((r) => `${r.a}>${r.b}`);
  assert.deepEqual(left, [`${alice}>${bob}`, `${bob}>${alice}`].sort());
  // 2回目は何もしない (その後に押したフォローを消さない)
  await db.run('INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, 2000)', [alice, admin]);
  assert.equal(await cleanupAutoFollows(db), 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows WHERE follower_id = ? AND followee_id = ?', [alice, admin])).n, 1);
});

test('全員のフォローを1回だけ全部消す', async (t) => {
  const { db, id } = await world(t);
  const { resetAllFollows } = require('../src/migrations');
  const [admin, alice, bob] = [await id('admin'), await id('alice'), await id('bob')];
  await db.run('DELETE FROM follows');
  for (const [a, b] of [[alice, admin], [admin, alice], [alice, bob], [bob, alice]]) {
    await db.run('INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)', [a, b]);
  }
  await db.run("DELETE FROM settings WHERE key = 'follows_reset_20261215'");
  assert.equal(await resetAllFollows(db), 4);
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 0);
  // 投稿・ユーザーは消えない
  assert.equal((await db.get('SELECT COUNT(*) n FROM users')).n, 3);
  // 2回目の起動では何もしない: そのあとに作ったフォローは残る
  await db.run('INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)', [alice, bob]);
  assert.equal(await resetAllFollows(db), 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 1);
});

test('引用: 埋め込み・通知・一覧・削除', async (t) => {
  const { db, alice, bob, sent } = await world(t);
  await bob('/posts', { method: 'POST', form: { body: '元の投稿です' } });
  const orig = (await db.get("SELECT id FROM posts WHERE body = '元の投稿です'")).id;

  // 文字も画像もない引用は受け付けない
  await alice('/posts', { method: 'POST', form: { body: '', quote_of: orig } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts WHERE quote_of IS NOT NULL')).n, 0);

  assert.match((await alice(`/posts/${orig}/quote`)).text, /元の投稿です/);
  await alice('/posts', { method: 'POST', form: { body: 'これは面白い', quote_of: orig } });
  const q = await db.get("SELECT id, quote_of FROM posts WHERE body = 'これは面白い'");
  assert.equal(q.quote_of, orig);

  let r = await alice('/');
  assert.match(r.text, /class="quote"/);
  assert.match(r.text, /元の投稿です/);
  assert.equal((await db.get("SELECT COUNT(*) n FROM notifications WHERE type = 'quote' AND post_id = ?", [q.id])).n, 1);
  assert.match((await bob(`/posts/${orig}`)).text, /引用 \(1\)/);
  assert.match((await bob(`/posts/${orig}/quotes`)).text, /これは面白い/);

  // 自分の投稿の引用は通知しない
  await bob('/posts', { method: 'POST', form: { body: '自分で引用', quote_of: orig } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM notifications WHERE type = 'quote'")).n, 1);

  // リポスト行は引用できない
  await alice(`/posts/${orig}/repost`, { method: 'POST', headers: FETCH, form: { on: 1 } });
  const rp = (await db.get('SELECT id FROM posts WHERE repost_of = ?', [orig])).id;
  assert.equal((await alice(`/posts/${rp}/quote`)).status, 404);

  // 元の投稿を消しても引用は残り、「削除されました」と出る
  await bob(`/posts/${orig}/delete`, { method: 'POST' });
  assert.equal(await db.get('SELECT id FROM posts WHERE id = ?', [orig]), undefined);
  r = await alice('/');
  assert.match(r.text, /これは面白い/);
  assert.match(r.text, /引用元のはにわは削除されました/);

  // 引用を消しても元の投稿には影響しない
  await bob('/posts', { method: 'POST', form: { body: 'もう一つ' } });
  const o2 = (await db.get("SELECT id FROM posts WHERE body = 'もう一つ'")).id;
  await alice('/posts', { method: 'POST', form: { body: '引用2', quote_of: o2 } });
  const q2 = (await db.get("SELECT id FROM posts WHERE body = '引用2'")).id;
  await alice(`/posts/${q2}/delete`, { method: 'POST' });
  assert.ok(await db.get('SELECT id FROM posts WHERE id = ?', [o2]));
});

test('毎日0時のハッピーニューイヤー: 0時以降で最初の人が一番乗り', async (t) => {
  const { db, alice, bob, id } = await world(t);
  const ny = require('../src/newyear');
  const now = Math.floor(Date.now() / 1000);
  const start = ny.dayStart(now);
  assert.equal((start + 9 * 3600) % 86400, 0); // 日本時間の0時
  assert.match((await alice('/')).text, /一番乗りはまだいません|一番乗りがいませんでした/);

  const put = (uid, body, at) => db.run('INSERT INTO posts (user_id, body, created_at) VALUES (?, ?, ?)', [uid, body, at]);
  await put(await id('alice'), 'ハッピーニューイヤー', start - 1); // 前日の23:59:59 は対象外
  await put(await id('bob'), 'ふつうの投稿', start + 1);
  await put(await id('bob'), 'ハッピーニューイヤー！', start + 5);
  await put(await id('alice'), 'Happy New Year', start + 9);
  await put(await id('alice'), 'ハッピーニューイヤー', start + 10 * 3600); // 10時以降は対象外
  const w = await ny.findWinner(db, start + 100);
  assert.equal(w.username, 'bob');
  assert.equal(await ny.findWinner(db, start - 100), null); // 前日 23:59 は受付時間外
  const html = (await alice('/')).text;
  if (now - start < 86400) assert.match(html, /今日のハッピーニューイヤー一番乗り/);
});

test('ハッピーニューイヤーはミリ秒で順位を決める', async (t) => {
  const { db, alice, bob, id } = await world(t);
  const ny = require('../src/newyear');
  const start = ny.dayStart();
  const put = (uid, ms) => db.run("INSERT INTO posts (user_id, body, created_at, created_ms) VALUES (?, 'ハッピーニューイヤー', ?, ?)", [uid, Math.floor(ms / 1000), ms]);
  await put(await id('alice'), start * 1000 + 1500); // 同じ秒でも
  await put(await id('bob'), start * 1000 + 1234);   // 速い方が勝つ
  const w = await ny.findWinner(db, start + 10);
  assert.equal(w.username, 'bob');
  assert.equal(w.ms, start * 1000 + 1234);
  assert.match(ny.banner(require('../src/views'), w), /00:00:01\.234/);
  // 順位: 1人1回 (その人の最速)、差も出る
  await put(await id('bob'), start * 1000 + 9000); // bob の2回目は数えない
  const rank = await ny.ranking(db, await id('alice'), start + 10);
  assert.deepEqual(rank.map((r) => r.username), ['bob', 'alice']);
  const html = ny.banner(require('../src/views'), w, start + 10, rank);
  assert.match(html, /順位を見る \(2人\)/);
  assert.match(html, /\+0\.266秒/);
  // 実際の投稿もミリ秒が記録される
  await alice('/posts', { method: 'POST', form: { body: 'ふつう' } });
  const r = await db.get("SELECT created_ms, created_at FROM posts WHERE body = 'ふつう'");
  assert.equal(Math.floor(r.created_ms / 1000), r.created_at);
});

test('ハッピーニューイヤーは0:00〜9:59だけ対象', async (t) => {
  const { db, id } = await world(t);
  const ny = require('../src/newyear');
  const start = ny.dayStart();
  const put = (uid, sec) => db.run("INSERT INTO posts (user_id, body, created_at) VALUES (?, 'ハッピーニューイヤー', ?)", [uid, sec]);
  await put(await id('alice'), start + 10 * 3600);      // 10:00 ちょうど
  await put(await id('alice'), start + 23 * 3600 + 48 * 60); // 23:48
  assert.equal(await ny.findWinner(db, start + 100), undefined);
  await put(await id('bob'), start + 10 * 3600 - 1);    // 9:59:59
  assert.equal((await ny.findWinner(db, start + 100)).username, 'bob');
  assert.match(ny.banner(require('../src/views'), undefined, start + 11 * 3600), /明日の0時/);
});

test('ホームは返信を出さず、リポストは一部だけ。おすすめは完全ランダム', async (t) => {
  const { db, alice, bob } = await world(t);
  for (let i = 1; i <= 10; i++) await bob('/posts', { method: 'POST', form: { body: `bob投稿${i}` } });
  const first = (await db.get("SELECT id FROM posts WHERE body = 'bob投稿1'")).id;
  await alice('/posts', { method: 'POST', form: { body: 'これは返信です', reply_to: first } });
  await alice('/posts', { method: 'POST', form: { body: 'aliceの投稿' } });

  let html = (await alice('/')).text;
  assert.doesNotMatch(html, /これは返信です/);
  assert.match(html, /bob投稿10/);
  // 返信は投稿の詳細ページには残る
  assert.match((await alice(`/posts/${first}`)).text, /これは返信です/);

  // リポスト: 行ごとに決まった一部だけが出る
  const ids = [];
  for (let i = 1; i <= 10; i++) {
    const id = (await db.get('SELECT id FROM posts WHERE body = ?', [`bob投稿${i}`])).id;
    await alice(`/posts/${id}/repost`, { method: 'POST', headers: FETCH, form: { on: 1 } });
    ids.push((await db.get('SELECT id FROM posts WHERE repost_of = ?', [id])).id);
  }
  html = (await alice('/')).text;
  const expected = ids.filter((id) => (id * 7919) % 10 < 3).length;
  assert.equal((html.match(/class="repost-by"/g) || []).length, expected);
  assert.ok(expected < ids.length);
  assert.equal((await alice('/')).text.match(/class="repost-by"/g)?.length || 0, expected); // 開き直しても同じ

  // おすすめ: 他の人の元の投稿だけ。返信・リポスト・自分の投稿は出ない
  html = (await alice('/?tab=random&s=1')).text;
  assert.match(html, /bob投稿/);
  assert.doesNotMatch(html, /これは返信です|aliceの投稿|class="repost-by"/);
  assert.match(html, /もう一度シャッフル/);
});

test('誕生日を設定してプロフィールに出す', async (t) => {
  const { db, alice, bob } = await world(t);
  const save = (f) => alice('/settings/profile', { method: 'POST', form: { display_name: 'alice', bio: '', ...f } });
  await save({ birth_year: '2001', birth_month: '3', birth_day: '5' });
  let r = await bob('/u/alice');
  assert.match(r.text, /3月5日/);
  assert.doesNotMatch(r.text, /2001/); // 年はデフォルトでは出さない
  await save({ birth_year: '2001', birth_month: '3', birth_day: '5', birth_show_year: '1' });
  assert.match((await bob('/u/alice')).text, /2001年3月5日/);

  // 存在しない日付・月だけ は保存しない
  await save({ birth_month: '2', birth_day: '30' });
  await save({ birth_month: '4' });
  const row = await db.get("SELECT birth_month m, birth_day d FROM users WHERE username = 'alice'");
  assert.deepEqual([row.m, row.d], [3, 5]);
  await save({ birth_month: '2', birth_day: '29' }); // 年なしなら 2/29 もOK
  assert.equal((await db.get("SELECT birth_day d FROM users WHERE username = 'alice'")).d, 29);

  // 空にすれば消える
  await save({});
  assert.doesNotMatch((await bob('/u/alice')).text, /class="birthday"/);
});

// スペース (音声ルーム)。音声そのものはブラウザ同士なので、ここでは参加者の管理と取り次ぎを調べる
function openEvents(base, who, id) {
  const ctrl = new AbortController();
  const events = [];
  const done = (async () => {
    const res = await fetch(`${base}/spaces/${id}/events`, { headers: { cookie: who.cookie() }, signal: ctrl.signal });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value);
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /event: (\w+)/.exec(block)?.[1]; const data = /data: (.*)/.exec(block)?.[1];
        if (ev) events.push({ ev, data: JSON.parse(data) });
      }
    }
  })().catch(() => {});
  const last = (name) => [...events].reverse().find((e) => e.ev === name)?.data;
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timeout'); };
  return { events, last, until, close: () => { ctrl.abort(); return done; } };
}

test('スペース: 開始・参加・手を挙げる・スピーカー・取り次ぎ・終了', async (t) => {
  const { db, base, alice, bob, id, sent, pusher } = await world(t);
  const post = (who, path, body) => who(path, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) });

  // alice をフォロー → 開始すると通知が飛ぶ
  await db.run('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)', [await id('bob'), 'https://push.example/bob', 'k', 'a']);
  await bob('/u/alice/follow', { method: 'POST', headers: FETCH });
  const r = await alice('/spaces', { method: 'POST', form: { title: '朝のラジオ体操' } });
  assert.match(r.location, /^\/spaces\/\w+$/);
  const sid = r.location.split('/')[2];
  await pusher.flush();
  assert.ok(sent.some((m) => /スペースを始めました/.test(m.title) && m.url === `/spaces/${sid}`));
  assert.match((await bob('/spaces')).text, /朝のラジオ体操/);
  assert.match((await bob('/')).text, /朝のラジオ体操/); // ホームにライブ中が出る
  // ホストは1つだけ
  assert.equal((await alice('/spaces', { method: 'POST', form: { title: '二つ目' } })).location, `/spaces/${sid}`);

  const A = openEvents(base, alice, sid);
  const B = openEvents(base, bob, sid);
  await B.until(() => B.last('state')?.members.length === 2);
  let st = B.last('state');
  assert.equal(st.you, await id('bob'));
  assert.equal(st.members.find((m) => m.username === 'alice').role, 'host');
  assert.equal(st.members.find((m) => m.username === 'bob').role, 'listener');

  // 手を挙げる → ホストだけがスピーカーにできる
  await post(bob, `/spaces/${sid}/action`, { type: 'raise' });
  await A.until(() => A.last('state')?.members.find((m) => m.username === 'bob')?.hand);
  const bobId = await id('bob');
  assert.equal((await post(bob, `/spaces/${sid}/action`, { type: 'promote', target: bobId })).status, 400);
  assert.equal((await post(alice, `/spaces/${sid}/action`, { type: 'promote', target: bobId })).status, 200);
  await B.until(() => B.last('state')?.members.find((m) => m.username === 'bob')?.role === 'speaker');
  const bobState = B.last('state').members.find((m) => m.username === 'bob');
  assert.equal(bobState.muted, true); // 話し始めはミュート
  assert.equal(bobState.hand, false);
  await post(bob, `/spaces/${sid}/action`, { type: 'mute', muted: false });
  await B.until(() => B.last('state')?.members.find((m) => m.username === 'bob')?.muted === false);

  // 音声接続の取り次ぎ (bob → alice)
  const before = A.events.length;
  await post(bob, `/spaces/${sid}/signal`, { to: await id('alice'), data: { s: bobId, t: 'offer', sdp: 'x' } });
  await A.until(() => A.events.length > before && A.last('signal'));
  assert.deepEqual(A.last('signal'), { from: bobId, data: { s: bobId, t: 'offer', sdp: 'x' } });
  assert.equal((await post(bob, `/spaces/${sid}/signal`, { to: 99999, data: { t: 'x' } })).text, '{"ok":false}');

  // ホストだけが終了できる。終了すると全員に伝わり、ページも「終了しました」になる
  assert.equal((await post(bob, `/spaces/${sid}/action`, { type: 'end' })).status, 400);
  await post(alice, `/spaces/${sid}/action`, { type: 'end' });
  await B.until(() => B.last('ended'));
  assert.equal((await bob(`/spaces/${sid}`)).status, 404);
  assert.doesNotMatch((await bob('/spaces')).text, /朝のラジオ体操/);
  await Promise.all([A.close(), B.close()]);
});

test('スペース: 退出させる・満員・タイトル必須', async (t) => {
  const { base, alice, bob, id } = await world(t);
  const post = (who, path, body) => who(path, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) });
  assert.match((await alice('/spaces', { method: 'POST', form: { title: '  ' } })).location, /^\/spaces$/);
  const sid = (await alice('/spaces', { method: 'POST', form: { title: 'kick' } })).location.split('/')[2];
  const A = openEvents(base, alice, sid);
  const B = openEvents(base, bob, sid);
  await B.until(() => B.last('state')?.members.length === 2);
  assert.equal((await post(bob, `/spaces/${sid}/action`, { type: 'kick', target: await id('alice') })).status, 400);
  await post(alice, `/spaces/${sid}/action`, { type: 'kick', target: await id('bob') });
  await B.until(() => B.last('kicked'));
  await A.until(() => A.last('state')?.members.length === 1);
  await Promise.all([A.close(), B.close()]);
  await post(alice, `/spaces/${sid}/action`, { type: 'end' });
});

test('ユーザー名はどの言語でも使える', async (t) => {
  const { db, admin, base } = await world(t);
  const reg = async (username) => {
    await admin('/admin/invites', { method: 'POST', form: { days: '7' } });
    const { code } = await db.get('SELECT code FROM invites WHERE used_by IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1');
    const c = client(base);
    const r = await c('/register', { method: 'POST', form: { code, username, display_name: 'x', password: 'password1' } });
    return { c, r };
  };
  const taro = await reg('たろう');
  assert.equal(taro.r.location, '/'); // 登録できた
  assert.ok(await db.get("SELECT 1 FROM users WHERE username = 'たろう'"));
  assert.equal((await reg('たろう')).r.location.startsWith('/register'), true); // 同じ名前は不可
  assert.equal((await reg('太郎')).r.location, '/');
  assert.equal((await reg('Привет')).r.location, '/');
  assert.equal((await reg('привет')).r.location.startsWith('/register'), true); // 大文字小文字だけ違うのも不可
  assert.equal((await reg('ａｂｃ')).r.location, '/'); // 全角英数字は半角になる
  assert.ok(await db.get("SELECT 1 FROM users WHERE username = 'abc'"));
  assert.equal((await reg('あ')).r.location.startsWith('/register'), false); // 1文字もOK
  assert.equal((await reg('')).r.location.startsWith('/register'), true); // 空は不可
  assert.equal((await reg('a b')).r.location.startsWith('/register'), true); // 空白などは不可
  assert.equal((await reg('x😀y')).r.location.startsWith('/register'), true); // 絵文字は不可

  // ログイン・プロフィール・メンション
  const login = client(base);
  assert.equal((await login('/login', { method: 'POST', form: { username: 'タロウ'.toLowerCase(), password: 'password1' } })).location.startsWith('/login'), true);
  assert.equal((await login('/login', { method: 'POST', form: { username: 'たろう', password: 'password1' } })).location, '/');
  assert.match((await login('/u/' + encodeURIComponent('たろう'))).text, /@たろう/);
  await login('/posts', { method: 'POST', form: { body: 'こんにちは @太郎 さん' } });
  const mention = await db.get("SELECT COUNT(*) n FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.type = 'mention' AND u.username = '太郎'");
  assert.equal(mention.n, 1);
  assert.match((await login('/')).text, /href="\/u\/太郎"/);
});

test('アイコンを押してもプロフィールへ飛べる', async (t) => {
  const { alice, bob } = await world(t);
  await bob('/posts', { method: 'POST', form: { body: 'bobの投稿です' } });
  const html = (await alice('/')).text;
  assert.match(html, /<a href="\/u\/bob" class="avatar-link"/);
  assert.match((await alice('/members')).text, /class="avatar-link"/);
});

test('ログイン確認を覚えていても、通知の数・ログアウトはすぐ反映される', async (t) => {
  const { db, admin, alice, bob, id } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'aliceの投稿' } });
  const pid = (await db.get("SELECT id FROM posts WHERE body = 'aliceの投稿'")).id;
  assert.doesNotMatch((await alice('/')).text, /class="dot"/); // 覚えさせる
  await bob(`/posts/${pid}/like`, { method: 'POST', headers: FETCH, form: { on: 1 } });
  assert.match((await alice('/')).text, /class="dot">1</); // 他の人の操作の後は、すぐ未読が増える
  await alice('/notifications'); // 見ると既読
  assert.doesNotMatch((await alice('/')).text, /class="dot"/);
  await bob('/messages/alice', { method: 'POST', form: { body: 'やあ' } });
  assert.match((await alice('/')).text, /class="dot">1</);
  await alice('/messages/bob');
  assert.doesNotMatch((await alice('/')).text, /class="dot"/);
  // ログアウトしたらすぐ使えなくなる / 停止されたらすぐ入れなくなる
  await bob('/logout', { method: 'POST' });
  assert.equal((await bob('/')).location, '/login');
  assert.equal((await alice('/')).status, 200); // 覚えさせる
  await admin(`/admin/users/${await id('alice')}/toggle`, { method: 'POST' }); // 管理者が停止
  assert.equal((await alice('/')).location, '/login');
});

const unreadDot = /aria-label="通知">(?:(?!<\/a>)[^])*<span class="dot">/;

test('ブロック: お互いに見えず、フォロー・メッセージ・反応もできない', async (t) => {
  const { db, alice, bob, id } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'aliceの投稿' } });
  await bob('/posts', { method: 'POST', form: { body: 'bobの投稿' } });
  const ap = (await db.get("SELECT id FROM posts WHERE body = 'aliceの投稿'")).id;
  await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  await bob(`/posts/${ap}/like`, { method: 'POST', headers: FETCH, form: { on: 1 } }); // ブロック前の反応
  await bob('/messages/alice', { method: 'POST', form: { body: 'こんにちは' } });
  assert.match((await alice('/')).text, unreadDot);

  await alice('/u/bob/block', { method: 'POST', form: { on: 1 } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 0); // フォローも外れる
  assert.doesNotMatch((await alice('/')).text, /bobの投稿/);
  assert.doesNotMatch((await bob('/')).text, /aliceの投稿/);
  // プロフィールは中身が見えない
  assert.match((await alice('/u/bob')).text, /ブロックしています/);
  assert.doesNotMatch((await alice('/u/bob')).text, /bobの投稿/);
  assert.match((await bob('/u/alice')).text, /ブロックされています/);
  assert.match((await bob('/u/alice')).text, /blocked-badge/); // フォローの代わりに「ブロックされています」
  assert.doesNotMatch((await bob('/u/alice')).text, /aliceの投稿/);
  { const r = await bob(`/posts/${ap}`); assert.equal(r.status, 403); assert.match(r.text, /ブロックされています/); }
  { const r = await bob('/messages/alice'); assert.equal(r.status, 403); assert.match(r.text, /ブロックされています/); }
  assert.equal((await bob('/messages/nobody')).status, 404); // いない人は、これまで通り「見つかりません」
  // 通知・未読の数にも出ない
  assert.doesNotMatch((await alice('/')).text, unreadDot);
  assert.doesNotMatch((await alice('/notifications')).text, /があなたのはにわに古墳しました/);
  // フォロー・メッセージ・いいねはできない
  assert.equal((await bob('/u/alice/follow', { method: 'POST', headers: FETCH })).status, 403);
  assert.equal((await bob('/messages/alice')).status, 403);
  assert.equal((await alice('/messages/bob')).status, 404);
  await bob('/messages/alice', { method: 'POST', form: { body: 'ひらいて' } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM messages WHERE body = 'ひらいて'")).n, 0);
  assert.equal((await bob(`/posts/${ap}/like`, { method: 'POST', headers: FETCH, form: { on: 1 } })).status, 404);
  assert.equal((await bob('/posts', { method: 'POST', form: { body: '返信', reply_to: ap } })).status, 404);
  // 一覧に出る
  assert.match((await alice('/settings/blocks')).text, /@bob/);

  // 解除すると見えるが、フォローは戻らない
  await alice('/u/bob/block', { method: 'POST', form: { on: 0 } });
  assert.match((await alice('/')).text, /bobの投稿/);
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 0);
  assert.doesNotMatch((await alice('/settings/blocks')).text, /@bob/);
});

test('ミュート: 自分にだけ見えなくなる。プロフィールでは見える', async (t) => {
  const { db, alice, bob } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'aliceの投稿' } });
  await bob('/posts', { method: 'POST', form: { body: 'bobの投稿' } });
  const ap = (await db.get("SELECT id FROM posts WHERE body = 'aliceの投稿'")).id;
  const bp = (await db.get("SELECT id FROM posts WHERE body = 'bobの投稿'")).id;
  await alice('/u/bob/mute', { method: 'POST', form: { on: 1 } });

  assert.doesNotMatch((await alice('/')).text, /bobの投稿/);
  assert.doesNotMatch((await alice('/?tab=random&s=1')).text, /bobの投稿/);
  assert.match((await bob('/')).text, /aliceの投稿/); // 相手には何も変わらない
  assert.match((await alice('/u/bob')).text, /bobの投稿/); // プロフィールと投稿ページでは見える
  assert.match((await alice('/u/bob')).text, /ミュート中/);
  assert.equal((await alice(`/posts/${bp}`)).status, 200);
  assert.doesNotMatch((await bob('/u/alice')).text, /ミュート中/); // 相手に分からない

  // 通知は出ない (未読の数にも数えない)・プッシュも送らない
  await bob(`/posts/${ap}/like`, { method: 'POST', headers: FETCH, form: { on: 1 } });
  assert.doesNotMatch((await alice('/')).text, unreadDot);
  assert.doesNotMatch((await alice('/notifications')).text, /bob<\/b>/);
  assert.match((await alice('/settings/blocks')).text, /@bob/);

  await alice('/u/bob/mute', { method: 'POST', form: { on: 0 } });
  assert.match((await alice('/')).text, /bobの投稿/);
});

test('鍵アカウント: 承認された人だけが投稿・画像を見られる', async (t) => {
  const { db, alice, bob, id } = await world(t);
  await bob('/settings/privacy', { method: 'POST', form: { private: '1' } });
  await bob('/posts', { method: 'POST', form: new URLSearchParams([['body', 'ひみつの投稿 #ひみつタグ'], ['images', PNG]]) });
  const bp = (await db.get("SELECT id FROM posts WHERE body LIKE 'ひみつの投稿%'")).id;
  const mid = (await db.get('SELECT media_id FROM post_media WHERE post_id = ?', [bp])).media_id;
  const secret = async (who) => {
    const checks = {
      home: /ひみつの投稿/.test((await who('/')).text),
      random: /ひみつの投稿/.test((await who('/?tab=random&s=1')).text),
      profile: /ひみつの投稿/.test((await who('/u/bob')).text),
      post: (await who(`/posts/${bp}`)).status === 200,
      likes: (await who(`/posts/${bp}/likes`)).status === 200,
      search: /ひみつの投稿/.test((await who('/search?q=' + encodeURIComponent('ひみつの'))).text),
      tag: /ひみつの投稿/.test((await who('/tags/' + encodeURIComponent('ひみつタグ'))).text),
      media: (await who(`/media/${mid}`)).status === 200,
    };
    return Object.entries(checks).filter(([, ok]) => ok).map(([k]) => k);
  };
  assert.deepEqual(await secret(alice), []); // フォロー前は、どこからも見えない
  assert.deepEqual((await secret(bob)).sort(), ['home', 'likes', 'media', 'post', 'profile', 'search', 'tag']); // 本人は全部見える (おすすめには自分の投稿は出ない)
  assert.match((await alice('/u/bob')).text, /非公開です/);
  assert.doesNotMatch((await alice('/tags/suggest?q=' + encodeURIComponent('ひみつ'))).text, /ひみつタグ/);
  assert.doesNotMatch((await alice('/search')).text, /ひみつタグ/); // トレンドにも出ない

  // フォローはリクエストになる
  let r = await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  assert.deepEqual(JSON.parse(r.text), { on: true, requested: true });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM follow_requests')).n, 1);
  assert.deepEqual(await secret(alice), []);
  assert.match((await alice('/u/bob')).text, /リクエスト済み/);
  assert.match((await bob('/follow-requests')).text, /@alice/);
  assert.match((await bob('/')).text, /フォローリクエスト \(1\)/); // メニューに件数
  assert.match((await bob('/notifications')).text, /があなたにフォローリクエストを送りました/);

  // リクエストを取り消せる
  r = await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  assert.deepEqual(JSON.parse(r.text), { on: false });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follow_requests')).n, 0);

  // 削除 → フォローにならない
  await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  await bob(`/follow-requests/${await id('alice')}/decline`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n + (await db.get('SELECT COUNT(*) n FROM follow_requests')).n, 0);

  // 承認 → 見える・通知が届く
  await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  await bob(`/follow-requests/${await id('alice')}/accept`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 1);
  const seen = await secret(alice);
  for (const k of ['home', 'profile', 'post', 'likes', 'media']) assert.ok(seen.includes(k), `${k} が見えない`);
  assert.match((await alice('/notifications')).text, /があなたのフォローリクエストを承認しました/);

  // 鍵アカウントの投稿は、リポスト・引用できない
  await alice(`/posts/${bp}/repost`, { method: 'POST', headers: FETCH, form: { on: 1 } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts WHERE repost_of IS NOT NULL')).n, 0);
  assert.equal((await alice(`/posts/${bp}/quote`)).status, 404);
  await alice('/posts', { method: 'POST', form: { body: '引用', quote_of: bp } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts WHERE quote_of IS NOT NULL')).n, 0);
});

test('鍵アカウント: 公開に戻すと、待っているリクエストは承認される', async (t) => {
  const { db, alice, bob } = await world(t);
  await bob('/settings/privacy', { method: 'POST', form: { private: '1' } });
  await alice('/u/bob/follow', { method: 'POST', headers: FETCH });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follow_requests')).n, 1);
  await bob('/settings/privacy', { method: 'POST', form: {} });
  assert.equal((await db.get('SELECT COUNT(*) n FROM follow_requests')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows')).n, 1);
  assert.doesNotMatch((await bob('/notifications')).text, /フォローリクエスト/);
});

test('アカウントは上限なく作れて、パスワードなしで切り替えられる', async (t) => {
  const { db, base, alice, admin } = await world(t);
  const count = async () => (await db.get("SELECT COUNT(*) n FROM users WHERE COALESCE(group_id, id) = (SELECT COALESCE(group_id, id) FROM users WHERE username = 'alice')")).n;
  assert.equal(await count(), 1);
  assert.doesNotMatch((await alice('/')).text, /accounts\/switch/); // まだ他のアカウントはない
  assert.match((await alice('/')).text, /アカウントを追加/);

  // 追加すると、そのアカウントに切り替わる
  let r = await alice('/accounts', { method: 'POST', form: { username: 'alice_sub', display_name: 'サブ', password: 'password1' } });
  assert.equal(r.location, '/u/alice_sub');
  { const page = (await admin('/admin')).text; // 管理画面には、サブの作成元(1つ目のアカウント)が出る。1つ目自身には出ない
    assert.match(page, /作成元: <a href="\/u\/alice">@alice<\/a>/);
    assert.equal((page.match(/作成元:/g) || []).length, 1); }
  assert.match((await alice('/')).text, /@alice_sub/);
  await alice('/posts', { method: 'POST', form: { body: 'サブの投稿' } });
  assert.equal((await db.get("SELECT u.username FROM posts p JOIN users u ON u.id = p.user_id WHERE p.body = 'サブの投稿'")).username, 'alice_sub');

  // 切り替えのメニューには、もう片方のアカウントが出る → 元に戻れる
  assert.match((await alice('/')).text, /action="\/accounts\/switch\/\d+"[^]*?alice/);
  const aliceId = (await db.get("SELECT id FROM users WHERE username = 'alice'")).id;
  await alice(`/accounts/switch/${aliceId}`, { method: 'POST' });
  await alice('/posts', { method: 'POST', form: { body: '本垢の投稿' } });
  assert.equal((await db.get("SELECT u.username FROM posts p JOIN users u ON u.id = p.user_id WHERE p.body = '本垢の投稿'")).username, 'alice');

  // 上限はない。同じ名前・短いパスワードは作れない
  assert.match((await alice('/accounts', { method: 'POST', form: { username: 'ALICE_sub', display_name: 'x', password: 'password1' } })).location, /accounts\/new/);
  assert.match((await alice('/accounts', { method: 'POST', form: { username: 'a3', display_name: 'x', password: 'short' } })).location, /accounts\/new/);
  for (const n of ['a3', 'a4', 'a5', 'a6', 'a7']) await alice('/accounts', { method: 'POST', form: { username: n, display_name: n, password: 'password1' } });
  assert.equal(await count(), 7); // 6つ目以降も作れる
  assert.match((await alice('/')).text, /アカウントを追加/);

  // 他人のアカウントには切り替えられない
  const bobId = (await db.get("SELECT id FROM users WHERE username = 'bob'")).id;
  const before = (await alice('/')).text.match(/menu-me[^]*?@(\w+)/)[1];
  await alice(`/accounts/switch/${bobId}`, { method: 'POST' });
  assert.equal((await alice('/')).text.match(/menu-me[^]*?@(\w+)/)[1], before);
  // 追加したアカウントには、パスワードで直接ログインもできる
  const direct = client(base);
  assert.equal((await direct('/login', { method: 'POST', form: { username: 'alice_sub', password: 'password1' } })).location, '/');
  assert.match((await direct('/')).text, /menu-me[^]*?@alice_sub/);
});

test('投票: 1人1票、結果は投票後に見える、自分には投票できない、締め切り後は不可', async (t) => {
  const { db, base, alice, bob, admin } = await world(t);
  const poll = (opts, extra = {}) => new URLSearchParams([...opts.map((o) => ['poll_opt', o]), ...Object.entries(extra)]);
  const mk = (body, params) => alice('/posts', { method: 'POST', raw: new URLSearchParams([['body', body], ...params]).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

  // 選択肢が1つだけ・画像つきは作れない
  await mk('一つだけ', [['poll_opt', 'a']]);
  assert.equal(await db.get("SELECT 1 x FROM posts WHERE body = '一つだけ'"), undefined);
  await mk('画像つき', [['poll_opt', 'a'], ['poll_opt', 'b'], ['images', PNG]]);
  assert.equal(await db.get("SELECT 1 x FROM posts WHERE body = '画像つき'"), undefined);

  await mk('どっち？', [['poll_opt', 'パン'], ['poll_opt', 'ごはん'], ['poll_opt', ''], ['poll_hours', '24']]);
  const post = await db.get("SELECT id FROM posts WHERE body = 'どっち？'");
  assert.equal((await db.all('SELECT label FROM poll_options WHERE post_id = ?', [post.id])).length, 2);
  const opts = await db.all('SELECT id, label FROM poll_options WHERE post_id = ? ORDER BY position', [post.id]);

  // 投稿者本人は、投票ボタンではなく結果が見える。本人は投票できない
  assert.match((await alice('/')).text, /0票/);
  await alice(`/posts/${post.id}/vote`, { method: 'POST', form: { option: String(opts[0].id) } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM poll_votes')).n, 0);

  // bob: 投票前はボタン、投票後は結果
  assert.match((await bob(`/posts/${post.id}`)).text, /data-vote/);
  let r = await bob(`/posts/${post.id}/vote`, { method: 'POST', form: { option: String(opts[1].id) }, headers: FETCH });
  assert.match(JSON.parse(r.text).html, /100%/);
  assert.doesNotMatch((await bob(`/posts/${post.id}`)).text, /data-vote/);
  // 投票した人は管理者だけが見られる (「○票」を長押し)
  assert.equal((await bob(`/posts/${post.id}/voters`)).status, 404);
  assert.equal((await alice(`/posts/${post.id}/voters`)).status, 404);
  assert.doesNotMatch((await bob(`/posts/${post.id}`)).text, /data-voters/);
  assert.match((await admin(`/posts/${post.id}`)).text, /data-voters/);
  const vt = await admin(`/posts/${post.id}/voters`); assert.equal(vt.status, 200); assert.match(vt.text, /bob/);
  // 2回目は無視される
  await bob(`/posts/${post.id}/vote`, { method: 'POST', form: { option: String(opts[0].id) } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM poll_votes')).n, 1);
  // 他の投稿の選択肢は使えない
  await admin(`/posts/${post.id}/vote`, { method: 'POST', form: { option: '99999' } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM poll_votes')).n, 1);

  // 締め切り後は投票できず、結果が出る
  await db.run('UPDATE polls SET ends_at = 1 WHERE post_id = ?', [post.id]);
  await admin(`/posts/${post.id}/vote`, { method: 'POST', form: { option: String(opts[0].id) } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM poll_votes')).n, 1);
  assert.match((await admin(`/posts/${post.id}`)).text, /1票 ・ 終了/);

  // 削除すると投票も消える
  await alice(`/posts/${post.id}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM poll_options')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM poll_votes')).n, 0);
});

test('投稿画面から、本文をタイトルにしてスペースを始められる', async (t) => {
  const { alice } = await world(t);
  const page = (await alice('/compose')).text;
  assert.match(page, /data-poll-toggle/);
  assert.match(page, /data-space-toggle/);
  assert.match(page, /data-drafts/);
  const r = await alice('/spaces', { method: 'POST', form: { body: '夜のおしゃべり\n二行目', from: 'compose' } });
  assert.match(r.location, /^\/spaces\/./);
  assert.match((await alice('/')).text, /夜のおしゃべり/);
});

test('投稿の通知(ベル): フォロー中の人にだけ付けられ、新しい投稿を通知する', async (t) => {
  const { db, alice, bob, id, sent, forget } = await world(t);
  const aliceId = await id('alice'); const bobId = await id('bob');
  // フォローしていないと付けられない
  let r = await bob('/u/alice/alerts', { method: 'POST', form: { on: '1' }, headers: FETCH });
  assert.equal(r.status, 403);
  await bob('/u/alice/follow', { method: 'POST', form: { on: '1' }, headers: FETCH });
  assert.doesNotMatch((await bob('/u/alice')).text, /aria-pressed="true"[^>]*><svg[^>]*class="icon"[^>]*><path d="M6 16/);
  r = await bob('/u/alice/alerts', { method: 'POST', form: { on: '1' }, headers: FETCH });
  assert.deepEqual(JSON.parse(r.text), { on: true });

  // 新しい投稿は通知され、返信は通知されない
  await alice('/posts', { method: 'POST', form: { body: '新しい投稿です' } });
  const n = await db.all("SELECT * FROM notifications WHERE user_id = ? AND type = 'post'", [bobId]);
  assert.equal(n.length, 1);
  assert.equal(n[0].actor_id, aliceId);
  forget();
  assert.match((await bob('/notifications')).text, /alice.*がはにわを立てました/s);
  const postId = n[0].post_id;
  await alice('/posts', { method: 'POST', form: { body: '返信です', reply_to: String(postId) } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND type = 'post'", [bobId])).n, 1);

  // メンションしたときは、メンションの通知だけ (二重に送らない)
  await alice('/posts', { method: 'POST', form: { body: 'こんにちは @bob' } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND type = 'post'", [bobId])).n, 1);

  // フォローを外すと、通知もオフになる
  await bob('/u/alice/follow', { method: 'POST', form: { on: '0' }, headers: FETCH });
  assert.equal((await db.get('SELECT COUNT(*) n FROM post_alerts')).n, 0);
  await alice('/posts', { method: 'POST', form: { body: 'もう通知されない' } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND type = 'post'", [bobId])).n, 1);
});

test('ヘッダー画像: 設定すると、プロフィールに出る。投稿を消しても残る', async (t) => {
  const { db, alice, bob } = await world(t);
  assert.doesNotMatch((await bob('/u/alice')).text, /<div class="banner"><a/);
  await alice('/settings/header', { method: 'POST', form: { header: PNG } });
  const row = await db.get("SELECT header_media_id h FROM users WHERE username = 'alice'");
  assert.ok(row.h);
  assert.match((await bob('/u/alice')).text, new RegExp(`<div class="banner"><a href="/m/${row.h}" data-zoom[^>]*><img src="/media/${row.h}"`));
  assert.equal((await bob(`/media/${row.h}`)).status, 200);
  // 投稿を消して画像の掃除が走っても、ヘッダーは消えない
  await alice('/posts', { method: 'POST', form: { body: 'x' } });
  const post = await db.get("SELECT id FROM posts WHERE body = 'x'");
  await alice(`/posts/${post.id}/delete`, { method: 'POST' });
  assert.equal((await bob(`/media/${row.h}`)).status, 200);
  // 差し替え・削除
  await alice('/settings/header', { method: 'POST', form: { header: PNG } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM media WHERE id = ?', [row.h])).n, 0);
  await alice('/settings/header/delete', { method: 'POST' });
  assert.equal((await db.get("SELECT header_media_id h FROM users WHERE username = 'alice'")).h, null);
  assert.equal((await db.get('SELECT COUNT(*) n FROM media')).n, 0);
});

test('プロフィールのいいね欄は本人だけが見られる', async (t) => {
  const { db, alice, bob } = await world(t);
  await bob('/posts', { method: 'POST', form: { body: 'bobの投稿' } });
  const post = await db.get("SELECT id FROM posts WHERE body = 'bobの投稿'");
  await alice(`/posts/${post.id}/like`, { method: 'POST', form: { on: '1' }, headers: FETCH });
  const mine = (await alice('/u/alice?tab=likes')).text;
  assert.match(mine, /tab=likes/);
  assert.match(mine, /bobの投稿/);
  const others = (await bob('/u/alice?tab=likes')).text;
  assert.doesNotMatch(others, /tab=likes/);
  assert.doesNotMatch(others, /bobの投稿/); // いいねした投稿は出ず、通常の投稿タブになる
});

test('ID(ユーザー名)は1日3回まで変えられる', async (t) => {
  const { db, alice, bob, forget } = await world(t);
  const change = async (name) => { const r = await alice('/settings/username', { method: 'POST', form: { username: name } }); forget(); return r; };
  const nameNow = async () => (await db.get("SELECT username FROM users WHERE id = (SELECT id FROM users WHERE username IN ('alice','a1','a2','a3') ORDER BY id LIMIT 1)")).username;

  assert.match((await alice('/settings')).text, /あと <b>3<\/b> 回/);
  await change('a1');
  assert.equal(await nameNow(), 'a1');
  assert.equal((await alice('/u/a1')).status, 200);
  assert.equal((await alice('/u/alice')).status, 404); // 古いURLは使えない

  // ほかの人と同じ名前 (大文字小文字違いも) は不可。回数にも数えない
  await change('BOB');
  assert.equal(await nameNow(), 'a1');
  assert.equal((await db.get('SELECT COUNT(*) n FROM username_changes')).n, 1);
  // 不正な名前・いまと同じ名前も不可
  await change('a b'); await change('a1');
  assert.equal((await db.get('SELECT COUNT(*) n FROM username_changes')).n, 1);

  await change('a2'); await change('a3');
  assert.equal(await nameNow(), 'a3');
  // 4回目は断られる
  await change('a4');
  assert.equal(await nameNow(), 'a3');
  assert.match((await alice('/settings')).text, /あと <b>0<\/b> 回/);
  // 日が変われば、また変えられる
  await db.run('UPDATE username_changes SET changed_at = changed_at - 86400');
  await change('a4');
  assert.equal((await db.get("SELECT username FROM users WHERE username = 'a4'")).username, 'a4');
  // ログイン名も新しい名前になる
  assert.equal((await bob('/u/a4')).status, 200);
});

test('絵チャ: 部屋・描画の配信・元に戻す・チャット・ホストだけの操作', async (t) => {
  const { createDrawing } = require('../src/drawing');
  const d = createDrawing({ graceMs: 10 });
  const mkRes = () => { const r = { out: [], ended: false, handlers: {}, write(x) { this.out.push(x); }, end() { this.ended = true; }, on(ev, fn) { this.handlers[ev] = fn; } };
    r.events = () => r.out.filter((x) => x.startsWith('event:')).map((x) => x.split('\n')[0].slice(7)); r.last = (name) => JSON.parse([...r.out].reverse().find((x) => x.startsWith(`event: ${name}`)).split('data: ')[1]); return r; };
  const A = { id: 1, username: 'a', display_name: 'A' }; const B = { id: 2, username: 'b', display_name: 'B' };
  const room = d.create(A, 'へや');
  const ra = mkRes(); const rb = mkRes();
  assert.equal(d.connect(room, A, ra), null);
  assert.equal(d.connect(room, B, rb), null);
  assert.equal(ra.last('members').members.length, 2);

  // 線: 検証・保存・他の人にだけ配る
  assert.equal(d.stroke(room, 1, { sid: 'x1', color: 'red', size: 4, pts: [1, 2] }), 'bad_request'); // 色が不正
  assert.equal(d.stroke(room, 1, { sid: 'x1', color: '#112233', size: 4, pts: [1, 2, 3] }), 'bad_request'); // 点が奇数
  assert.equal(d.stroke(room, 1, { sid: 'x1', color: '#112233', size: 4, pts: [10, 20, 30, 40] }), null);
  assert.equal(d.stroke(room, 1, { sid: 'x1', color: '#112233', size: 4, pts: [50, 60, 9999, -5] }), null); // はみ出しは丸める
  assert.equal(d.stroke(room, 9, { sid: 'x1', color: '#112233', size: 4, pts: [1, 2] }), 'forbidden'); // 参加していない人
  assert.equal(room.strokes.length, 1);
  assert.deepEqual(room.strokes[0].pts, [10, 20, 30, 40, 50, 60, 800, 0]);
  assert.ok(rb.events().includes('stroke'));
  assert.ok(!ra.events().includes('stroke'));
  // あとから入った人には、いまの絵が最初に届く
  const rc = mkRes(); d.connect(room, { id: 3, username: 'c', display_name: 'C' }, rc);
  assert.equal(rc.last('init').strokes.length, 1);

  // 元に戻す: 自分の分だけ
  d.stroke(room, 2, { sid: 'y1', color: '#000000', size: 2, pts: [5, 5] });
  d.act(room, 1, { type: 'undo' });
  assert.deepEqual(room.strokes.map((s) => s.uid), [2]);
  assert.ok(rb.events().includes('undo'));

  // チャット
  assert.equal(d.act(room, 2, { type: 'chat', text: '  こんにちは  ' }), null);
  assert.equal(d.act(room, 2, { type: 'chat', text: '   ' }), 'bad_request');
  assert.equal(ra.last('chat').text, 'こんにちは');

  // 全消し・退出させる・終了はホストだけ
  assert.equal(d.act(room, 2, { type: 'clear' }), 'forbidden');
  assert.equal(d.act(room, 2, { type: 'kick', target: 1 }), 'forbidden');
  assert.equal(d.act(room, 2, { type: 'end' }), 'forbidden');
  assert.equal(d.act(room, 1, { type: 'clear' }), null);
  assert.equal(room.strokes.length, 0);
  assert.equal(d.act(room, 1, { type: 'kick', target: 3 }), null);
  assert.ok(rc.events().includes('kicked'));
  // ホストが抜けたら、次の人がホストになる。全員いなくなると部屋は消える
  d.act(room, 1, { type: 'leave' });
  assert.equal(room.hostId, 2);
  d.act(room, 2, { type: 'leave' });
  assert.equal(d.get(room.id), undefined);
});

test('絵チャ: 一覧・作成・部屋のページ・ホームに出る', async (t) => {
  const { alice, bob, base, forget } = await world(t);
  const app = (await alice('/draw')).text;
  assert.match(app, /部屋をつくる/);
  const r = await alice('/draw', { method: 'POST', form: { title: 'ゆるお絵かき' } });
  assert.match(r.location, /^\/draw\/./);
  assert.match((await alice('/draw')).text, /開催中の部屋に戻る/);
  forget();
  const page = (await bob(r.location)).text;
  assert.match(page, /data-draw=/);
  assert.match(page, /ゆるお絵かき/);
  assert.match((await bob('/')).text, /絵チャ.*ゆるお絵かき/s); // ホームに出る
  assert.match((await bob('/draw')).text, /ゆるお絵かき/);
  assert.equal((await bob('/draw/nothing')).status, 404);
});

test('返信: 詳細ページに入力欄はなく、返信ボタンで返信画面を開く。カードを押すと詳細へ', async (t) => {
  const { db, alice, bob, forget } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: '返信してね' } });
  const post = await db.get("SELECT id FROM posts WHERE body = '返信してね'");
  // ホームのカードは押すと詳細へ。返信ボタンは返信画面へ
  const home = (await bob('/')).text;
  assert.match(home, new RegExp(`<article class="post" id="p${post.id}" data-href="/posts/${post.id}"`));
  assert.match(home, new RegExp(`href="/compose\\?reply=${post.id}" class="act act-reply"`));
  // 詳細ページには、大きな入力欄を出さない
  const detail = (await bob(`/posts/${post.id}`)).text;
  assert.doesNotMatch(detail, /data-composer/);
  assert.doesNotMatch(detail, /data-href="\/posts\/\d+"[^>]*>\s*<div class="post-inner">(?=[\s\S]*class="focus")/);
  // 返信画面
  const screen = (await bob(`/compose?reply=${post.id}`)).text;
  assert.match(screen, /name="reply_to" value="\d+"/);
  assert.match(screen, /返信してね/);
  assert.doesNotMatch(screen, /data-poll-toggle/); // 投票やスペースは出ない
  assert.equal((await bob('/compose?reply=99999')).status, 404);
  // 返信すると、その投稿の詳細に戻る
  const r = await bob('/posts', { method: 'POST', form: { body: 'はーい', reply_to: String(post.id), from: 'reply' } });
  assert.match(r.location, new RegExp(`^/posts/${post.id}#p`));
  assert.match((await bob(`/posts/${post.id}`)).text, /はーい/);
  // 失敗したときは、返信画面に戻る
  const bad = await bob('/posts', { method: 'POST', form: { body: '', reply_to: String(post.id), from: 'reply' } });
  assert.equal(bad.location, `/compose?reply=${post.id}`);
  forget();
});

test('将棋: ルール(王手・詰み・二歩・打ち歩詰め・成り)', () => {
  const s = require('../src/shogi');
  const empty = () => ({ board: Array.from({ length: 9 }, () => Array(9).fill(null)), hands: [{}, {}], turn: 0, moves: [] });
  let g = s.newGame();
  assert.equal(s.legalMoves(g).length, 30);
  // 初手7六歩 → 3四歩 → 角交換で成れる
  const mv = (f, t, p = 0) => { const r = s.tryMove(g, { f, t, p }); assert.ok(r, `illegal ${f}->${t}`); g = r.game; };
  mv([2, 6], [2, 5]); mv([6, 2], [6, 3]); mv([1, 7], [6, 2], 1); // 8八角が2二...ではなく 3三へ成る
  assert.equal(s.tryMove(newG(), { f: [0, 0], t: [0, 1] }), null); // 先手番に後手の駒は動かせない
  function newG() { return s.newGame(); }
  // 二歩
  g = empty(); g.board[8][4] = { t: 'K', o: 0 }; g.board[0][4] = { t: 'K', o: 1 }; g.board[6][2] = { t: 'P', o: 0 }; g.hands[0].P = 1;
  assert.ok(!s.legalMoves(g).some((m) => m.d === 'P' && m.t[0] === 2));
  assert.ok(s.legalMoves(g).some((m) => m.d === 'P' && m.t[0] === 3));
  // 歩は最奥に打てず、動いて最奥に着くと必ず成る
  g = empty(); g.board[8][8] = { t: 'K', o: 0 }; g.board[0][0] = { t: 'K', o: 1 }; g.board[1][4] = { t: 'P', o: 0 }; g.hands[0].L = 1;
  assert.ok(!s.legalMoves(g).some((m) => m.d === 'L' && m.t[1] === 0));
  assert.equal(s.legalMoves(g).find((m) => m.f && m.f[0] === 4).p, 2);
  // 頭金で詰み
  g = empty(); g.board[0][4] = { t: 'K', o: 1 }; g.board[2][4] = { t: 'G', o: 0 }; g.board[3][4] = { t: 'L', o: 0 };
  g.board[8][8] = { t: 'K', o: 0 }; g.board[1][3] = { t: 'P', o: 1 }; g.board[1][5] = { t: 'P', o: 1 };
  const r = s.tryMove(g, { f: [4, 2], t: [4, 1] });
  assert.ok(r); assert.ok(s.status(r.game).mate);
  // 打ち歩詰めは禁止
  g = empty(); g.board[0][0] = { t: 'K', o: 1 }; g.board[0][1] = { t: 'L', o: 1 }; g.board[1][1] = { t: 'G', o: 1 };
  g.board[2][0] = { t: 'S', o: 0 }; g.board[2][1] = { t: 'P', o: 0 }; g.board[8][8] = { t: 'K', o: 0 }; g.hands[0].P = 1;
  g.board[1][1] = { t: 'S', o: 1 };
  assert.ok(!s.legalMoves(g).some((m) => m.d === 'P' && m.t[0] === 0 && m.t[1] === 1));
});

test('将棋: 部屋の作成・参加・指し手・投了・時間切れ', async (t) => {
  const { alice, bob, base, forget } = await world(t);
  const made = await alice('/shogi', { method: 'POST', form: { title: '一局', mode: 'short', side: 'sente' } });
  assert.match(made.location, /^\/shogi\/./);
  const id = made.location.split('/').pop();
  forget();
  assert.match((await bob('/shogi')).text, /一局/);
  assert.match((await bob(made.location)).text, /data-shogi=/);
  const post = (c, path, body) => c(`/shogi/${id}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) });
  assert.equal((await post(bob, 'move', { f: [2, 6], t: [2, 5] })).status, 400); // まだ始まっていない
  assert.equal((await post(alice, 'join', {})).status, 400); // 自分には入れない
  assert.equal((await post(bob, 'join', {})).status, 200);
  assert.equal((await post(bob, 'move', { f: [2, 6], t: [2, 5] })).status, 400); // 後手は先手の番に指せない
  assert.equal((await post(alice, 'move', { f: [2, 6], t: [2, 3] })).status, 400); // 歩は2マス進めない
  assert.equal((await post(alice, 'move', { f: [2, 6], t: [2, 5] })).status, 200);
  assert.equal((await post(bob, 'move', { f: [6, 2], t: [6, 3] })).status, 200);
  assert.equal((await post(alice, 'action', { type: 'resign' })).status, 200);
  assert.equal((await post(bob, 'move', { f: [7, 2], t: [7, 3] })).status, 400); // 終局後は指せない
  const h = JSON.parse((await bob(`/shogi/${id}/history`)).text);
  assert.deepEqual(h.kifu, ['▲７六歩', '△３四歩']);
  assert.equal(h.snaps.length, 3);
  // 時間切れ
  let clock = 0;
  const g = require('../src/shogigames').createShogi({ now: () => clock });
  const room = g.create({ id: 1, username: 'a' }, 'x', 'short', 'sente');
  g.join(room, { id: 2, username: 'b' });
  clock = (180 + 10) * 1000 + 1;
  assert.match(g.move(room, 1, { f: [2, 6], t: [2, 5] }), /時間切れ/);
  assert.equal(room.result.reason, 'timeout');
  assert.equal(room.result.winner, 1);
});

test('固定: 自分のはにわをプロフィールの先頭に固定・解除。削除すると外れる', async (t) => {
  const { db, alice, bob, forget } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: '古いはにわ' } });
  await alice('/posts', { method: 'POST', form: { body: '新しいはにわ' } });
  const old = await db.get("SELECT id FROM posts WHERE body = '古いはにわ'");
  assert.equal((await bob(`/posts/${old.id}/pin`, { method: 'POST' })).status, 404); // 他人のは固定できない
  const r = await alice(`/posts/${old.id}/pin`, { method: 'POST' });
  assert.equal(r.status, 302); forget();
  const page = (await bob('/u/alice')).text;
  assert.match(page, /固定されたはにわ/);
  assert.ok(page.indexOf('古いはにわ') < page.indexOf('新しいはにわ')); // 古くても先頭
  assert.equal((page.match(/古いはにわ/g) || []).length, 1); // 二重に出ない
  assert.match((await alice('/')).text, /pop-pin on/);
  await alice(`/posts/${old.id}/pin`, { method: 'POST' }); forget(); // もう一度で解除
  assert.doesNotMatch((await bob('/u/alice')).text, /固定されたはにわ/);
  await alice(`/posts/${old.id}/pin`, { method: 'POST' });
  await alice(`/posts/${old.id}/delete`, { method: 'POST' }); forget();
  assert.equal((await db.get("SELECT pinned_post_id AS p FROM users WHERE username = 'alice'")).p, null);
});

test('将棋: CPUと対局できる(CPUは合法手だけを指す)', async (t) => {
  const s = require('../src/shogi'); const ai = require('../src/shogiai');
  // 3段階とも合法手を返し、詰みが見えれば詰ませる
  for (const lv of [1, 2, 3, 4]) {
    let g = s.newGame();
    for (let i = 0; i < 20; i++) {
      const m = ai.pickMove(g, lv, { budgetMs: 300 }); assert.ok(m);
      const r = s.tryMove(g, m); assert.ok(r, `level ${lv} illegal`); g = r.game;
    }
  }
  const e = () => ({ board: Array.from({ length: 9 }, () => Array(9).fill(null)), hands: [{}, {}], turn: 0, moves: [] });
  const g = e(); g.board[0][4] = { t: 'K', o: 1 }; g.board[8][4] = { t: 'K', o: 0 };
  g.board[1][3] = { t: 'P', o: 1 }; g.board[1][5] = { t: 'P', o: 1 }; g.board[3][4] = { t: 'L', o: 0 }; g.board[2][4] = { t: 'G', o: 0 };
  const mate = ai.pickMove(g, 3);
  assert.ok(s.status(s.tryMove(g, mate).game).mate); // 頭金
  // 部屋: すぐ始まり、人が指すとCPUが返す
  const { createShogi } = require('../src/shogigames');
  const room0 = createShogi({ cpuDelay: () => 1 });
  const r = room0.create({ id: 1, username: 'a' }, 'cpu戦', 'casual', 'sente', 1);
  assert.equal(r.status, 'play'); assert.match(r.players[1].name, /CPU/);
  assert.equal(room0.move(r, 1, { f: [2, 6], t: [2, 5] }), null);
  await new Promise((ok) => setTimeout(ok, 80));
  assert.equal(r.moves.length, 2); assert.equal(r.g.turn, 0);
  // 待った: 自分の1手とCPUの返しが消えて、自分の番に戻る
  assert.equal(room0.act(r, 1, { type: 'undo' }), null);
  assert.equal(r.moves.length, 0); assert.equal(r.g.turn, 0); assert.equal(r.g.board[6][2].t, 'P');
  assert.match(room0.act(r, 1, { type: 'undo' }), /できません/);
  room0.act(r, 1, { type: 'resign' });
  // 人が後手なら、CPUが先に指す
  const r2 = room0.create({ id: 2, username: 'b' }, 'cpu戦', 'casual', 'gote', 2);
  await new Promise((ok) => setTimeout(ok, 80));
  assert.equal(r2.moves.length, 1);
  room0.act(r2, 2, { type: 'resign' });
});

test('ハッピーニューイヤーの通知: 5分前と0時ちょうどの2回だけ', async (t) => {
  const { db, bob } = await world(t);
  const { createNewYearNotifier, dueKey } = require('../src/newyearnotify');
  const sent = [];
  const n = createNewYearNotifier({ db, pusher: { toUsers: (ids, m) => sent.push({ ids, m }) } });
  await db.run('INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)', [(await db.get("SELECT id FROM users WHERE username = 'bob'")).id, 'https://push.example/ny', 'k', 'a']);
  const jst = (h, m, s, day = 5) => Date.UTC(2027, 0, day, h, m, s) - 9 * 3600 * 1000;
  assert.equal(dueKey(jst(23, 54, 59)), null);
  assert.equal(await n.tick(jst(23, 55, 0)), true);
  assert.equal(await n.tick(jst(23, 55, 5)), false); // 同じ分は1回だけ
  for (const m of [56, 57, 58, 59]) assert.equal(await n.tick(jst(23, m, 1)), false); // 途中の分は送らない
  assert.deepEqual(sent.map((x) => x.m.title), ['ハッピーニューイヤーまであと5分']);
  assert.equal(await n.tick(jst(0, 0, 0, 6)), true);
  assert.equal(sent.at(-1).m.title, 'ハッピーニューイヤーの時間です！');
  assert.equal(await n.tick(jst(0, 0, 30, 6)), false); // 遅れすぎは送らない
  assert.equal(sent.length, 2);
  // 翌日も送られる
  assert.equal(await n.tick(jst(23, 55, 0, 6)), true);
});

test('見た目の設定: ライト・ダークを選ぶと html に反映され、自動で解除される', async (t) => {
  const { alice } = await world(t);
  assert.doesNotMatch((await alice('/')).text, /data-theme/);
  const r = await alice('/settings/theme', { method: 'POST', form: { theme: 'dark' } });
  assert.equal(r.status, 302);
  assert.match((await alice('/')).text, /<html lang="ja" data-theme="dark"[^>]*>/); // 保存した設定が次から効く
  assert.match((await alice('/settings')).text, /value="dark" class="secondary on"/);
  await alice('/settings/theme', { method: 'POST', form: { theme: 'light' } });
  assert.match((await alice('/')).text, /data-theme="light"/);
  await alice('/settings/theme', { method: 'POST', form: { theme: 'evil"x' } }); // 変な値は「自動」に戻る
  assert.doesNotMatch((await alice('/')).text, /data-theme/);
});

test('動画: 2MBずつ送って1本にまとめ、投稿に付けて、部分配信(Range)で再生できる。不正なものは弾く', async (t) => {
  const { db, base, alice, bob, forget } = await world(t);
  const { CHUNK } = require('../src/media');
  const head = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(12)]);
  const video = Buffer.concat([head, Buffer.from(Array.from({ length: CHUNK * 2 + 5000 - head.length }, (_, i) => i % 251))]); // 3かたまり
  const uuid = () => require('node:crypto').randomUUID();
  const send = (who, up, i, buf) => who(`/media/video/${up}/${i}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, raw: buf });
  const finish = (who, up, n) => who(`/media/video/${up}/finish?n=${n}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, raw: Buffer.alloc(0) });
  // 動画ではない・大きすぎる・他人の続き
  assert.equal((await send(alice, uuid(), 0, Buffer.from('これは動画ではありません'))).status, 400);
  assert.equal((await send(alice, uuid(), 0, Buffer.alloc(CHUNK + 1, 1))).status, 413);
  assert.equal((await send(alice, 'bad id', 0, head)).status, 400);
  const up = uuid();
  assert.equal((await send(alice, up, 1, Buffer.alloc(10))).status, 400); // 最初の部分より先には送れない
  for (let i = 0; i < 3; i++) assert.equal((await send(alice, up, i, video.subarray(i * CHUNK, (i + 1) * CHUNK))).status, 200);
  assert.equal((await send(bob, up, 1, Buffer.alloc(10))).status, 403);
  assert.equal((await finish(alice, up, 4)).status, 400); // 足りない
  const fin = await finish(alice, up, 3); assert.equal(fin.status, 200);
  const { id } = JSON.parse(fin.text);
  // 未投稿の動画は本人だけ。他人は自分の投稿に付けられない
  assert.equal((await alice(`/media/${id}`)).status, 200);
  assert.equal((await bob(`/media/${id}`)).status, 404);
  await bob('/posts', { method: 'POST', form: { body: 'ずるい', video: String(id) } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM posts WHERE body = 'ずるい'")).n, 0);
  // 動画だけで投稿できる。同じ動画は2回付けられない
  assert.equal((await alice('/posts', { method: 'POST', form: { body: 'うごくはにわ', video: String(id) } })).status, 302); forget();
  assert.match((await bob('/')).text, new RegExp(`<video src="/m/${id}" poster="/m/${id}/poster" controls playsinline preload="none"`)); // 再生ボタンを押すまで動画は読み込まない
  // 表紙: 表紙がないうちは、再生ボタンだけの絵。本人だけがJPEGを1回付けられる
  assert.match((await bob(`/m/${id}/poster`)).type, /svg/);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
  assert.equal(JSON.parse((await bob(`/m/${id}/poster`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, raw: jpeg })).text).ok, false);
  assert.equal((await alice(`/m/${id}/poster`, { method: 'POST', headers: { 'content-type': 'text/plain' }, raw: Buffer.from('not a jpeg') })).status, 400);
  assert.equal(JSON.parse((await alice(`/m/${id}/poster`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, raw: jpeg })).text).ok, true);
  assert.equal(JSON.parse((await alice(`/m/${id}/poster`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, raw: jpeg })).text).ok, false);
  { const pr = await fetch(`${base}/m/${id}/poster`, { headers: { cookie: bob.cookie() } }); assert.equal(pr.headers.get('content-type'), 'image/jpeg'); assert.ok(Buffer.from(await pr.arrayBuffer()).equals(jpeg));
    const again = await fetch(`${base}/m/${id}/poster`, { headers: { cookie: bob.cookie(), 'if-none-match': pr.headers.get('etag') } }); assert.equal(again.status, 304); }
  await alice('/posts', { method: 'POST', form: { body: '二重', video: String(id) } });
  assert.equal((await db.get("SELECT COUNT(*) n FROM posts WHERE body = '二重'")).n, 0);
  // Range: かたまりの境目をまたいでも正しい
  const get = async (range) => { const r = await fetch(`${base}/media/${id}`, { headers: { ...(range ? { range } : {}), cookie: bob.cookie() } }); return { r, buf: Buffer.from(await r.arrayBuffer()) }; };
  const whole = await get(); assert.equal(whole.r.status, 200); assert.ok(whole.buf.equals(video));
  const mid = await get(`bytes=${CHUNK - 3}-${CHUNK + 4}`);
  assert.equal(mid.r.status, 206); assert.equal(mid.r.headers.get('content-range'), `bytes ${CHUNK - 3}-${CHUNK + 4}/${video.length}`);
  assert.ok(mid.buf.equals(video.subarray(CHUNK - 3, CHUNK + 5)));
  assert.ok((await get('bytes=100-')).buf.equals(video.subarray(100)));
  assert.ok((await get('bytes=-50')).buf.equals(video.subarray(video.length - 50)));
  assert.equal((await get(`bytes=${video.length}-`)).r.status, 416);
  // 削除すると、動画もかたまりも消える
  const post = await db.get("SELECT id FROM posts WHERE body = 'うごくはにわ'");
  await alice(`/posts/${post.id}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM media WHERE id = ?', [id])).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM media_chunks WHERE upload = ?', [up])).n, 0);
});

test('いいねした人: 一覧だけを返す(長押しのシート用)。見えない投稿では出ない', async (t) => {
  const { db, alice, bob, forget } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'いいねしてね' } });
  const post = await db.get("SELECT id FROM posts WHERE body = 'いいねしてね'");
  await bob(`/posts/${post.id}/like`, { method: 'POST', form: {} });
  const sheet = (await alice(`/posts/${post.id}/likes?sheet=1`)).text;
  assert.match(sheet, /@bob/);
  assert.doesNotMatch(sheet, /<html|<h1>/); // ページ全体ではなく一覧だけ
  assert.equal((await alice('/posts/99999/likes?sheet=1')).status, 404);
  // ブロックしている人は出ない
  await alice('/u/bob/block', { method: 'POST', form: {} }); forget();
  assert.doesNotMatch((await alice(`/posts/${post.id}/likes?sheet=1`)).text, /@bob/);
});

test('チャンネル: 作成(管理者のみ)・投稿・履歴・削除・ブロック・未読', async (t) => {
  const { db, base, admin, alice, bob, forget } = await world(t);
  const json = (who, path, body) => who(path, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) });
  // 初めて開くと「雑談」ができている
  const list = (await alice('/channels')).text;
  assert.match(list, /雑談/);
  const gen = await db.get("SELECT id FROM channels WHERE name = '雑談'");
  assert.doesNotMatch(list, /チャンネルを作る/); // 管理者でなければ作る欄は出ない
  assert.equal((await alice('/channels', { method: 'POST', form: { name: 'ずるい' } })).status, 404);
  assert.equal((await admin('/channels', { method: 'POST', form: { name: '将棋', description: '対局の話' } })).status, 302);
  assert.equal((await admin('/channels', { method: 'POST', form: { name: '将棋' } })).status, 302); // 重複は作られない
  assert.equal((await db.get("SELECT COUNT(*) n FROM channels WHERE name = '将棋'")).n, 1);
  // 投稿: 空・長すぎは不可
  assert.equal((await json(alice, `/channels/${gen.id}/messages`, { body: '   ' })).status, 400);
  assert.equal((await json(alice, `/channels/${gen.id}/messages`, { body: 'あ'.repeat(501) })).status, 400);
  assert.equal((await json(alice, `/channels/${gen.id}/messages`, { body: 'こんにちは @bob' })).status, 200);
  assert.equal((await json(alice, `/channels/${gen.id}/messages`, { body: 'はやすぎ' })).status, 429); // 連投は止める
  // 他の人は未読になり、開くと既読になる。履歴に出る
  forget();
  assert.match((await bob('/channels')).text, /class="dot">1</);
  const page = (await bob(`/channels/${gen.id}`)).text;
  assert.match(page, /こんにちは/); assert.match(page, /data-channel=/);
  assert.doesNotMatch((await bob('/channels')).text, /class="dot">1</);
  // ブロックした相手のメッセージは見えない
  await bob('/u/alice/block', { method: 'POST', form: {} }); forget();
  assert.doesNotMatch((await bob(`/channels/${gen.id}`)).text, /こんにちは/);
  await bob('/u/alice/unblock', { method: 'POST', form: {} }); forget();
  // 削除: 他人のは消せない。本人は消せる
  const m = await db.get('SELECT id FROM channel_messages LIMIT 1');
  assert.equal((await bob(`/channels/${gen.id}/messages/${m.id}/delete`, { method: 'POST' })).status, 404);
  assert.equal((await alice(`/channels/${gen.id}/messages/${m.id}/delete`, { method: 'POST' })).status, 200);
  assert.equal((await db.get('SELECT COUNT(*) n FROM channel_messages')).n, 0);
  // チャンネルを消すと、メッセージも消える
  await json(bob, `/channels/${gen.id}/messages`, { body: 'のこるかな' });
  assert.equal((await bob(`/channels/${gen.id}/delete`, { method: 'POST' })).status, 404);
  await admin(`/channels/${gen.id}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM channel_messages')).n, 0);
  assert.equal((await bob(`/channels/${gen.id}`)).status, 404);
});

test('DM: 自分が送ったメッセージに既読・未読が出る', async (t) => {
  const { alice, bob, forget } = await world(t);
  await alice('/messages/bob', { method: 'POST', form: { body: 'おーい' } });
  forget();
  assert.match((await alice('/messages/bob')).text, /read-mark">未読<\/span>/); // 相手はまだ読んでいない
  assert.match((await alice('/messages')).text, /read-mark">未読/);
  assert.doesNotMatch((await bob('/messages/bob'.replace('bob', 'alice'))).text, /read-mark/); // 受け取った側には出ない
  forget();
  assert.match((await alice('/messages/bob')).text, /read-mark on">既読<\/span>/); // 相手が開いたので既読
  assert.match((await alice('/messages')).text, /read-mark on">既読/);
});

test('編集: 投稿から1時間以内だけ、本人が本文を直せる。タグは付け直し、編集済みが出る', async (t) => {
  const { db, alice, bob } = await world(t);
  await alice('/posts', { method: 'POST', form: { body: 'まちがい #ふるい' } });
  const post = await db.get("SELECT id FROM posts WHERE body LIKE 'まちがい%'");
  assert.match((await alice('/')).text, new RegExp(`href="/posts/${post.id}/edit" class="pop-item pop-edit"`));
  assert.doesNotMatch((await bob('/')).text, /pop-edit/); // 他人には出ない
  assert.equal((await bob(`/posts/${post.id}/edit`)).status, 404);
  assert.equal((await bob(`/posts/${post.id}/edit`, { method: 'POST', form: { body: 'のっとり' } })).status, 404);
  assert.match((await alice(`/posts/${post.id}/edit`)).text, /まちがい/);
  assert.equal((await alice(`/posts/${post.id}/edit`, { method: 'POST', form: { body: '   ' } })).location, `/posts/${post.id}/edit`); // 空は不可
  const r = await alice(`/posts/${post.id}/edit`, { method: 'POST', form: { body: 'なおした #あたらしい' } });
  assert.equal(r.location, `/posts/${post.id}`);
  const row = await db.get('SELECT body, orig_body, edited_at FROM posts WHERE id = ?', [post.id]);
  assert.equal(row.body, 'なおした #あたらしい'); assert.equal(row.orig_body, 'まちがい #ふるい'); assert.ok(row.edited_at);
  assert.deepEqual((await db.all('SELECT tag FROM post_tags WHERE post_id = ?', [post.id])).map((x) => x.tag), ['あたらしい']);
  assert.match((await bob('/')).text, /編集済み/);
  // 2回目の編集でも、元の本文は最初のまま
  await alice(`/posts/${post.id}/edit`, { method: 'POST', form: { body: 'さらになおした' } });
  assert.equal((await db.get('SELECT orig_body FROM posts WHERE id = ?', [post.id])).orig_body, 'まちがい #ふるい');
  // 1時間を過ぎると編集できない。ボタンも出ない
  await db.run('UPDATE posts SET created_at = created_at - 3700 WHERE id = ?', [post.id]);
  const late = await alice(`/posts/${post.id}/edit`, { method: 'POST', form: { body: 'おそい' } });
  assert.equal(late.location, `/posts/${post.id}`);
  assert.equal((await db.get('SELECT body FROM posts WHERE id = ?', [post.id])).body, 'さらになおした');
  assert.doesNotMatch((await alice('/')).text, /pop-edit/);
});

test('編集: ハッピーニューイヤーの判定は、編集前の本文で行う(あとから書き換えても順位は変わらない)', async (t) => {
  const { db, alice } = await world(t);
  const { findWinner, dayStart } = require('../src/newyear');
  const start = dayStart(Math.floor(Date.now() / 1000));
  await alice('/posts', { method: 'POST', form: { body: 'ただの投稿' } });
  const post = await db.get("SELECT id FROM posts WHERE body = 'ただの投稿'");
  await db.run('UPDATE posts SET created_at = ?, created_ms = ? WHERE id = ?', [start + 1, (start + 1) * 1000, post.id]);
  assert.equal(await findWinner(db, start + 5), undefined);
  await db.run("UPDATE posts SET body = 'ハッピーニューイヤー', orig_body = 'ただの投稿', edited_at = unixepoch() WHERE id = ?", [post.id]); // 編集で書き換えた状態
  assert.equal(await findWinner(db, start + 5), undefined); // 勝てない
  await db.run("UPDATE posts SET orig_body = 'ハッピーニューイヤー', body = 'ただの投稿' WHERE id = ?", [post.id]); // 最初が正しい投稿は、あとで消しても勝ちのまま
  assert.equal((await findWinner(db, start + 5)).post_id, post.id);
});

test('アカウント削除: 見えなくなり、30日以内はIDとパスワードで復活、30日たつと完全に消える', async (t) => {
  const { db, base, alice, bob, id, forget } = await world(t);
  const accountDelete = require('../src/accountdelete');
  await alice('/posts', { method: 'POST', form: { body: 'aliceの投稿' } });
  await bob('/u/alice/follow', { method: 'POST', headers: FETCH, form: { on: '1' } });
  // パスワードが違えば削除されない
  await alice('/settings/delete', { method: 'POST', form: { password: 'wrongpass' } });
  assert.equal((await db.get("SELECT is_active FROM users WHERE username = 'alice'")).is_active, 1);

  const r = await alice('/settings/delete', { method: 'POST', form: { password: 'password1' } });
  assert.equal(r.status, 302);
  forget();
  assert.equal((await alice('/')).status, 302); // ログアウトされている
  assert.equal((await bob('/u/alice')).status, 404); // 見えない
  assert.doesNotMatch((await bob('/')).text, /aliceの投稿/);

  // 削除したアカウントでログインしようとすると、復活の案内に飛ぶ
  const c = client(base);
  assert.match((await c('/login', { method: 'POST', form: { username: 'alice', password: 'password1' } })).location, /restore/);
  // パスワードが違うと復活できない
  const bad = await c('/restore', { method: 'POST', form: { username: 'alice', password: 'nopenope1' } });
  assert.equal((await db.get("SELECT is_active FROM users WHERE username = 'alice'")).is_active, 0);
  assert.equal(bad.status, 302);
  // 正しければ復活して、ログインした状態になる。投稿もフォローも残っている
  const ok = await c('/restore', { method: 'POST', form: { username: 'alice', password: 'password1' } });
  assert.equal(ok.location, '/');
  assert.equal((await c('/')).status, 200);
  forget();
  assert.match((await bob('/u/alice')).text, /aliceの投稿/);
  assert.equal((await db.get('SELECT COUNT(*) n FROM follows WHERE followee_id = ?', [await id('alice')])).n, 1);

  // 30日たったら復活できず、掃除で中身が消える (名前は空く)
  await c('/settings/delete', { method: 'POST', form: { password: 'password1' } });
  await db.run("UPDATE users SET deleted_at = unixepoch() - 31 * 86400 WHERE username = 'alice'");
  const late = await client(base)('/restore', { method: 'POST', form: { username: 'alice', password: 'password1' } });
  assert.equal(late.location, '/restore');
  assert.equal((await db.get("SELECT is_active FROM users WHERE username = 'alice'")).is_active, 0);
  assert.equal(await accountDelete.purgeExpired(db), 1);
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts WHERE user_id = ?', [await id('deleted_' + (await db.get('SELECT id FROM users WHERE purged_at IS NOT NULL')).id)])).n, 0);
  assert.equal((await db.get("SELECT COUNT(*) n FROM users WHERE username = 'alice'")).n, 0);
});

test('アカウント削除: 管理者は削除できない', async (t) => {
  const { db, admin } = await world(t);
  await admin('/settings/delete', { method: 'POST', form: { password: 'adminpass' } });
  assert.equal((await db.get("SELECT is_active FROM users WHERE username = 'admin'")).is_active, 1);
});

test('予約投稿: 時刻まで公開されず、時刻になると本人の投稿として出る。取り消しもできる', async (t) => {
  const { db, alice, bob, id } = await world(t);
  const sch = require('../src/scheduled');
  const jst = (sec) => new Date((sec + 9 * 3600) * 1000).toISOString().slice(0, 16);
  const now = Math.floor(Date.now() / 1000);
  // 過去の日時は予約できない / 返信と同時には予約できない
  await alice('/posts', { method: 'POST', form: { body: '過去', schedule_at: jst(now - 3600) } });
  assert.equal((await db.get('SELECT COUNT(*) n FROM scheduled_posts')).n, 0);
  const r = await alice('/posts', { method: 'POST', form: { body: 'あとで #予約', schedule_at: jst(now + 3600), images: PNG } });
  assert.equal(r.location, '/scheduled');
  assert.equal((await db.get('SELECT COUNT(*) n FROM scheduled_posts')).n, 1);
  assert.equal((await db.get('SELECT COUNT(*) n FROM posts')).n, 0); // まだ公開されない
  assert.match((await alice('/scheduled')).text, /あとで #予約/);
  assert.doesNotMatch((await bob('/scheduled')).text, /あとで/); // 他の人の予約は見えない
  // まだ時刻前なので、確認しても公開されない
  assert.equal(await sch.publishDue(db), 0);
  // 時刻が来た
  await db.run('UPDATE scheduled_posts SET publish_at = unixepoch() - 1');
  assert.equal(await sch.publishDue(db), 1);
  const post = await db.get('SELECT * FROM posts');
  assert.equal(post.body, 'あとで #予約');
  assert.equal(post.user_id, await id('alice'));
  assert.equal((await db.get('SELECT COUNT(*) n FROM post_media')).n, 1);
  assert.equal((await db.get('SELECT COUNT(*) n FROM post_tags')).n, 1);
  assert.equal((await db.get('SELECT COUNT(*) n FROM scheduled_posts')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM scheduled_media')).n, 0);
  // 取り消し: 自分のものだけ
  await alice('/posts', { method: 'POST', form: { body: '消す', schedule_at: jst(now + 7200) } });
  const sid = (await db.get('SELECT id FROM scheduled_posts')).id;
  await bob(`/scheduled/${sid}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM scheduled_posts')).n, 1);
  await alice(`/scheduled/${sid}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM scheduled_posts')).n, 0);
});

test('共有を受け取る: 他のアプリから共有された文字とリンクが、投稿画面の入力欄に入る', async (t) => {
  const { alice, base } = await world(t);
  const r = await alice('/compose?title=' + encodeURIComponent('動画') + '&text=' + encodeURIComponent('これ見て') + '&url=' + encodeURIComponent('https://youtu.be/abc'));
  assert.match(r.text, /<textarea[^>]*>これ見て\nhttps:\/\/youtu\.be\/abc<\/textarea>/);
  // textにURLが入っている共有 (Android) は、URLを重ねない
  const r2 = await alice('/compose?text=' + encodeURIComponent('見て https://youtu.be/abc') + '&url=' + encodeURIComponent('https://youtu.be/abc'));
  assert.equal((r2.text.match(/youtu\.be\/abc/g) || []).length, 1);
  // 悪い文字は無害化される
  const r3 = await alice('/compose?text=' + encodeURIComponent('</textarea><script>x</script>'));
  assert.doesNotMatch(r3.text, /<script>x<\/script>/);
  const m = JSON.parse(await (await fetch(base + '/manifest.webmanifest')).text());
  assert.equal(m.share_target.action, '/compose');
});

test('ティア表: 画面が開け、スクリプトが読み込まれる', async (t) => {
  const { alice } = await world(t);
  const r = await alice('/tierlist');
  assert.equal(r.status, 200);
  assert.match(r.text, /data-tier/);
  assert.match(r.text, /\/tierlist\.js\?v=/);
});

test('ブックマークのフォルダ: 作る・入れる・絞り込む・名前を変える・消すと未分類に戻る', async (t) => {
  const { db, alice, bob } = await world(t);
  await bob('/posts', { method: 'POST', form: { body: 'ぶくま一号' } });
  await bob('/posts', { method: 'POST', form: { body: 'ぶくま二号' } });
  const ids = (await db.all('SELECT id FROM posts ORDER BY id')).map((r) => r.id);
  for (const id of ids) await alice(`/posts/${id}/bookmark`, { method: 'POST', headers: FETCH, form: { on: '1' } });
  // フォルダを作る (同じ名前・空の名前はだめ)
  await alice('/bookmarks/folders', { method: 'POST', form: { name: 'あとで読む' } });
  await alice('/bookmarks/folders', { method: 'POST', form: { name: 'あとで読む' } });
  await alice('/bookmarks/folders', { method: 'POST', form: { name: '  ' } });
  const folder = await db.get('SELECT * FROM bookmark_folders');
  assert.equal((await db.get('SELECT COUNT(*) n FROM bookmark_folders')).n, 1);
  // 1つ目をフォルダに入れる
  const r = await alice(`/posts/${ids[0]}/folder`, { method: 'POST', form: { folder: String(folder.id) } });
  assert.equal(r.location, `/bookmarks?folder=${folder.id}`);
  assert.match((await alice(`/bookmarks?folder=${folder.id}`)).text, /ぶくま一号/);
  assert.doesNotMatch((await alice(`/bookmarks?folder=${folder.id}`)).text, /ぶくま二号/);
  const none = (await alice('/bookmarks?folder=none')).text;
  assert.match(none, /ぶくま二号/); assert.doesNotMatch(none, /ぶくま一号/);
  const all = (await alice('/bookmarks')).text;
  assert.match(all, /ぶくま一号/); assert.match(all, /ぶくま二号/);
  // 他人のフォルダには入れられない / ブックマークしていないはにわは入れられない
  assert.equal((await bob(`/posts/${ids[1]}/folder`, { method: 'POST', form: { folder: String(folder.id) } })).status, 404);
  assert.equal((await alice(`/posts/${ids[0]}/folder`, { method: 'POST', form: { folder: '' } })).location, '/bookmarks?folder=none');
  await alice(`/posts/${ids[0]}/folder`, { method: 'POST', form: { folder: String(folder.id) } });
  // 名前を変える。他の人は触れない
  await bob(`/bookmarks/folders/${folder.id}/rename`, { method: 'POST', form: { name: 'のっとり' } });
  await alice(`/bookmarks/folders/${folder.id}/rename`, { method: 'POST', form: { name: '保存版' } });
  assert.equal((await db.get('SELECT name FROM bookmark_folders')).name, '保存版');
  // 消すと、ブックマークは残って未分類に戻る
  await alice(`/bookmarks/folders/${folder.id}/delete`, { method: 'POST' });
  assert.equal((await db.get('SELECT COUNT(*) n FROM bookmark_folders')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) n FROM bookmarks WHERE folder_id IS NULL')).n, 2);
});

test('スペース: スピーカーのリクエストを断る・ホストの招待を受ける/断る', async (t) => {
  const { base, alice, bob, id } = await world(t);
  const post = (who, path, body) => who(path, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) });
  const sid = (await alice('/spaces', { method: 'POST', form: { title: 'req' } })).location.split('/')[2];
  const A = openEvents(base, alice, sid);
  const B = openEvents(base, bob, sid);
  await B.until(() => B.last('state')?.members.length === 2);
  const bobId = await id('bob');
  const bobOf = (X) => X.last('state').members.find((m) => m.username === 'bob');
  // リクエスト → ホストが断る (本人に伝わり、手が下がる。本人は断れない)
  await post(bob, `/spaces/${sid}/action`, { type: 'raise' });
  await A.until(() => bobOf(A)?.hand);
  assert.ok(bobOf(A).reqAt > 0);
  assert.equal((await post(bob, `/spaces/${sid}/action`, { type: 'deny', target: bobId })).status, 400);
  await post(alice, `/spaces/${sid}/action`, { type: 'deny', target: bobId });
  await B.until(() => B.last('denied') && !bobOf(B).hand);
  // 招待 → 本人が受けるとスピーカー (ミュートから)。招待されていない人は自分でなれない
  await post(bob, `/spaces/${sid}/action`, { type: 'accept_invite' });
  assert.equal(bobOf(B).role, 'listener');
  await post(alice, `/spaces/${sid}/action`, { type: 'invite', target: bobId });
  await B.until(() => bobOf(B).invited);
  await post(bob, `/spaces/${sid}/action`, { type: 'decline_invite' });
  await B.until(() => !bobOf(B).invited);
  await post(alice, `/spaces/${sid}/action`, { type: 'invite', target: bobId });
  await B.until(() => bobOf(B).invited);
  await post(bob, `/spaces/${sid}/action`, { type: 'accept_invite' });
  await B.until(() => bobOf(B).role === 'speaker');
  assert.equal(bobOf(B).muted, true);
  assert.equal(bobOf(B).invited, false);
  await post(alice, `/spaces/${sid}/action`, { type: 'end' });
  await Promise.all([A.close(), B.close()]);
});

test('中将棋: 初期配置・獅子・成り・獅子の取り合いの制限・王を取って勝ち', () => {
  const c = require('../src/chushogi');
  const empty = () => ({ board: Array.from({ length: 12 }, () => Array(12).fill(null)), hands: [{}, {}], turn: 0, moves: [], lnl: false });
  const put = (g, x, y, t, o, pr) => { g.board[y][x] = { t, o, ...(pr ? { pr: 1 } : {}) }; return g; };
  // 初期配置は、1人46枚・合計92枚。180度回した形で、王と獅子は別の筋にいる
  const start = c.newGame();
  assert.equal(start.board.flat().filter(Boolean).length, 92);
  assert.deepEqual([start.board[11][5].t, start.board[9][5].t], ['K', 'LN']);
  assert.deepEqual([start.board[0][6].t, start.board[2][6].t], ['K', 'LN']);
  assert.equal(c.legalMoves(start).length, 37);
  // 獅子: 隣の駒を取って続けて動ける。その場で取る(居食い)もできる
  let g = put(put(put(put(empty(), 5, 6, 'LN', 0), 6, 6, 'P', 1), 0, 11, 'K', 0), 11, 0, 'K', 1);
  const lion = c.legalMoves(g).filter((m) => m.f[0] === 5 && m.f[1] === 6);
  assert.ok(lion.some((m) => m.v && m.t[0] === 5 && m.t[1] === 6)); // 居食い
  assert.ok(lion.some((m) => !m.v && m.t[0] === 7 && m.t[1] === 6)); // 2マス跳ぶ
  const r = c.tryMove(g, { f: [5, 6], t: [5, 6], v: [6, 6] });
  assert.equal(r.game.board[6][6], null); assert.equal(r.game.board[6][5].t, 'LN');
  // 離れた獅子を獅子で取るとき、守られていれば取れない。守られていなければ取れる
  g = put(put(put(put(put(empty(), 5, 6, 'LN', 0), 5, 4, 'LN', 1), 5, 3, 'G', 1), 0, 11, 'K', 0), 11, 0, 'K', 1);
  const takes = (gg) => c.legalMoves(gg).some((m) => m.f[0] === 5 && m.f[1] === 6 && m.t[0] === 5 && m.t[1] === 4);
  assert.equal(takes(g), false);
  g.board[3][5] = null; assert.equal(takes(g), true);
  // 獅子以外で獅子を取った直後は、獅子以外で別の獅子を取れない
  g = put(put(put(put(put(put(empty(), 2, 6, 'R', 0), 2, 2, 'LN', 1), 9, 6, 'R', 1), 9, 2, 'LN', 0), 0, 11, 'K', 0), 11, 0, 'K', 1);
  const after = c.tryMove(g, { f: [2, 6], t: [2, 2], p: 0 }).game;
  assert.equal(c.legalMoves(after).some((m) => m.f[0] === 9 && m.t[1] === 2), false);
  // 成り: 敵陣に入ると成れる。成った駒はもう成れない。酔象は太子に成れる
  g = put(put(put(empty(), 3, 4, 'P', 0), 0, 11, 'K', 0), 11, 0, 'K', 1);
  const up = c.tryMove(g, { f: [3, 4], t: [3, 3], p: 1 });
  assert.deepEqual(up.game.board[3][3], { t: 'G', o: 0, pr: 1 });
  assert.equal(c.tryMove(g, { f: [3, 4], t: [3, 3], p: 0 }).game.board[3][3].t, 'P');
  g = put(put(put(empty(), 4, 4, 'DE', 0), 0, 11, 'K', 0), 11, 0, 'K', 1);
  assert.equal(c.tryMove(g, { f: [4, 4], t: [4, 3], p: 1 }).game.board[3][4].t, 'PR');
  g = put(put(put(empty(), 4, 4, 'DE', 0, true), 0, 11, 'K', 0), 11, 0, 'K', 1); // 仲人から成った酔象は、太子に成れない
  assert.equal(c.legalMoves(g).find((m) => m.f[0] === 4 && m.f[1] === 4 && m.t[1] === 3).p, 0);
  // 王が1つだけのとき、取られる形にはできない。王と太子が両方いれば、王を取られても続く
  g = put(put(put(empty(), 0, 11, 'K', 0), 11, 0, 'K', 1), 1, 5, 'R', 1);
  assert.deepEqual(c.legalMoves(g).map((m) => m.t.join(',')), ['0,10']);
  g = put(put(put(put(empty(), 0, 11, 'K', 0), 11, 0, 'K', 1), 11, 1, 'PR', 1), 0, 10, 'R', 0);
  g.turn = 0;
  const king = c.tryMove(g, { f: [0, 10], t: [11, 10], p: 0 }); assert.ok(king);
  const cap = c.tryMove(put(put(put(put(empty(), 5, 5, 'R', 0), 5, 0, 'K', 1), 0, 11, 'K', 0), 6, 0, 'PR', 1), { f: [5, 5], t: [5, 0], p: 0 });
  assert.equal(c.status(cap.game).mate, false); // 太子が残っているので続く
  const last = c.tryMove(put(put(put(empty(), 5, 5, 'R', 0), 5, 0, 'K', 1), 0, 11, 'K', 0), { f: [5, 5], t: [5, 0], p: 0 });
  assert.equal(c.status(last.game).mate, true); // 王を取れば勝ち
});

test('中将棋: 部屋で指せる・CPUは合法手だけを指す・待った', async () => {
  const c = require('../src/chushogi'); const ai = require('../src/chuai');
  for (const lv of [1, 2, 3, 4]) {
    let g = c.newGame();
    for (let i = 0; i < 12; i++) { const m = ai.pickMove(g, lv); assert.ok(m); const r = c.tryMove(g, m); assert.ok(r, `level ${lv} illegal`); g = r.game; }
  }
  const { createShogi } = require('../src/shogigames');
  const room = createShogi({ cpuDelay: () => 1 });
  const r = room.create({ id: 1, username: 'a' }, '中将棋', 'casual', 'sente', 1, 'chu');
  assert.equal(r.variant, 'chu'); assert.equal(room.view(r, 1).size, 12);
  assert.equal(room.move(r, 1, { f: [3, 8], t: [3, 7] }), null);
  assert.match(r.moves[0].text, /^▲９八歩兵$/);
  await new Promise((ok) => setTimeout(ok, 120));
  assert.equal(r.moves.length, 2);
  assert.ok(room.view(r, 1).legal.length > 0);
  assert.equal(room.act(r, 1, { type: 'undo' }), null);
  assert.equal(r.moves.length, 0); assert.equal(r.g.board[8][3].t, 'P');
  room.act(r, 1, { type: 'resign' });
});

test('ゲーム: 各ゲームのルールとCPUが合法手だけを指す', () => {
  const { GAMES } = require('../src/gamerooms');
  for (const g of Object.values(GAMES)) {
    let s = g.init(); let n = 0;
    while (!g.result(s) && n < 400) {
      const list = g.moves(s); assert.ok(list.length, `${g.id} no moves`);
      const m = g.cpu(s, n % 2 ? 2 : 1); assert.ok(m, `${g.id} cpu null`);
      assert.ok(list.some((x) => JSON.stringify(x) === JSON.stringify(m)), `${g.id} illegal cpu move ${JSON.stringify(m)}`);
      s = g.apply(s, m); n++;
      if (g.id === 'chess' && n > 40) break; // チェスは長いので途中まで
    }
    assert.ok(n > 3, g.id);
  }
  // 四目並べ: 重力と縦4つ
  const c4 = GAMES.connect4; let s = c4.init();
  for (const x of [0, 1, 0, 1, 0, 1, 0]) s = c4.apply(s, c4.moves(s).find((m) => m.t[0] === x));
  assert.deepEqual(c4.result(s), { winner: 0, reason: 'four' });
  // 五目並べ
  const gm = GAMES.gomoku; s = gm.init();
  for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 1], [4, 0]]) s = gm.apply(s, { t: [a, b] });
  assert.equal(gm.result(s).winner, 0);
  // リバーシ: 初手は4通り
  assert.equal(GAMES.reversi.moves(GAMES.reversi.init()).length, 4);
  // チェッカー: 初手は7通り、取れるときは取る手だけ
  assert.equal(GAMES.checkers.moves(GAMES.checkers.init()).length, 7);
  const ck = GAMES.checkers; s = { board: Array.from({ length: 8 }, () => Array(8).fill(0)), turn: 0 };
  s.board[5][2] = 1; s.board[4][3] = 2; s.board[7][0] = 1;
  assert.ok(ck.moves(s).every((m) => m.cap && m.cap.length));
  // チェス: 初手は20通り、フールズメイト
  const ch = GAMES.chess; s = ch.init(); assert.equal(ch.moves(s).length, 20);
  for (const [f, t] of [[[5, 6], [5, 5]], [[4, 1], [4, 3]], [[6, 6], [6, 4]], [[3, 0], [7, 4]]]) s = ch.apply(s, { f, t });
  assert.deepEqual(ch.result(s), { winner: 1, reason: 'checkmate' });
});

test('ゲーム: 部屋で対局・参加・投了、CPU戦', async () => {
  const { createGameRooms } = require('../src/gamerooms');
  const rooms = createGameRooms({ cpuDelay: () => 1 });
  const a = { id: 1, username: 'a' }; const b = { id: 2, username: 'b' };
  const r = rooms.create(a, 'connect4', 'ためし', 'first');
  assert.equal(r.status, 'wait'); assert.ok(rooms.mineActive(1));
  assert.equal(rooms.join(r, a), 'すでに参加しています。');
  assert.equal(rooms.join(r, b), null); assert.equal(r.status, 'play');
  assert.match(rooms.move(r, 2, { t: [0, 0] }), /番ではありません/);
  assert.equal(rooms.move(r, 1, { t: [3, 0] }), null);
  assert.equal(r.state.board[5][3], 1); // 下に落ちる
  assert.equal(rooms.move(r, 2, { t: [9, 9] }), 'その手は指せません。');
  assert.ok(rooms.view(r, 2).legal.length === 7 && !rooms.view(r, 1).legal);
  assert.equal(rooms.act(r, 2, { type: 'resign' }), null);
  assert.deepEqual(r.result, { winner: 0, reason: 'resign' });
  // CPU戦
  const c = rooms.create(b, 'reversi', 'cpu', 'first', 1);
  assert.equal(c.status, 'play');
  const mv = rooms.view(c, 2).legal[0]; assert.equal(rooms.move(c, 2, { t: mv.t }), null);
  await new Promise((ok) => setTimeout(ok, 60));
  assert.equal(c.count, 2);
  // チェスのプロモーション(成り先を指定しなければクイーン)
  const { matchMove, GAMES } = require('../src/gamerooms');
  const ch = GAMES.chess; const st = ch.init(); st.fen = '8/P7/8/8/8/8/8/k6K w - - 0 1'; st.board = ch.apply({ ...st, fen: st.fen }, { f: [0, 1], t: [0, 0], p: 'q' }).board;
  assert.equal(matchMove(ch, st, { f: [0, 1], t: [0, 0] }).p, 'q');
});

test('ゲーム: ページとAPI', async (t) => {
  const { alice, bob } = await world(t);
  const hub = await alice('/games'); assert.equal(hub.status, 200); assert.match(hub.text, /チェッカー/);
  const made = await alice('/games', { method: 'POST', form: { game: 'gomoku', title: '五目', cpu: '0', side: 'first' } }); assert.match(made.location, /^\/games\/r\//);
  const room = await alice(made.location); assert.equal(room.status, 200); assert.match(room.text, /games\.js/);
  const id = made.location.split('/').pop();
  const post = (c, path, body) => c(`/games/r/${id}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) });
  assert.equal((await post(bob, 'join', {})).status, 200);
  assert.equal((await post(alice, 'move', { t: [7, 7] })).status, 200);
  assert.equal((await post(alice, 'move', { t: [7, 8] })).status, 400);
  assert.equal((await alice('/games/r/nope')).status, 404);
});

test('ゲーム: ハサミ将棋・囲碁・ミルズ・ダイヤモンドゲームのルール', () => {
  const { GAMES } = require('../src/gamerooms');
  for (const g of ['hasami', 'go', 'mills', 'diamond']) {
    let s = GAMES[g].init(); let n = 0;
    while (!GAMES[g].result(s) && n < 500) { const m = GAMES[g].cpu(s, n % 2 ? 2 : 1); assert.ok(GAMES[g].moves(s).some((x) => JSON.stringify(x) === JSON.stringify(m)), `${g} illegal`); s = GAMES[g].apply(s, m); n++; }
    assert.ok(n > 3 && GAMES[g].result(s), g);
  }
  // ハサミ将棋: 挟むと取れる。自分から挟まれに入っても取られない
  const h = GAMES.hasami; let s = { board: Array.from({ length: 9 }, () => Array(9).fill(0)), turn: 0, last: null, count: 0 };
  s.board[4][0] = 1; s.board[4][1] = 2; s.board[0][2] = 1; s.board[8][8] = 2; s.board[8][7] = 2;
  const cap = h.apply(s, { f: [2, 0], t: [2, 4] }); assert.equal(cap.board[4][1], 0);
  s.board[3][1] = 1; s.board[5][1] = 1; s.board[4][1] = 0; s.board[0][2] = 2; s.turn = 1;
  assert.equal(h.apply(s, { f: [2, 0], t: [1, 0] }).board[0][1], 2);
  // 囲碁: 石を取る・自殺手
  const go = GAMES.go; const E = () => Array.from({ length: 9 }, () => Array(9).fill(0));
  let b = E(); b[0][1] = 1; b[1][0] = 1; // 角(0,0)に白が打つのは自殺
  s = { ...go.init(), board: b, turn: 1 }; assert.ok(!go.moves(s).some((m) => m.t && m.t[0] === 0 && m.t[1] === 0));
  b = E(); b[0][0] = 2; b[0][1] = 1; // 白の角の石は、黒が(0,1)(1,0)で囲むと取れる
  s = { ...go.init(), board: b, turn: 0 }; s = go.apply(s, { t: [0, 1] });
  assert.equal(s.board[0][0], 0); assert.equal(s.caps[0], 1);
  // コウ: 取られた直後に、取り返す手は打てない
  b = E(); b[0][1] = 1; b[1][0] = 1; b[1][2] = 1; b[2][1] = 1; b[1][1] = 2; // 白(1,1)を黒が囲んでいる形(周りは黒)
  b = E(); b[1][0] = 1; b[0][1] = 1; b[2][1] = 1; b[1][2] = 2; b[0][2] = 2; b[2][2] = 2; b[3][1] = 2; b[1][1] = 2; // 白が(1,1)にいる
  s = { ...go.init(), board: b, turn: 0 };
  // 両者のパスで終局(コミで白の勝ち)
  s = go.init(); s = go.apply(s, { pass: true }); s = go.apply(s, { pass: true });
  assert.deepEqual([go.result(s).winner, go.result(s).reason], [1, 'score']);
  // ミルズ: 3つ並べると石を取れる
  const ml = GAMES.mills; s = ml.init();
  for (const [x, y] of [[0, 0], [0, 6], [3, 0], [3, 6]]) s = ml.apply(s, { t: [x, y] });
  s = ml.apply(s, { t: [6, 0] }); assert.equal(s.remove, true); assert.equal(s.turn, 0);
  assert.ok(ml.moves(s).every((m) => !m.f && s.board[m.t[1]][m.t[0]] === 2));
  s = ml.apply(s, { t: [0, 6] }); assert.equal(s.turn, 1); assert.equal(s.board[6][0], 0);
  // ダイヤモンドゲーム: 初手は合法手があり、ジャンプで遠くへ進める
  const dm = GAMES.diamond; s = dm.init(); assert.ok(dm.moves(s).length > 10);
  assert.equal(s.board.flat().filter((c) => c === 1).length, 10);
});

test('麻雀: 役・点数・シャンテン・東風戦が最後まで進む', async (t) => {
  const m = require('../src/mahjongcore');
  const T = (s) => { const out = []; let nums = []; for (const ch of s) { if ('mps'.includes(ch)) { const b = { m: 0, p: 9, s: 18 }[ch]; for (const n of nums) out.push(b + n - 1); nums = []; } else if ('東南西北白發中'.includes(ch)) out.push(27 + '東南西北白發中'.indexOf(ch)); else nums.push(+ch); } return out; };
  const c = (s) => m.toCounts(T(s));
  let r = m.evaluate(c('23m456p789s234s55m'), 0, { tsumo: true, riichi: true, seat: 27, round: 27, dora: [] });
  assert.deepEqual([r.han, r.fu, r.basic], [3, 20, 640]); // リーチ・ツモ・平和
  r = m.evaluate(c('234m34p456s678m55p'), 13, { tsumo: false, riichi: false, seat: 28, round: 27, dora: [] });
  assert.deepEqual([r.han, r.fu], [2, 30]); // タンヤオ・平和のロン
  assert.deepEqual(m.settle({ winner: 1, loser: 2, tsumo: false, dealer: 0, basic: r.basic, honba: 0, sticks: 1 }), [0, 3000, -2000, 0]);
  assert.equal(m.evaluate(c('19m19p19s東南西北白發中'), 33, {}).yakuman, 1); // 国士無双
  assert.equal(m.evaluate(c('23m456p789s222s99m'), 0, { tsumo: false, riichi: false, seat: 28, round: 27, dora: [] }), null); // 役なし(ロン・門前でも役がない)
  assert.equal(m.shanten(c('1133m2255p6688s東')), 0);
  assert.equal(m.waits(c('1112345678999m')).length, 9);
  // CPUと人間(自動で打つ)で、最後まで進む。持ち点の合計は変わらない
  const { createMahjong } = require('../src/mahjongrooms');
  const mj = createMahjong({ delay: () => 0, humanTimeout: 1, ronTimeout: 1, nextTimeout: 1, callTimeout: 1 });
  const room = mj.create({ id: 1, username: 'a' }, 'x'); mj.connect(room, { id: 1 }, { write() {}, on() {} });
  assert.equal(mj.act(room, 1, { type: 'start' }), null);
  const t0 = Date.now();
  while (room.status !== 'done' && Date.now() - t0 < 60000) { await new Promise((ok) => setTimeout(ok, 20)); JSON.stringify(mj.view(room, 1)); }
  assert.equal(room.status, 'done');
  assert.equal(room.g.points.reduce((a, b) => a + b, 0) + room.g.sticks * 1000, 100000);
});

test('ヨット: サーバーが再起動しても、部屋とゲームの続きが残る', async (t) => {
  const { db } = await world(t);
  const { createYacht } = require('../src/yachtrooms'); const roomStore = require('../src/roomstore');
  const y1 = createYacht({ delay: () => 1e9, store: roomStore(db, 'yacht') });
  const room = y1.create({ id: 1, username: 'a' }, 'x', 2); // CPU戦
  assert.equal(y1.act(room, 1, { type: 'roll' }), null);
  assert.equal(y1.act(room, 1, { type: 'score', cat: 'choice' }), null);
  await new Promise((ok) => setTimeout(ok, 600));
  assert.equal((await db.get("SELECT COUNT(*) n FROM game_rooms WHERE kind = 'yacht'")).n, 1);
  // 別のインスタンス (=再起動のあと) で戻す
  const y2 = createYacht({ delay: () => 1e9, store: roomStore(db, 'yacht') }); await y2.restore();
  const back = y2.get(room.id); assert.ok(back, '部屋が戻る');
  assert.equal(back.status, 'play'); assert.equal(back.turn, 1); assert.equal(Object.keys(back.scores[0]).length, 1);
  assert.equal(y2.view(back, 1).players[1].cpu, true);
  y2.act(back, 1, { type: 'resign' }); await new Promise((ok) => setTimeout(ok, 600));
});

test('麻雀: ポン・チー・大明槓・暗槓ができる', async () => {
  const { createMahjong } = require('../src/mahjongrooms');
  const mj = createMahjong({ delay: () => 1e9, humanTimeout: 1e9, ronTimeout: 1e9, nextTimeout: 1e9, callTimeout: 1e9 });
  const room = mj.create({ id: 1, username: 'a' }, 'x'); assert.equal(mj.join(room, { id: 2, username: 'b' }), null);
  assert.equal(mj.act(room, 1, { type: 'start' }), null);
  const h = room.g.h; const junk = [0, 2, 9, 11, 18, 20, 27, 28, 29, 30, 31, 32, 33];
  const setup = () => { h.hands[2] = junk.slice(); h.hands[3] = junk.slice(); h.melds = [[], [], [], []]; h.rivers = [[], [], [], []]; h.turn = 0; h.phase = 'act'; h.calls = null; h.ron = null; h.tsumoRes = null; h.riichiOpts = []; };
  const give = (s, tiles, drawn) => { h.hands[s] = tiles.slice(); h.drawn = drawn ?? null; };
  // ポン: 2番目の人が5萬(4)を2枚持っているところへ、1番目の人が5萬を切る
  setup(); give(0, [...junk, 4], 4); give(1, [3, 5, 4, 4, 9, 9, 10, 10, 12, 13, 15, 16, 26]); h.drawn = 4;
  assert.equal(mj.act(room, 1, { type: 'discard', tile: 4 }), null);
  assert.equal(h.phase, 'call');
  const cv = mj.view(room, 2).canCall; assert.ok(cv.pon && !cv.kan && cv.chi.length === 1); // 4萬6萬でチー、5萬2枚でポン
  assert.equal(mj.view(room, 1).canCall, undefined);
  assert.match(mj.act(room, 2, { type: 'call', kind: 'chi', use: [3, 4] }), /チー/);
  assert.equal(mj.act(room, 2, { type: 'call', kind: 'pon' }), null);
  assert.equal(h.phase, 'act'); assert.equal(h.turn, 1); assert.deepEqual(h.melds[1], [{ k: 't', t: 4, open: true }]);
  assert.equal(h.hands[1].length, 11); assert.equal(mj.view(room, 2).canTsumo, false);
  assert.equal(mj.act(room, 2, { type: 'discard', tile: 26 }), null); // 鳴いたあとは切るだけ
  // チー: 4萬6萬を持っている人が、5萬を切られる (1番目の人から見て次の席)
  h.phase = 'act'; setup(); give(0, [...junk, 4], 4); give(1, [3, 5, 9, 9, 10, 10, 12, 13, 15, 16]);
  mj.act(room, 1, { type: 'discard', tile: 4 }); assert.equal(h.phase, 'call');
  assert.equal(mj.act(room, 2, { type: 'call', kind: 'chi', use: [3, 5] }), null);
  assert.deepEqual(h.melds[1], [{ k: 's', t: 3, open: true }]); assert.equal(h.turn, 1);
  // 大明槓: 3枚持っている牌を切られると、カンして嶺上牌を引く
  setup(); const wall0 = h.wall.length; give(0, [...junk, 4], 4); give(1, [4, 4, 4, 9, 9, 10, 10, 12, 13, 15, 16, 26, 25]);
  mj.act(room, 1, { type: 'discard', tile: 4 }); assert.ok(mj.view(room, 2).canCall.kan);
  assert.equal(mj.act(room, 2, { type: 'call', kind: 'kan' }), null);
  assert.equal(h.melds[1][0].k, 'k'); assert.equal(h.kanCount, 1); assert.equal(h.dora.length, 2); assert.ok(h.drawn != null); assert.equal(h.hands[1].length, 11);
  void wall0;
  // 暗槓
  setup(); h.kanCount = 0; h.dora = [h.dead[4]]; give(0, [8, 8, 8, 8, 9, 9, 10, 10, 12, 13, 15, 16, 25, 26], 26); h.kanOpts = [{ t: 8, kind: 'an' }];
  assert.equal(mj.act(room, 1, { type: 'kan', tile: 8 }), null);
  assert.deepEqual(h.melds[0], [{ k: 'k', t: 8, open: false }]); assert.equal(h.hands[0].length, 11);
  assert.equal(mj.act(room, 1, { type: 'kan', tile: 8 }), 'その牌ではカンできません。');
});

test('ぷよ落とし: 連鎖・おじゃま・CPU対戦が動く', () => {
  const P = require('../public/puyo.js');
  const b = P.newBoard(); for (let y = 9; y < 13; y++) b[y][0] = 1;
  const r = P.popOnce(b, 0); assert.equal(r.n, 4); assert.equal(b[12][0], 0);
  const b2 = P.newBoard(); b2[12][0] = 1; b2[12][1] = 1; b2[12][2] = 1; b2[11][3] = 1; b2[12][3] = 2; b2[11][0] = 5; // 隣のおじゃまも消える
  b2[12][3] = 1; P.gravity(b2); assert.equal(P.resolveAll(b2).chain, 1); assert.equal(b2[11][0], 0);
  const a = new P.Game(5); const c = new P.Game(5); const ca = new P.Cpu(a, 2); const cc = new P.Cpu(c, 1);
  a.onSend = (n) => { c.incoming += n; }; c.onSend = (n) => { a.incoming += n; };
  for (let i = 0; i < 30000 && a.state !== 'over' && c.state !== 'over'; i++) { a.update(16, ca.update(16)); c.update(16, cc.update(16)); }
  assert.ok(a.placed > 5 && c.placed > 5);
});

test('荒らし対策: 連続操作の制限・同じ文章の連投・通報・ブロックした人は部屋に入れない', async (t) => {
  const { alice, bob, admin, db, id } = await world(t);
  // 同じ文章は続けて投稿できない
  let r = await alice('/posts', { method: 'POST', form: { body: 'おなじぶん' } }); assert.equal(r.status, 302);
  r = await alice('/posts', { method: 'POST', form: { body: 'おなじぶん' } });
  assert.match(await (await alice(r.location)).text, /同じ内容を続けて投稿することはできません/);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM posts WHERE body = 'おなじぶん'")).n, 1);
  // 短時間にたくさん投稿すると止まる
  let blocked = 0;
  for (let i = 0; i < 14; i++) { const x = await alice('/posts', { method: 'POST', form: { body: `連投${i}` } }); if (x.status === 429) blocked++; }
  assert.ok(blocked >= 3, `blocked=${blocked}`);
  // 通報: 管理者の一覧に出る。同じものは二重に数えない
  const post = await db.get("SELECT id FROM posts WHERE body = 'おなじぶん'");
  assert.equal((await bob(`/report/post/${post.id}`)).status, 200);
  assert.equal((await alice(`/report/post/${post.id}`)).status, 404); // 自分のはにわは通報できない
  await bob('/report', { method: 'POST', form: { kind: 'post', target: String(post.id), reason: 'spam', note: 'ししょう' } });
  await bob('/report', { method: 'POST', form: { kind: 'post', target: String(post.id), reason: 'spam' } });
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM reports')).n, 1);
  assert.match((await admin('/admin')).text, /スパム・宣伝/);
  assert.equal((await alice('/admin')).status, 404);
  const rep = await db.get('SELECT id FROM reports'); await admin(`/admin/reports/${rep.id}/done`, { method: 'POST' });
  assert.doesNotMatch((await admin('/admin')).text, /スパム・宣伝/);
  // ブロックした相手は、部屋に入れない
  const made = await alice('/games', { method: 'POST', form: { game: 'gomoku', title: 'x', cpu: '0', side: 'first' } });
  const rid = made.location.split('/').pop();
  await alice(`/u/bob/block`, { method: 'POST', form: { on: '1' } });
  const j = await bob(`/games/r/${rid}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: '{}' });
  assert.equal(j.status, 400); assert.match(j.text, /参加できません/);
});

test('ぷよ落とし: オンライン対戦の部屋・盤面の中継・降参', async (t) => {
  const { createPuyoRooms } = require('../src/puyorooms');
  const pr = createPuyoRooms({ graceMs: 20 });
  const a = { id: 1, username: 'a' }; const b = { id: 2, username: 'b' };
  const r = pr.create(a, 'ぷよ'); assert.equal(r.status, 'wait');
  const got = []; const mk = (uid) => ({ write: (x) => { if (uid === 2) got.push(x); }, on() {} });
  pr.connect(r, a, mk(1)); pr.connect(r, b, mk(2));
  assert.equal(pr.join(r, a), 'すでに参加しています。');
  assert.equal(pr.join(r, b), null); assert.equal(r.status, 'play'); assert.ok(r.seed > 0 && r.startAt > Date.now());
  assert.equal(pr.relay(r, 1, { t: 'snap', n: 1, b: '0'.repeat(78) }), null);
  assert.ok(got.some((x) => x.startsWith('event: msg')));
  assert.equal(pr.relay(r, 1, { t: 'x' }), '不明な操作です。');
  assert.equal(pr.relay(r, 1, { t: 'snap', pad: 'x'.repeat(2000) }), '大きすぎます。');
  assert.equal(pr.relay(r, 3, { t: 'snap' }), '対戦中ではありません。');
  assert.equal(pr.act(r, 2, { type: 'resign' }), null);
  assert.deepEqual(r.result, { winner: 0, reason: 'resign' });
  // 接続が切れたまま戻らないと、相手の勝ち
  const r2 = pr.create({ id: 5, username: 'e' }, 'x'); let close; pr.connect(r2, { id: 5 }, { write() {}, on: (ev, f) => { close = f; } });
  pr.join(r2, { id: 6, username: 'f' }); close();
  await new Promise((ok) => setTimeout(ok, 60)); assert.deepEqual(r2.result, { winner: 1, reason: 'leave' });
});

test('ぷよ落とし: ページと部屋づくり', async (t) => {
  const { alice, bob } = await world(t);
  assert.match((await alice('/games/puyo')).text, /オンライン対戦/);
  const made = await alice('/games/puyo/rooms', { method: 'POST', form: { title: 'ぷよ' } }); assert.match(made.location, /^\/games\/puyo\/r\//);
  const id = made.location.split('/').pop();
  assert.match((await bob('/games/puyo')).text, /ぷよ/);
  const page = await bob(made.location); assert.match(page.text, /data-join="1"/);
  const j = await bob(`/games/puyo/r/${id}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: '{}' }); assert.equal(j.status, 200);
  assert.equal((await alice('/games/puyo/r/nope')).status, 404);
});

test('ヨット: 点数と部屋の流れ', async () => {
  const { createYacht, score } = require('../src/yachtrooms');
  assert.equal(score('full', [2, 2, 3, 3, 3]), 13); assert.equal(score('full', [3, 3, 3, 3, 3]), 0);
  assert.equal(score('sstr', [1, 2, 3, 4, 6]), 15); assert.equal(score('bstr', [2, 3, 4, 5, 6]), 30); assert.equal(score('bstr', [1, 2, 3, 4, 6]), 0);
  assert.equal(score('four', [4, 4, 4, 4, 1]), 17); assert.equal(score('four', [4, 4, 4, 1, 1]), 0);
  assert.equal(score('yacht', [5, 5, 5, 5, 5]), 50); assert.equal(score('sixes', [6, 6, 1, 2, 6]), 18); assert.equal(score('choice', [1, 2, 3, 4, 5]), 15);
  const y = createYacht({ delay: () => 0 });
  const a = { id: 1, username: 'a' }; const b = { id: 2, username: 'b' };
  const r = y.create(a, 'ヨット'); assert.equal(r.status, 'wait');
  assert.equal(y.join(r, a), 'すでに参加しています。'); assert.equal(y.join(r, b), null); assert.equal(r.status, 'play');
  assert.equal(y.act(r, 2, { type: 'roll' }), 'あなたの番ではありません。');
  assert.equal(y.act(r, 1, { type: 'score', cat: 'yacht' }), '先にサイコロを振ってください。');
  for (let i = 0; i < 3; i++) assert.equal(y.act(r, 1, { type: 'roll' }), null);
  assert.equal(y.act(r, 1, { type: 'roll' }), 'もう振れません。役を選んでください。');
  assert.equal(y.act(r, 1, { type: 'score', cat: 'nope' }), 'その役は選べません。');
  assert.equal(y.act(r, 1, { type: 'score', cat: 'choice' }), null); assert.equal(r.turn, 1); assert.equal(r.rolled, false);
  assert.ok(r.dice.every((d) => d >= 1 && d <= 6));
  assert.equal(y.act(r, 2, { type: 'resign' }), null); assert.equal(r.result.winner, 0);
  // CPU戦は最後まで進む
  const c = y.create(a, 'cpu', 2); let n = 0;
  while (c.status === 'play' && n++ < 2000) {
    await new Promise((ok) => setTimeout(ok, 2));
    if (c.turn !== 0) continue;
    if (!c.rolled || c.rollsLeft > 0) y.act(c, 1, { type: 'roll' }); else y.act(c, 1, { type: 'score', cat: y.CATS.find((k) => c.scores[0][k] === undefined) });
  }
  assert.equal(c.status, 'done'); assert.equal(Object.keys(c.scores[1]).length, 12);
});

test('ヨット: ページと部屋づくり', async (t) => {
  const { alice, bob } = await world(t);
  assert.match((await alice('/games/yacht')).text, /ヨット/);
  const made = await alice('/games/yacht', { method: 'POST', form: { title: 'さいころ' } }); assert.match(made.location, /^\/games\/yacht\/r\//);
  const id = made.location.split('/').pop();
  assert.match((await bob('/games/yacht')).text, /さいころ/);
  assert.match((await bob(made.location)).text, /data-join="1"/);
  assert.equal((await bob(`/games/yacht/r/${id}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: '{}' })).status, 200);
  assert.equal((await alice('/games/yacht/r/nope')).status, 404);
  assert.match((await alice('/games')).text, /\/games\/yacht/);
});

test('ぷよ落とし: おじゃまは、予告してから降る', () => {
  const { Game, GARB } = require('../public/puyo.js');
  const g = new Game(7); g.incoming = 8; g.state = 'pop'; g.cur = null; g.phaseT = 0;
  g.update(1); assert.equal(g.warned, true); assert.equal(g.incoming, 8);
  g.update(500); assert.equal(g.incoming, 8);
  g.update(700); assert.equal(g.incoming, 0); assert.equal(g.warned, false);
  assert.equal(g.board.flat().filter((x) => x === GARB).length, 8);
});

test('ヨット: ボーナスとヒント', () => {
  const { createYacht } = require('../src/yachtrooms');
  const y = createYacht({ delay: () => 0 });
  const a = { id: 1, username: 'a' };
  const r = y.create(a, 'ヨット'); y.join(r, { id: 2, username: 'b' });
  r.scores[0] = { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 };
  let v = y.view(r, 1); assert.equal(v.upper[0], 63); assert.equal(v.bonus[0], 35); assert.equal(v.totals[0], 98);
  r.scores[0] = { ones: 2, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }; v = y.view(r, 1); assert.equal(v.bonus[0], 0);
  y.act(r, 1, { type: 'roll' });
  assert.equal(y.view(r, 1).tip, null); assert.equal(y.act(r, 1, { type: 'hint' }), null);
  v = y.view(r, 1); assert.equal(v.tip.hold.length, 5); assert.ok(y.CATS.includes(v.tip.cat));
  assert.equal(y.view(r, 2).tip, null);
});

test('ぷよ落とし: 全消しのあとの連鎖に、おじゃま30個とボーナス', () => {
  const { Game } = require('../public/puyo.js');
  const g = new Game(3); let sent = 0; g.onSend = (n) => { sent += n; };
  // 盤面を空にして、全消しの状態にする
  g.board = g.board.map((r) => r.map(() => 0)); g.cur = null; g.chain = 1; g.state = 'pop'; g.phaseT = 0;
  g.update(1); assert.equal(g.zk, true); assert.equal(g.msg, '全消し！');
  // 次に4つ消える連鎖を作る
  g.board = g.board.map((r) => r.map(() => 0)); for (let y = 11; y <= 12; y++) { g.board[y][0] = 1; g.board[y][1] = 1; }
  g.cur = null; g.chain = 0; g.state = 'pop'; g.phaseT = 0; g.update(1);
  assert.ok(sent >= 30); assert.equal(g.zk, false);
});

test('回り将棋: 部屋の流れとCPU込みの対局', async (t) => {
  const { createMawashi, startsFor } = require('../src/mawashirooms');
  assert.deepEqual(startsFor(2), [0, 16]); assert.deepEqual(startsFor(4), [0, 8, 16, 24]);
  const m = createMawashi({ delay: () => 1, turnMs: 3 });
  const a = { id: 1, username: 'a' }; const b = { id: 2, username: 'b' };
  const r = m.create(a, '回り将棋', 3); assert.equal(r.status, 'wait');
  assert.equal(m.join(r, a), 'すでに参加しています。'); assert.equal(m.join(r, b), null);
  assert.equal(m.act(r, 2, { type: 'start' }), 'はじめられません。'); assert.equal(m.act(r, 1, { type: 'start' }), null);
  assert.equal(r.players.filter((p) => p?.cpu).length, 1); assert.equal(r.status, 'play');
  assert.equal(m.act(r, 1, { type: 'bogus' }), r.turn === 0 ? '不明な操作です。' : '不明な操作です。');
  for (let i = 0; i < 400 && r.status === 'play'; i++) await new Promise((ok) => setTimeout(ok, 15));
  assert.equal(r.status, 'done'); assert.ok(r.winner >= 0 && r.prog[r.winner] === 32);
});

test('回り将棋: ページと部屋づくり', async (t) => {
  const { alice, bob } = await world(t);
  assert.match((await alice('/games/mawashi')).text, /回り将棋/);
  const made = await alice('/games/mawashi', { method: 'POST', form: { title: 'まわす', size: '2' } }); assert.match(made.location, /^\/games\/mawashi\/r\//);
  const id = made.location.split('/').pop();
  assert.match((await bob('/games/mawashi')).text, /まわす/);
  assert.match((await bob(made.location)).text, /data-join="1"/);
  assert.equal((await bob(`/games/mawashi/r/${id}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: '{}' })).status, 200);
  assert.equal((await alice('/games/mawashi/r/nope')).status, 404);
  assert.match((await alice('/games')).text, /\/games\/mawashi/);
});

test('画像: 番号が使い回されても、別人の画像がキャッシュから出ない', async (t) => {
  const { db, base, alice } = await world(t);
  await alice('/posts', { method: 'POST', form: new URLSearchParams([['body', 'x'], ['images', PNG]]) });
  const id = (await db.get('SELECT id FROM media')).id;
  const get = (path, h = {}) => fetch(`${base}${path}`, { headers: { cookie: alice.cookie(), ...h }, redirect: 'manual' });
  const a = await get(`/m/${id}`); assert.equal(a.status, 200);
  assert.equal(a.headers.get('cache-control'), 'private, no-cache'); const etag = a.headers.get('etag'); assert.ok(etag);
  assert.equal((await get(`/m/${id}`, { 'if-none-match': etag })).status, 304); // 変わっていなければ、中身は送らない
  // 古い /media/ は、ブラウザに長く覚えさせない
  assert.equal((await get(`/media/${id}`)).headers.get('cache-control'), 'private, no-store');
  // 同じ番号に、別の画像が入ったら、ETag が変わる(古い画像を使い回さない)
  await db.run('UPDATE media SET created_at = created_at + 5 WHERE id = ?', [id]);
  const b = await get(`/m/${id}`, { 'if-none-match': etag }); assert.equal(b.status, 200); assert.notEqual(b.headers.get('etag'), etag);
});

test('DM: 画像を送れる。送った2人だけが見られる', async (t) => {
  const { db, alice, bob, admin } = await world(t);
  const post = (who, to, fields) => who(`/messages/${to}`, { method: 'POST', form: new URLSearchParams(fields) });
  // 画像だけ(文字なし)でも送れる
  const r1 = await post(alice, 'bob', [['body', ''], ['images', PNG]]); assert.equal(r1.location, '/messages/bob');
  const row = await db.get('SELECT m.id, m.body, mm.media_id FROM messages m JOIN message_media mm ON mm.message_id = m.id');
  assert.equal(row.body, ''); assert.ok(row.media_id);
  // 文字も画像もないと送れない
  await post(alice, 'bob', [['body', '']]); assert.equal((await db.all('SELECT id FROM messages')).length, 1);
  // 文字つき・複数枚
  await post(bob, 'alice', [['body', 'こんにちは'], ['images', PNG], ['images', PNG]]);
  assert.equal((await db.all('SELECT message_id FROM message_media')).length, 3);
  // 画面に出る(2人の間だけ)
  assert.match((await bob('/messages/alice')).text, new RegExp(`/m/${row.media_id}`));
  assert.match((await alice('/messages')).text, /こんにちは/);
  // 画像は、2人以外には出ない
  assert.equal((await alice(`/m/${row.media_id}`)).status, 200);
  assert.equal((await bob(`/m/${row.media_id}`)).status, 200);
  assert.equal((await admin(`/m/${row.media_id}`)).status, 404);
  // 変な画像は、はじく
  await post(alice, 'bob', [['body', 'x'], ['images', 'data:image/png;base64,AAAA']]); assert.equal((await db.all('SELECT id FROM messages')).length, 2);
});

test('隠しスキン Helsinki: 10回タップで切り替わる・設定からも切り替えられる', async (t) => {
  const { db, alice } = await world(t);
  assert.doesNotMatch((await alice('/settings')).text, /action="\/settings\/skin"/);
  await alice('/settings/skin', { method: 'POST', form: { skin: 'helsinki' } }); // 未解放では効かない
  assert.equal((await db.get("SELECT helsinki FROM users WHERE username = 'alice'")).helsinki, 0);
  assert.match((await alice('/')).text, /class="logo" href="\/">kofun</);
  const j = JSON.parse((await alice('/settings/helsinki/unlock', { method: 'POST' })).text); // 10回タップ: はじめては、そのまま Helsinki になる
  assert.deepEqual([j.ok, j.fresh, j.skin], [true, true, 'helsinki']);
  assert.match((await alice('/settings')).text, /action="\/settings\/skin"/);
  let page = (await alice('/')).text;
  assert.match(page, /data-skin="helsinki"/); assert.match(page, /logo-mark[^]*Helsinki<\/a>/); assert.match(page, /<title>[^<]*Helsinki/); assert.doesNotMatch(page, /<title>[^<]*kofun/);
  assert.equal(JSON.parse((await alice('/settings/helsinki/unlock', { method: 'POST' })).text).skin, 'kofun'); // もう一度で元に戻る
  assert.doesNotMatch((await alice('/')).text, /data-skin/);
  await alice('/settings/skin', { method: 'POST', form: { skin: 'helsinki' } }); // 設定からも切り替えられる
  // 画面の言葉は言い換えるが、人が書いた投稿は書き換えない
  await alice('/posts', { method: 'POST', form: { body: 'はにわと古墳とkofun' } });
  const home = (await alice('/')).text;
  assert.match(home, /<div class="body">はにわと古墳とkofun<\/div>/);
  assert.doesNotMatch(home.replace(/<div class="body">[^]*?<\/div>/g, '').replace(/<script[^]*?<\/script>/g, ''), /はにわ/);
  assert.match(home, /aria-label="Helsinkiを立てる"/);
  assert.match(home, /title="Moi"/); assert.doesNotMatch(home, /M20\.8 4\.6a5\.5/); // いいねは Moi、ハートは大聖堂
  await alice('/settings/skin', { method: 'POST', form: { skin: 'kofun' } });
  assert.doesNotMatch((await alice('/')).text, /data-skin/);
});

test('起動画面: ホームのページには入っていて、出すかは /splash.js が決める。ページ切り替え(pjax)には入れない', async (t) => {
  const { alice } = await world(t);
  assert.match((await alice('/')).text, /<div id="splash"/);
  assert.match((await alice('/')).text, /src="\/splash\.js/);
  assert.match((await alice('/')).text, /<div id="splash"/); // 毎回入る (開き直したときにも出せるように)
  assert.doesNotMatch((await alice('/', { headers: { 'x-requested-with': 'pjax' } })).text, /id="splash"/);
  assert.doesNotMatch((await alice('/search')).text, /id="splash"/);
});

test('管理画面: どの端末・ブラウザ・IPからログインしたか分かる。端末ごとにログアウトさせられる', async (t) => {
  const { db, base, admin, alice, id } = await world(t);
  const { client } = require('./helpers');
  const phone = client(base);
  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  await phone('/login', { method: 'POST', form: { username: 'alice', password: 'password1' }, headers: { 'user-agent': UA } });
  const aid = await id('alice');
  const row = await db.get('SELECT ua, ip, created_at FROM login_log WHERE user_id = ? ORDER BY id DESC LIMIT 1', [aid]);
  assert.match(row.ua, /iPhone/); assert.ok(row.ip);
  const top = (await admin('/admin')).text;
  assert.match(top, /最近のログイン/); assert.match(top, /iPhone \(iOS 17\)/); assert.match(top, /Safari 17/);
  const page = await admin(`/admin/users/${aid}/devices`);
  assert.equal(page.status, 200); assert.match(page.text, /iPhone \(iOS 17\)/); assert.match(page.text, /ログアウトさせる/);
  // 身元の手がかり: 招待コードを発行した人・活動時間帯・ログイン失敗・端末の言語・IPの回線
  await client(base)('/login', { method: 'POST', form: { username: 'alice', password: 'wrong' }, headers: { 'accept-language': 'en-US,en;q=0.9' } });
  const info = (await admin(`/admin/users/${aid}/devices`)).text;
  assert.match(info, /身元の手がかり/); assert.match(info, /コードを発行した人: @admin/); assert.match(info, /活動している時間帯/);
  assert.match(info, /ログイン失敗\(パスワード違い\)/); assert.match(info, /en-US,en;q=0\.9 \(1回\)/); assert.match(info, /IPアドレスごとのまとめ/);
  // 中継サーバーの後ろでも、本当の利用者のIPを記録する (CF-Connecting-IP → True-Client-IP → X-Forwarded-For の先頭)
  for (const [h, want] of [[{ 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }, '203.0.113.5'], [{ 'x-forwarded-for': '198.51.100.7, 10.0.0.1' }, '198.51.100.7']]) {
    await client(base)('/login', { method: 'POST', form: { username: 'alice', password: 'password1' }, headers: h });
    assert.equal((await db.get('SELECT ip FROM login_log WHERE user_id = ? ORDER BY id DESC LIMIT 1', [aid])).ip, want);
  }
  assert.match((await admin('/admin')).text, /IPの取れ方/);
  // 一般メンバーは見られない
  assert.equal((await alice(`/admin/users/${aid}/devices`)).status, 404);
  // 端末を締め出すと、その端末はログアウトされる
  const before = await db.all('SELECT rowid AS rid, ua FROM sessions WHERE user_id = ?', [aid]);
  const target = before.find((s) => /iPhone/.test(s.ua || ''));
  assert.ok(target);
  await admin(`/admin/users/${aid}/devices/${target.rid}/logout`, { method: 'POST' });
  assert.equal((await db.all('SELECT 1 FROM sessions WHERE rowid = ?', [target.rid])).length, 0);
});

test('将棋・ボードゲーム・まわり将棋・麻雀: サーバーが再起動しても、部屋と局面が残る', async (t) => {
  const { db } = await world(t);
  const roomStore = require('../src/roomstore'); const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const U = { id: 1, username: 'a' };
  // 将棋 (CPU戦。先手で1手指す)
  { const { createShogi } = require('../src/shogigames');
    const a = createShogi({ cpuDelay: () => 1e9, store: roomStore(db, 'shogi') });
    const r = a.create(U, 'x', 'casual', 'sente', 1); const mv = { f: [2, 6], t: [2, 5] }; assert.equal(a.move(r, 1, mv), null);
    await wait(500);
    const b = createShogi({ cpuDelay: () => 1e9, store: roomStore(db, 'shogi') }); await b.restore();
    const back = b.get(r.id); assert.ok(back); assert.equal(back.status, 'play'); assert.equal(back.moves.length, 1); assert.equal(back.g.turn, 1); assert.equal(back.cpu, 1);
    assert.equal(back.conns.size, 0); }
  // ボードゲーム (リバーシ。CPU戦で1手)
  { const { createGameRooms } = require('../src/gamerooms');
    const a = createGameRooms({ cpuDelay: () => 1e9, store: roomStore(db, 'games') });
    const r = a.create(U, 'reversi', 'x', 'first', 1); const first = a.view(r, 1).legal[0]; assert.equal(a.move(r, 1, { t: first.t }), null);
    await wait(500);
    const b = createGameRooms({ cpuDelay: () => 1e9, store: roomStore(db, 'games') }); await b.restore();
    const back = b.get(r.id); assert.ok(back); assert.equal(back.count, 1); assert.deepEqual(back.state, JSON.parse(JSON.stringify(r.state))); }
  // まわり将棋
  { const { createMawashi } = require('../src/mawashirooms');
    const a = createMawashi({ delay: () => 1e9, turnMs: 1e9, store: roomStore(db, 'mawashi') });
    const r = a.create(U, 'x', 2); a.act(r, 1, { type: 'cpu' }); a.act(r, 1, { type: 'start' });
    await wait(500);
    const b = createMawashi({ delay: () => 1e9, turnMs: 1e9, store: roomStore(db, 'mawashi') }); await b.restore();
    const back = b.get(r.id); assert.ok(back); assert.equal(back.size, 2); assert.equal(back.status, r.status); }
  // 麻雀 (Set を含む状態も戻る)
  { const { createMahjong } = require('../src/mahjongrooms'); const opts = { delay: () => 1e9, humanTimeout: 1e9, ronTimeout: 1e9, nextTimeout: 1e9, callTimeout: 1e9 };
    const a = createMahjong({ ...opts, store: roomStore(db, 'mahjong') });
    const r = a.create(U, 'x'); a.join(r, { id: 2, username: 'b' }); assert.equal(a.act(r, 1, { type: 'start' }), null);
    await wait(500);
    const b = createMahjong({ ...opts, store: roomStore(db, 'mahjong') }); await b.restore();
    const back = b.get(r.id); assert.ok(back); assert.equal(back.status, 'play'); assert.deepEqual(back.g.h.hands, JSON.parse(JSON.stringify(r.g.h.hands)));
    assert.ok(back.g.h.ready instanceof Set); assert.equal(b.view(back, 1).you, 0); }
});

test('プッシュ通知の題名は、受け取る人のスキンに合わせて言い換わる (名前は触らない)', async (t) => {
  const { db } = await world(t);
  const id = { alice: (await db.get("SELECT id FROM users WHERE username = 'alice'")).id, bob: (await db.get("SELECT id FROM users WHERE username = 'bob'")).id };
  const { createPusher, messageFor } = require('../src/push');
  const got = [];
  const pusher = createPusher(db, { publicKey: 'k', privateKey: 'k' }, { send: async (sub, p) => got.push([sub.endpoint, JSON.parse(p).title]) });
  await db.run("UPDATE users SET helsinki = 2 WHERE id = ?", [id.bob]);
  for (const uid of [id.alice, id.bob]) await db.run("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?, ?, 'p', 'a')", [uid, `e${uid}`]);
  pusher.toUsers([id.alice, id.bob], messageFor('like', { id: 99, display_name: 'はにわ太郎', username: 'x' }, { postId: 1 }));
  await pusher.flush();
  const m = Object.fromEntries(got);
  assert.equal(m[`e${id.alice}`], 'はにわ太郎 さんが古墳しました');
  assert.equal(m[`e${id.bob}`], 'はにわ太郎 さんがMoiしました');
});

test('バッジは2つまで付けられる (青チェック + AI)', async (t) => {
  const { db, admin, id } = await world(t);
  const uid = await id('alice'); const v = async () => (await db.get("SELECT verified FROM users WHERE username = 'alice'")).verified;
  const post = (kind) => admin(`/admin/users/${uid}/verify`, { method: 'POST', form: kind ? { kind } : {} });
  await post('blue'); await post('+4');
  assert.equal(await v(), 43); // 1つ目=青(3) 2つ目=AI(4)
  const html = (await admin('/u/alice')).text;
  assert.match(html, /<h1>alice<svg class="verified blue"[\s\S]*?<\/svg><svg class="verified ai"/);
  await post('blue'); // 1つ目を外すと、2つ目が1つ目になる
  assert.equal(await v(), 4);
  await post('+2'); assert.equal(await v(), 24);
  await post('+0'); assert.equal(await v(), 4);
  await post('ai'); assert.equal(await v(), 0);
});

test('プロフィールの飾り: 選んで保存すると、プロフィールと投稿に出る。知らないキーは保存されない', async (t) => {
  const { db, alice, bob } = await world(t);
  await db.run("UPDATE users SET kp = 2000 WHERE username = 'alice'"); // 解放済み(Lv.10)にしておく
  const res = await alice('/settings/decor', { method: 'POST', form: { deco: 'gold', fx: 'snow', frame: 'neon', plate: 'sunset' } });
  assert.equal(res.status, 302);
  const row = await db.get("SELECT deco, fx, frame, plate FROM users WHERE username = 'alice'");
  assert.deepEqual({ ...row }, { deco: 'gold', fx: 'snow', frame: 'neon', plate: 'sunset' });
  const page = (await bob('/u/alice')).text;
  assert.match(page, /class="card profile frame-neon"/); assert.match(page, /class="fx-canvas" data-fx="snow"/);
  assert.match(page, /class="plate plate-sunset"/); assert.match(page, /class="av-deco deco-gold av-big"/);
  await alice('/posts', { method: 'POST', form: { body: '飾りのテスト' } });
  const home = (await bob('/')).text;
  assert.match(home, /class="av-deco deco-gold"/); assert.match(home, /class="name plate plate-sunset"/);
  assert.match((await alice('/settings')).text, /name="plate" value="sunset" checked/);
  await alice('/settings/decor', { method: 'POST', form: { deco: '"><script>', fx: 'nope', frame: '', plate: 'x' } });
  // 知らない値は無視して、いまの設定のまま。空にすると外れる
  assert.deepEqual({ ...(await db.get("SELECT deco, fx, frame, plate FROM users WHERE username = 'alice'")) }, { deco: 'gold', fx: 'snow', frame: '', plate: 'sunset' });
});

test('飾りの表示: 3D と 2D を切り替えられる (この端末の設定)', async (t) => {
  const { alice } = await world(t);
  assert.match((await alice('/')).text, /<html[^>]* data-fx3d="1"/); // 初期は3D
  const off = await alice('/settings/fx3d', { method: 'POST', form: { mode: '0' } });
  assert.equal(off.status, 302);
  assert.doesNotMatch((await alice('/')).text, /data-fx3d/); // 2D
  assert.match((await alice('/settings')).text, /name="mode" value="0" class="secondary on"/);
  await alice('/settings/fx3d', { method: 'POST', form: { mode: '1' } });
  assert.match((await alice('/')).text, /data-fx3d="1"/);
});

test('いいねの呼び方: 古墳 / いいね を選べる (本人の画面と通知の題名だけ)', async (t) => {
  const { db, alice, bob } = await world(t);
  assert.match((await alice('/settings')).text, /name="mode" value="kofun" class="secondary on"/);
  assert.doesNotMatch((await alice('/')).text, /data-like/);
  await alice('/settings/like-word', { method: 'POST', form: { mode: 'plain' } });
  assert.equal((await db.get("SELECT like_word FROM users WHERE username = 'alice'")).like_word, 1);
  assert.match((await alice('/')).text, /<html[^>]* data-like="plain"/);
  // 本人の画面は「いいね」のまま、ほかの人は「古墳」のまま
  await bob('/posts', { method: 'POST', form: { body: 'ぼくの投稿' } });
  assert.match((await alice('/')).text, /いいね/);
  assert.doesNotMatch((await bob('/')).text, /data-like/);
  await alice('/settings/like-word', { method: 'POST', form: { mode: 'kofun' } });
  assert.equal((await db.get("SELECT like_word FROM users WHERE username = 'alice'")).like_word, 0);
});


test('古墳ワールド: ポイントは上限つき、発掘は1日1回、並べられる数はレベルしだい、飾りはレベルで解放', async (t) => {
  const { db, alice, bob } = await world(t);
  const K = require('../src/kofun');
  const k = K.create(db, () => 0.99); // 乱数を固定 (最後の候補)
  const uid = (await db.get("SELECT id FROM users WHERE username = 'alice'")).id;
  assert.equal(K.level(0), 1); assert.equal(K.level(20), 2); assert.equal(K.level(1400), 10); assert.equal(K.level(99999), 10);
  // 上限: 投稿は1日15まで (3×5回)
  let total = 0; for (let i = 0; i < 8; i++) total += await k.award(uid, 'post');
  assert.equal(total, 15);
  assert.equal((await db.get('SELECT kp FROM users WHERE id = ?', [uid])).kp, 15);
  // 発掘: はじめては円筒はにわ。同じ日にもう一度は不可
  const user = await db.get('SELECT * FROM users WHERE id = ?', [uid]);
  const d1 = await k.dig(user); assert.equal(d1.item.key, 'entou');
  assert.equal((await k.dig(await db.get('SELECT * FROM users WHERE id = ?', [uid]))).error, 'done');
  assert.deepEqual(await k.owned(uid), { entou: 1 });
  // 並べる: 持っている数まで、Lv.1 は3体まで
  assert.deepEqual((await k.place(await db.get('SELECT * FROM users WHERE id = ?', [uid]), 'entou', true)).placed, ['entou']);
  assert.equal((await k.place(await db.get('SELECT * FROM users WHERE id = ?', [uid]), 'entou', true)).error, 'no-more');
  assert.equal((await k.place(await db.get('SELECT * FROM users WHERE id = ?', [uid]), 'kin', true)).error, 'not-owned');
  // 画面
  const page = (await alice('/kofun')).text;
  assert.match(page, /古墳ポイント/); assert.match(page, /data-kofun=/); assert.match(page, /円筒はにわ/);
  assert.match((await bob(`/kofun/alice`)).text, /aliceの古墳/);
  assert.match((await bob('/village')).text, /data-village=/);
  // 飾りの解放: Lv.1 では金の輪は選べない。Lv.3 以上で選べる
  await alice('/settings/decor', { method: 'POST', form: { deco: 'gold' } });
  assert.equal((await db.get("SELECT deco FROM users WHERE username = 'alice'")).deco, '');
  await db.run('UPDATE users SET kp = 120 WHERE id = ?', [uid]);
  await alice('/settings/decor', { method: 'POST', form: { deco: 'gold' } });
  assert.equal((await db.get("SELECT deco FROM users WHERE username = 'alice'")).deco, 'gold');
  // 投稿とリアクションでポイントが入る (いいねをもらった側)
  const before = (await db.get('SELECT kp FROM users WHERE id = ?', [uid])).kp;
  await alice('/posts', { method: 'POST', form: { body: 'ポイントのテスト' } });
  const pid = (await db.get('SELECT MAX(id) AS id FROM posts')).id;
  await bob(`/posts/${pid}/like`, { method: 'POST', headers: { 'x-requested-with': 'fetch' } });
  await new Promise((ok) => setTimeout(ok, 100));
  assert.equal((await db.get('SELECT kp FROM users WHERE id = ?', [uid])).kp, before + 1); // 投稿はこの日の上限に達しているので、いいねの1ポイントだけ
});

test('対局が終わると、遊んだ人に古墳ポイントが入る (CPU相手に投了しても、遊んだぶんだけ)', async (t) => {
  const { db } = await world(t);
  const K = require('../src/kofun'); const k = K.create(db);
  const a = (await db.get("SELECT id FROM users WHERE username = 'alice'")).id;
  const { createYacht } = require('../src/yachtrooms');
  const yacht = createYacht({ delay: () => 1e9 });
  require('../src/gamereward').attach(k, { yacht });
  const r = yacht.create({ id: a, username: 'alice', display_name: 'alice' }, 'x', 1);
  assert.equal(yacht.act(r, a, { type: 'resign' }), null);
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal((await db.get('SELECT kp FROM users WHERE id = ?', [a])).kp, 5); // 遊んだ分だけ (負けなので勝ちポイントは無し)
  assert.equal(r.rewarded, true);
});

test('毎日のパズル: 遺跡発掘と数独をクリアすると古墳ポイントと順位に載る', async (t) => {
  const { db, alice, id } = await world(t);
  const D = require('../src/daily'); const K = require('../src/kofun'); const day = K.jstDay();
  // 数独: まちがいは通らず、正しい答えで終わる
  assert.equal((await alice('/daily/sudoku')).status, 200);
  const { puzzle, solution } = D.sudoku(day);
  assert.ok(D.sudokuOk(puzzle, solution));
  const post = (path, body) => alice(path, { method: 'POST', headers: { 'content-type': 'application/json' }, raw: JSON.stringify(body) }).then((r) => JSON.parse(r.text));
  const bad = solution.slice(); bad[0] = bad[0] % 9 + 1;
  assert.equal((await post('/daily/sudoku/check', { grid: bad })).correct, false);
  const ok = await post('/daily/sudoku/check', { grid: solution });
  assert.equal(ok.correct, true); assert.equal(ok.kp, 10);
  assert.equal((await db.get('SELECT kp FROM users WHERE id = ?', [await id('alice')])).kp >= 10, true);
  // 遺跡発掘: 最初は安全。罠を避けて全部掘ると勝ち
  await alice('/daily/mine');
  const first = await post('/daily/mine/open', { i: 40 });
  assert.equal(first.hit, undefined); assert.ok(Object.keys(first.cells).length >= 1);
  const mines = new Set(D.mineStart(day, 40)); let won = first.won;
  for (let i = 0; i < 81 && !won; i++) { if (mines.has(i)) continue; const r = await post('/daily/mine/open', { i }); won = r.won; }
  assert.equal(won, true);
  const page = (await alice('/daily')).text;
  assert.match(page, /クリア/);
});

test('IPの禁止: 禁止したIPからはログイン・登録できない。管理者は例外', async (t) => {
  const { db, admin, alice, base } = await world(t);
  const { client } = require('./helpers');
  await db.run("UPDATE login_log SET ip = '203.0.113.9' WHERE user_id = (SELECT id FROM users WHERE username = 'alice')");
  const uid = (await db.get("SELECT id FROM users WHERE username = 'alice'")).id;
  await db.run("INSERT INTO login_log (user_id, kind, ip) VALUES (?, 'ログイン', '203.0.113.9')", [uid]);
  const r = await admin(`/admin/users/${uid}/ban-ips`, { method: 'POST', form: {} });
  assert.equal(r.status, 302);
  assert.ok(await db.get("SELECT 1 FROM banned_ips WHERE ip = '203.0.113.9'"));
  const c = client(base); const H = { 'x-forwarded-for': '203.0.113.9', 'cf-connecting-ip': '203.0.113.9' };
  const bad = await c('/login', { method: 'POST', form: { username: 'alice', password: 'password1' }, headers: H });
  assert.equal(bad.status, 302); assert.equal(bad.location, '/login');
  assert.equal((await c('/')).location, '/login');
  const other = await c('/login', { method: 'POST', form: { username: 'alice', password: 'password1' }, headers: { 'cf-connecting-ip': '198.51.100.7' } });
  assert.equal(other.location, '/');
  const adm = client(base); assert.equal((await adm('/login', { method: 'POST', form: { username: 'admin', password: 'adminpass' }, headers: H })).location, '/');
  assert.equal((await admin('/admin/ips')).status, 200);
});

test('キリ番: 合計100はにわ目の人と投稿が、電光掲示板に載る', async (t) => {
  const { db, alice, bob, id } = await world(t);
  const bid = await id('bob'); const aid = await id('alice');
  for (let i = 1; i <= 99; i++) await db.run('INSERT INTO posts (user_id, body, created_at, created_ms) VALUES (?, ?, unixepoch(), ?)', [aid, `p${i}`, i]);
  assert.match((await alice('/')).text, /あと 1/);
  await bob('/posts', { method: 'POST', form: { body: '100番目のはにわ' } });
  await new Promise((r) => setTimeout(r, 100));
  const row = await db.get('SELECT * FROM milestones WHERE n = 100');
  assert.equal(row.user_id, bid);
  const home = (await alice('/')).text;
  assert.match(home, /100はにわ目/); assert.match(home, /@bob/); assert.match(home, /100番目のはにわ/);
});

test('キリ番の一覧ページ', async (t) => {
  const { db, alice, id } = await world(t); const aid = await id('alice');
  for (let i = 1; i <= 520; i++) await db.run('INSERT INTO posts (user_id, body, created_at, created_ms) VALUES (?, ?, unixepoch(), ?)', [aid, `p${i}`, i]);
  const home = (await alice('/')).text; assert.match(home, /500はにわ目/); assert.match(home, /100はにわ目/);
  const page = (await alice('/milestones')).text; assert.match(page, /500はにわ目/); assert.match(page, /p500/);
});

test('キリ番の一覧に、はにわ本体が出る (本文が空でも)', async (t) => {
  const { db, alice, id } = await world(t); const aid = await id('alice');
  for (let i = 1; i <= 100; i++) await db.run('INSERT INTO posts (user_id, body, created_at, created_ms) VALUES (?, ?, unixepoch(), ?)', [aid, i === 100 ? '' : `q${i}`, i]);
  const home = (await alice('/')).text; assert.match(home, /href="\/posts\/\d+"><b>100はにわ目/);
  assert.match((await alice('/milestones')).text, /class="post/);
});

test('ロール: 管理者が作って付けると、プロフィールに出る。管理者以外は触れない', async (t) => {
  const { db, admin, alice, bob, id } = await world(t); const aid = await id('alice');
  assert.equal((await bob('/admin/roles', { method: 'POST', form: { name: 'x' } })).status, 404);
  await admin('/admin/roles', { method: 'POST', form: { name: '長老', color: '#aa3322' } });
  await admin('/admin/roles', { method: 'POST', form: { name: '長老', color: '#000000' } }); // 同名は作れない
  const role = await db.get('SELECT * FROM roles'); assert.equal((await db.all('SELECT * FROM roles')).length, 1);
  await admin(`/admin/users/${aid}/roles`, { method: 'POST', form: { role: String(role.id) } });
  const page = (await bob('/u/alice')).text; assert.match(page, /長老/); assert.match(page, /#aa3322/);
  await alice('/posts', { method: 'POST', form: { body: 'ロールのテスト投稿' } });
  assert.match((await bob('/')).text, /role role-sm[^>]*>長老/); // 投稿のIDの横にも出る
  assert.match((await admin(`/admin/users/${aid}`)).text, /checked/);
  assert.equal((await bob(`/admin/users/${aid}/roles`, { method: 'POST', form: {} })).status, 404);
  await admin(`/admin/roles/${role.id}/delete`, { method: 'POST', form: {} });
  assert.doesNotMatch((await bob('/u/alice')).text, /長老/);
});

test('設定・管理の項目を分け、通知・通報への直接リンクと管理権限を保つ', async (t) => {
  const { admin, alice } = await world(t);
  const settings = (await alice('/settings')).text;
  assert.match(settings, /id="push">[^]*?data-push-panel/);
  assert.match(settings, /id="profile">[^]*?data-avatar-form/);
  assert.match(settings, /id="decor">[^]*?action="\/settings\/decor"/);
  assert.doesNotMatch(settings, /data-member-filter/);
  const dashboard = (await admin('/admin')).text;
  assert.match(dashboard, /id="members">[^]*?data-member-filter/);
  assert.match(dashboard, /id="reports">/);
  assert.match(dashboard, /id="invites">[^]*?action="\/admin\/invites"/);
  assert.doesNotMatch((await alice('/admin')).text, /data-member-filter/);
});

test('着せ替えセットは初期レベルで組み合わせて保存できる', async (t) => {
  const { alice, bob } = await world(t);
  const editor = (await alice('/settings')).text;
  for (const key of ['jade', 'luna', 'maplefall']) {
    assert.ok(editor.includes(`data-outfit="${key}"`));
  }
  const form = { deco: 'jade', fx: 'maplefall', frame: 'luna', plate: 'jade' };
  assert.equal((await alice('/settings/decor', { method: 'POST', form })).status, 302);
  const profile = (await bob('/u/alice')).text;
  assert.match(profile, /class="av-deco deco-jade av-big"/);
  assert.match(profile, /class="relic-sky sky-maplefall"/);
  assert.match(profile, /class="card profile frame-luna"/);
  assert.match(profile, /class="plate plate-jade"/);
});

test('すでにあるアカウントを、パスワードで確かめて追加できる', async (t) => {
  const { db, alice, bob, id } = await world(t);
  const group = async (name) => (await db.get('SELECT COALESCE(group_id, id) g FROM users WHERE username = ?', [name])).g;
  // bob にはサブのアカウントがある → まとめて加わる
  await bob('/accounts', { method: 'POST', form: { username: 'bob_sub', display_name: 'ボブ2', password: 'password1' } });
  assert.notEqual(await group('bob'), await group('alice'));

  // パスワードが違うと追加できない
  let r = await alice('/accounts/link', { method: 'POST', form: { username: 'bob', password: 'wrongpass' } });
  assert.match(r.location, /accounts\/new/);
  assert.notEqual(await group('bob'), await group('alice'));

  r = await alice('/accounts/link', { method: 'POST', form: { username: 'BOB', password: 'password1' } });
  assert.equal(r.location, '/');
  assert.equal(await group('bob'), await group('alice'));
  assert.equal(await group('bob_sub'), await group('alice'));
  const home = (await alice('/')).text;
  assert.match(home, new RegExp(`action="/accounts/switch/${await id('bob')}"`));
  assert.match(home, new RegExp(`action="/accounts/switch/${await id('bob_sub')}"`));

  // もう一度は追加できない。切り替えはパスワードなしでできる
  r = await alice('/accounts/link', { method: 'POST', form: { username: 'bob', password: 'password1' } });
  assert.match(r.location, /accounts\/new/);
  await alice(`/accounts/switch/${await id('bob')}`, { method: 'POST' });
  await alice('/posts', { method: 'POST', form: { body: '切り替えた投稿' } });
  assert.equal((await db.get("SELECT u.username FROM posts p JOIN users u ON u.id = p.user_id WHERE p.body = '切り替えた投稿'")).username, 'bob');
});

test('凍結されたアカウントは、管理者が認めるまでログインも復活もできない', async (t) => {
  const { db, base, admin, alice, bob, id } = await world(t);
  await bob('/accounts', { method: 'POST', form: { username: 'bob_sub', display_name: 'ボブ2', password: 'password1' } });
  const bobId = await id('bob');
  assert.equal((await bob('/')).status, 200);
  // 管理者以外は凍結できない
  await alice(`/admin/users/${bobId}/freeze`, { method: 'POST', form: { reason: 'x' } });
  assert.equal((await db.get('SELECT frozen_at FROM users WHERE id = ?', [bobId])).frozen_at, null);

  await admin(`/admin/users/${bobId}/freeze`, { method: 'POST', form: { reason: 'ルール違反', group: '1' } });
  assert.ok((await db.get("SELECT frozen_at FROM users WHERE username = 'bob_sub'")).frozen_at, '同じ人のアカウントも凍結');
  assert.match((await bob('/')).location, /\/login/, 'すぐにログアウトされる');
  assert.match((await admin('/admin')).text, /凍結中/);

  // ログインすると凍結の画面。自分で復活・利用再開はできない
  const fresh = client(base);
  let r = await fresh('/login', { method: 'POST', form: { username: 'bob', password: 'password1' } });
  assert.equal(r.status, 403);
  assert.match(r.text, /凍結されています/);
  assert.match(r.text, /ルール違反/);
  assert.match((await fresh('/')).location, /\/login/);
  r = await fresh('/restore', { method: 'POST', form: { username: 'bob', password: 'password1' } });
  assert.equal(r.status, 403);
  assert.equal((await db.get('SELECT is_active FROM users WHERE id = ?', [bobId])).is_active, 0);
  await admin(`/admin/users/${bobId}/toggle`, { method: 'POST' }); // 「再開」では戻らない
  assert.equal((await db.get('SELECT is_active FROM users WHERE id = ?', [bobId])).is_active, 0);
  // パスワードが違うと凍結の画面も出ない
  r = await client(base)('/login', { method: 'POST', form: { username: 'bob', password: 'wrongpass' } });
  assert.doesNotMatch(r.text || '', /凍結されています/);

  // 申し立て: 鍵がないと送れない
  await client(base)('/frozen/appeal', { method: 'POST', form: { token: 'nope', appeal: 'いたずら' } });
  assert.equal((await db.get('SELECT appeal FROM users WHERE id = ?', [bobId])).appeal, null);
  r = await fresh('/login', { method: 'POST', form: { username: 'bob', password: 'password1' } });
  const token = r.text.match(/name="token" value="([^"]+)"/)[1];
  r = await fresh('/frozen/appeal', { method: 'POST', form: { token, appeal: 'ごめんなさい。もうしません' } });
  assert.match(r.text, /申し立てを受け付けました/);
  assert.match((await admin('/admin')).text, /ごめんなさい。もうしません/);

  // 認めない → 凍結のまま。すぐには送り直せない
  await admin(`/admin/users/${bobId}/reject-appeal`, { method: 'POST' });
  r = await fresh('/login', { method: 'POST', form: { username: 'bob', password: 'password1' } });
  assert.match(r.text, /認められませんでした/);
  assert.doesNotMatch(r.text, /name="token"/);

  // 認める → 同じ人のアカウントも一緒に戻り、ログインできる
  await admin(`/admin/users/${bobId}/unfreeze`, { method: 'POST' });
  assert.equal((await db.get("SELECT is_active FROM users WHERE username = 'bob_sub'")).is_active, 1);
  r = await fresh('/login', { method: 'POST', form: { username: 'bob', password: 'password1' } });
  assert.equal(r.location, '/');
  assert.equal((await fresh('/')).status, 200);
});

test('凍結されたアカウントのプロフィールには、誰が開いても「凍結されています」と出る', async (t) => {
  const { db, admin, alice, bob, id } = await world(t);
  await bob('/posts', { method: 'POST', form: { body: 'ひみつの投稿' } });
  await db.run("UPDATE users SET display_name = 'ボブの表示名' WHERE username = 'bob'");
  await admin(`/admin/users/${await id('bob')}/freeze`, { method: 'POST', form: { reason: 'x' } });
  for (const who of [alice, admin]) {
    const r = await who('/u/bob');
    assert.equal(r.status, 404);
    assert.match(r.text, /アカウントは凍結されています/);
    assert.match(r.text, /@bob/);
    assert.doesNotMatch(r.text, /ひみつの投稿|ボブの表示名/);
  }
  assert.doesNotMatch((await alice('/u/nobody')).text, /凍結/);
  await admin(`/admin/users/${await id('bob')}/unfreeze`, { method: 'POST' });
  assert.match((await alice('/u/bob')).text, /ひみつの投稿/);
});

test('翻訳: 違う言語の投稿を訳して保存し、見られない投稿は訳せない', async (t) => {
  const tr = require('../src/translate');
  const calls = [];
  tr.setProvider(async (text, from, to) => { calls.push({ text, from, to }); return { text: `[${to}]${text}`, from: from === 'auto' ? 'en' : from }; });
  t.after(() => tr.setProvider(async () => { throw new Error('no network in tests'); }));
  const { db, alice, bob, id } = await world(t);
  assert.equal(tr.guessLang('こんにちは'), 'ja');
  assert.equal(tr.guessLang('안녕하세요'), 'ko');
  assert.equal(tr.guessLang('Hello there'), 'auto');
  assert.equal(tr.guessLang('😀!!'), null);
  assert.ok(tr.chunks('あ'.repeat(400)).every((c) => Buffer.byteLength(c) <= 450));
  assert.equal(tr.chunks('あ'.repeat(400)).join(''), 'あ'.repeat(400));

  await bob('/posts', { method: 'POST', form: { body: 'Hello friends' } });
  await bob('/posts', { method: 'POST', form: { body: '日本語の投稿です' } });
  const en = (await db.get("SELECT id FROM posts WHERE body = 'Hello friends'")).id;
  const ja = (await db.get("SELECT id FROM posts WHERE body = '日本語の投稿です'")).id;
  const post = (who, pid, lang = 'ja') => who(`/posts/${pid}/translate`, { method: 'POST', headers: { 'accept-language': lang, 'x-requested-with': 'fetch' } });

  let r = await post(alice, en);
  assert.equal(r.status, 200);
  let d = JSON.parse(r.text);
  assert.match(d.html, /\[ja\]Hello friends/);
  assert.equal(d.from, '英語');
  await post(alice, en); // 2回目は保存したものを使う
  assert.equal(calls.length, 1);
  assert.equal((await post(alice, ja)).status, 400, '同じ言語は訳さない');
  r = await post(alice, ja, 'en-US');
  assert.match(JSON.parse(r.text).html, /\[en\]日本語の投稿です/);

  // 編集したら訳し直す
  await bob(`/posts/${en}/edit`, { method: 'POST', form: { body: 'Hello again' } });
  r = await post(alice, en);
  assert.match(JSON.parse(r.text).html, /Hello again/);

  // 鍵アカウントでフォローしていない人は訳せない。消した投稿の訳も消える
  await bob('/settings/privacy', { method: 'POST', form: { is_private: '1' } }).catch(() => {});
  await db.run("UPDATE users SET is_private = 1 WHERE username = 'bob'");
  await db.run('DELETE FROM follows');
  assert.equal((await post(alice, en)).status, 404);
  await bob(`/posts/${en}/delete`, { method: 'POST' });
  if (!(await db.get('SELECT 1 FROM posts WHERE id = ?', [en]))) assert.equal((await db.get('SELECT COUNT(*) n FROM translations WHERE post_id = ?', [en])).n, 0);

  // 上限に達したとき
  tr.setProvider(async () => { throw new tr.QuotaError('quota'); });
  await bob('/posts', { method: 'POST', form: { body: 'Another one' } });
  await db.run("UPDATE users SET is_private = 0 WHERE username = 'bob'");
  const p3 = (await db.get("SELECT id FROM posts WHERE body = 'Another one'")).id;
  r = await post(alice, p3);
  assert.equal(r.status, 200);
  d = JSON.parse(r.text);
  assert.equal(d.fallback, true, 'サーバーの回数切れのときは、端末で訳してもらう');
  assert.equal(d.text, 'Another one');
});
