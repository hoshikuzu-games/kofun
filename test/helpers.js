const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth');
const { loadKeys, createPusher } = require('../src/push');

async function setup() {
  // TEST_DB_URL を指定すると Turso (libsql サーバー) で実行する。毎回テーブルを空にする
  const db = await openDb(process.env.TEST_DB_URL || ':memory:');
  if (process.env.TEST_DB_URL) {
    await db.run('UPDATE users SET avatar_media_id = NULL, header_media_id = NULL');
    for (const t of ['translations', 'user_roles', 'roles', 'milestones', 'banned_ips', 'daily_runs', 'kofun_log', 'haniwa_owned', 'game_rooms', 'message_media', 'reports', 'scheduled_media', 'scheduled_posts', 'notifications', 'messages', 'username_changes', 'post_alerts', 'poll_votes', 'poll_options', 'polls', 'channel_reads', 'channel_messages', 'channels', 'media_chunks', 'post_media', 'post_tags', 'likes', 'reactions', 'bookmarks', 'bookmark_folders', 'follows', 'blocks', 'mutes', 'follow_requests', 'posts', 'media', 'sessions', 'login_log', 'invites']) {
      await db.run(`DELETE FROM ${t}`);
    }
    await db.run('DELETE FROM push_subscriptions');
    await db.run('DELETE FROM users');
  }
  await db.run('INSERT INTO users (username, display_name, password_hash, is_admin) VALUES (?, ?, ?, 1)',
    ['admin', '管理人', hashPassword('adminpass')]);
  // プッシュ通知は実際には送らず、送ったはずの内容を sent に記録する。endpoint に gone を含む端末は「解除済み」扱い
  const sent = [];
  const pusher = createPusher(db, await loadKeys(db), {
    send: async (sub, payload) => {
      if (sub.endpoint.includes('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
      sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) });
    },
  });
  const app = createApp(db, { pusher });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  // テストが DB を直接書き換えたとき用: 覚えてあるログイン情報を忘れさせる
  return { db, server, base, sent, pusher, forget: () => app.locals.forgetSessions() };
}

// Cookie を持ち回る小さなクライアント
function client(base) {
  const jar = {};
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const call = async function req(path, { method = 'GET', form, headers = {}, raw } = {}) {
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: {
        cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '),
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...headers,
      },
      body: raw ?? (form ? new URLSearchParams(form).toString() : undefined),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const [k, ...v] = pair.split('=');
      jar[k] = v.join('=');
    }
    return { status: res.status, location: res.headers.get('location'), type: res.headers.get('content-type'), text: await res.text() };
  };
  call.cookie = cookie;
  return call;
}

// 招待コードを発行してメンバーを1人登録し、そのクライアントを返す
async function invite(db, admin, base, username) {
  await admin('/admin/invites', { method: 'POST', form: { days: '7' } });
  const { code } = await db.get('SELECT code FROM invites WHERE used_by IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1');
  const c = client(base);
  await c('/register', { method: 'POST', form: { code, username, display_name: username, password: 'password1' } });
  return c;
}

module.exports = { setup, client, invite };
