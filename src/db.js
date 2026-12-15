const { createClient } = require('@libsql/client');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    is_admin INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS invites (
    code TEXT PRIMARY KEY,
    created_by INTEGER NOT NULL REFERENCES users(id),
    used_by INTEGER REFERENCES users(id),
    note TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    reply_to INTEGER REFERENCES posts(id),
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS posts_reply ON posts(reply_to);
  CREATE INDEX IF NOT EXISTS posts_user ON posts(user_id);
  CREATE TABLE IF NOT EXISTS likes (
    user_id INTEGER NOT NULL REFERENCES users(id),
    post_id INTEGER NOT NULL REFERENCES posts(id),
    PRIMARY KEY (user_id, post_id)
  );
  CREATE INDEX IF NOT EXISTS likes_post ON likes(post_id);
  CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
`;

const plain = (row) => (row ? { ...row } : null);

// 小さなラッパー: 手元ではファイル、本番では Turso に同じコードでつなぐ
function wrap(exec) {
  return {
    async get(sql, args = []) { return plain((await exec({ sql, args })).rows[0]); },
    async all(sql, args = []) { return (await exec({ sql, args })).rows.map(plain); },
    async run(sql, args = []) {
      const r = await exec({ sql, args });
      return { changes: r.rowsAffected, lastInsertRowid: r.lastInsertRowid == null ? null : Number(r.lastInsertRowid) };
    },
  };
}

// DATABASE_URL: 例 libsql://xxx.turso.io (Turso) / file:data/kofun.db (手元, 既定)
async function openDb(url = process.env.DATABASE_URL) {
  if (!url) {
    const file = path.join(__dirname, '..', 'data', 'kofun.db');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    url = `file:${file}`;
  }
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
  await client.executeMultiple(SCHEMA);

  const db = wrap((stmt) => client.execute(stmt));
  // fn(tx) の中の処理をまとめて1つのトランザクションで実行する
  db.transaction = async (fn) => {
    const tx = await client.transaction('write');
    try {
      const result = await fn(wrap((stmt) => tx.execute(stmt)));
      await tx.commit();
      return result;
    } catch (e) {
      await tx.rollback().catch(() => {});
      throw e;
    } finally {
      tx.close();
    }
  };
  db.close = () => client.close();
  return db;
}

module.exports = { openDb };
