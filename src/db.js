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
  -- ログインの記録 (いつ・どのIP・どの端末から。管理者だけが見る)
  CREATE TABLE IF NOT EXISTS login_log (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL,
    ip TEXT,
    ua TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS login_log_user ON login_log(user_id, id);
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

  CREATE TABLE IF NOT EXISTS follows (
    follower_id INTEGER NOT NULL REFERENCES users(id),
    followee_id INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (follower_id, followee_id)
  );
  CREATE INDEX IF NOT EXISTS follows_followee ON follows(followee_id);

  CREATE TABLE IF NOT EXISTS bookmarks (
    user_id INTEGER NOT NULL REFERENCES users(id),
    post_id INTEGER NOT NULL REFERENCES posts(id),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (user_id, post_id)
  );

  CREATE TABLE IF NOT EXISTS bookmark_folders (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS bookmark_folders_user ON bookmark_folders(user_id);

  -- 画像はデータベースに直接保存する (Render 無料プランはファイルが消えるため)
  -- 投稿の翻訳の保存 (同じ投稿を何度も外の翻訳サービスへ送らない)。本文が変わったら src_hash で分かる
  CREATE TABLE IF NOT EXISTS translations (
    post_id INTEGER NOT NULL,
    lang TEXT NOT NULL,
    src_hash TEXT NOT NULL,
    src_lang TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (post_id, lang)
  );
  CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  -- チャンネル (みんなで話す部屋)
  CREATE TABLE IF NOT EXISTS channels (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    created_by INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS channel_messages (
    id INTEGER PRIMARY KEY,
    channel_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS idx_channel_messages ON channel_messages(channel_id, id);
  CREATE TABLE IF NOT EXISTS channel_reads (
    user_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,
    last_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, channel_id)
  );
  -- 動画は 2MB ずつに分けて保存する (1回の通信とメモリを小さく保つため)
  -- 古墳ワールド: 古墳ポイントの記録 / 集めたはにわ
  CREATE TABLE IF NOT EXISTS kofun_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL, pts INTEGER NOT NULL, day TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS kofun_log_user_day ON kofun_log(user_id, day, kind);
  CREATE TABLE IF NOT EXISTS banned_ips (ip TEXT PRIMARY KEY, note TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()));
  CREATE TABLE IF NOT EXISTS milestones (n INTEGER PRIMARY KEY, post_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL DEFAULT (unixepoch()));
  -- ロール: 管理者が作る肩書き (名前と色)。メンバーに何個でも付けられる
  CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, color TEXT NOT NULL DEFAULT '#7a5c3e', created_at INTEGER NOT NULL DEFAULT (unixepoch()));
  CREATE TABLE IF NOT EXISTS user_roles (user_id INTEGER NOT NULL REFERENCES users(id), role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE, PRIMARY KEY (user_id, role_id));
  CREATE TABLE IF NOT EXISTS daily_runs (
    user_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, puzzle TEXT NOT NULL,
    start_ms INTEGER NOT NULL, end_ms INTEGER, tries INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (user_id, day, puzzle)
  );
  CREATE TABLE IF NOT EXISTS haniwa_owned (
    user_id INTEGER NOT NULL REFERENCES users(id), item TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, item)
  );
  -- 絵文字リアクション (Discord のように、はにわに絵文字をつける)
  CREATE TABLE IF NOT EXISTS reactions (
    post_id INTEGER NOT NULL REFERENCES posts(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    emoji TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (post_id, user_id, emoji)
  );
  CREATE INDEX IF NOT EXISTS reactions_post ON reactions(post_id);
  -- ゲーム部屋の控え (再起動しても続けられるように)
  CREATE TABLE IF NOT EXISTS game_rooms (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (kind, id)
  );
  CREATE TABLE IF NOT EXISTS media_chunks (
    upload TEXT NOT NULL,
    idx INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    media_id INTEGER,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (upload, idx)
  );
  CREATE INDEX IF NOT EXISTS idx_media_chunks_media ON media_chunks(media_id);
  CREATE TABLE IF NOT EXISTS post_media (
    post_id INTEGER NOT NULL REFERENCES posts(id),
    media_id INTEGER NOT NULL REFERENCES media(id),
    position INTEGER NOT NULL,
    PRIMARY KEY (post_id, position)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    actor_id INTEGER NOT NULL REFERENCES users(id),
    type TEXT NOT NULL,            -- like / reply / mention / follow / repost
    post_id INTEGER REFERENCES posts(id),
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, id DESC);

  -- ブロック (お互いに見えなくなる) / ミュート (自分にだけ見えなくなる) / 鍵アカウントへのフォローリクエスト
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL,
    target TEXT NOT NULL,
    owner_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    handled_by INTEGER,
    handled_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS reports_status ON reports(status, created_at);
  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id INTEGER NOT NULL REFERENCES users(id),
    blocked_id INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (blocker_id, blocked_id)
  );
  CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id);
  CREATE TABLE IF NOT EXISTS mutes (
    muter_id INTEGER NOT NULL REFERENCES users(id),
    muted_id INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (muter_id, muted_id)
  );
  CREATE TABLE IF NOT EXISTS follow_requests (
    requester_id INTEGER NOT NULL REFERENCES users(id),
    target_id INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (requester_id, target_id)
  );
  CREATE INDEX IF NOT EXISTS follow_requests_target ON follow_requests(target_id);

  -- (スワイプ交流は廃止。古い表は起動時に消す)
  DROP TABLE IF EXISTS swipes;
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    sender_id INTEGER NOT NULL REFERENCES users(id),
    recipient_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS messages_pair ON messages(sender_id, recipient_id, id);
  -- DMに付けた画像 (送った人と受け取った人だけが見られる)
  CREATE TABLE IF NOT EXISTS message_media (
    message_id INTEGER NOT NULL REFERENCES messages(id),
    media_id INTEGER NOT NULL REFERENCES media(id),
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (message_id, media_id)
  );
  CREATE INDEX IF NOT EXISTS message_media_media ON message_media(media_id);
  CREATE INDEX IF NOT EXISTS messages_recipient ON messages(recipient_id, is_read);

  -- サーバーの設定 (プッシュ通知の鍵など。初回起動時に自動で作る)
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- プッシュ通知を受け取る端末 (1人で複数台可)
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS push_user ON push_subscriptions(user_id);

  -- 投稿についているハッシュタグ (正規化済み: 全角→半角、英字は小文字)
  CREATE TABLE IF NOT EXISTS post_tags (
    post_id INTEGER NOT NULL REFERENCES posts(id),
    tag TEXT NOT NULL,
    PRIMARY KEY (post_id, tag)
  );
  CREATE INDEX IF NOT EXISTS post_tags_tag ON post_tags(tag, post_id);

  -- ユーザー名 (ID) を変えた記録。1日 3 回までの判定に使う
  CREATE TABLE IF NOT EXISTS username_changes (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    old_name TEXT NOT NULL,
    changed_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS username_changes_user ON username_changes(user_id, changed_at);

  -- 投稿の通知 (ベルボタン): user_id さんは、target_id さんが投稿すると通知を受け取る
  CREATE TABLE IF NOT EXISTS post_alerts (
    user_id INTEGER NOT NULL REFERENCES users(id),
    target_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (user_id, target_id)
  );
  CREATE INDEX IF NOT EXISTS post_alerts_target ON post_alerts(target_id);

  -- 投票: 投稿に 2〜4 個の選択肢をつけられる
  CREATE TABLE IF NOT EXISTS polls (
    post_id INTEGER PRIMARY KEY REFERENCES posts(id),
    ends_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS poll_options (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id),
    position INTEGER NOT NULL,
    label TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS poll_options_post ON poll_options(post_id, position);
  CREATE TABLE IF NOT EXISTS poll_votes (
    post_id INTEGER NOT NULL REFERENCES posts(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    option_id INTEGER NOT NULL REFERENCES poll_options(id),
    PRIMARY KEY (post_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS poll_votes_option ON poll_votes(option_id);
  -- 予約投稿: 時刻になったら投稿する (文字と画像だけ)
  CREATE TABLE IF NOT EXISTS scheduled_posts (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    publish_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled_posts(publish_at);
  CREATE TABLE IF NOT EXISTS scheduled_media (
    sched_id INTEGER NOT NULL REFERENCES scheduled_posts(id),
    position INTEGER NOT NULL,
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (sched_id, position)
  );
`;

// 既存のデータベースに後から足した列 (無ければ追加する)
const COLUMNS = [
  ['users', 'avatar_media_id', 'INTEGER REFERENCES media(id)'],
  ['posts', 'repost_of', 'INTEGER REFERENCES posts(id)'],
  ['media', 'size', 'INTEGER'], // 分けて保存した動画の全体の大きさ
  ['users', 'follower_bonus', 'INTEGER NOT NULL DEFAULT 0'], // 管理画面で足した「表示だけ」のフォロワー数 (冗談用。実際のフォローは増えない)
  ['media', 'poster', 'BLOB'], // 動画の表紙(再生ボタンを押すまで動画そのものは読み込まないので、代わりに見せる)
  ['posts', 'edited_at', 'INTEGER'], // 最後に編集した時刻
  ['posts', 'orig_body', 'TEXT'], // 編集される前の本文 (ハッピーニューイヤーの判定に使う)
  ['users', 'pinned_post_id', 'INTEGER'], // プロフィールの固定はにわ
  ['users', 'header_media_id', 'INTEGER REFERENCES media(id)'], // プロフィールのヘッダー画像
  ['users', 'verified', 'INTEGER NOT NULL DEFAULT 0'], // 金のチェックマーク
  ['invites', 'max_uses', 'INTEGER'], // 招待コードを使える人数 (NULL = 何人でも)
  ['invites', 'use_count', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'invite_code', 'TEXT'], // 登録に使った招待コード
  ['posts', 'quote_of', 'INTEGER REFERENCES posts(id)'], // 引用元の投稿
  ['users', 'is_private', 'INTEGER NOT NULL DEFAULT 0'], // 鍵アカウント
  ['login_log', 'lang', 'TEXT'], // Accept-Language (端末の言語設定)
  ['sessions', 'ip', 'TEXT'], // ログインした端末の情報 (管理者が身元不明のログインを調べる用)
  ['sessions', 'ua', 'TEXT'],
  ['sessions', 'created_at', 'INTEGER'],
  ['sessions', 'last_seen', 'INTEGER'],
  ['users', 'deco', "TEXT NOT NULL DEFAULT ''"], ['users', 'fx', "TEXT NOT NULL DEFAULT ''"], ['users', 'frame', "TEXT NOT NULL DEFAULT ''"], ['users', 'plate', "TEXT NOT NULL DEFAULT ''"], // プロフィールの飾り
  ['users', 'kp', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'streak', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'kofun_day', 'TEXT'], ['users', 'dig_day', 'TEXT'], ['users', 'placed', "TEXT NOT NULL DEFAULT '[]'"], // 古墳ワールド
  ['users', 'like_word', 'INTEGER NOT NULL DEFAULT 0'], // 0=いいねを「古墳」と呼ぶ 1=元の「いいね」(ハートのまま)
  ['users', 'helsinki', 'INTEGER NOT NULL DEFAULT 0'], // 隠しスキン Helsinki: 0=未解放 1=解放済み 2=使用中
  ['users', 'group_id', 'INTEGER'], // 同じ人の複数アカウントをまとめる (NULL は自分だけ)
  ['bookmarks', 'folder_id', 'INTEGER'], // ブックマークのフォルダ (NULL = 未分類)
  ['users', 'deleted_at', 'INTEGER'], // 本人が削除した時刻 (30日以内なら復活できる)
  ['users', 'purged_at', 'INTEGER'], // 中身を完全に消した時刻
  ['users', 'frozen_at', 'INTEGER'], // 管理者が凍結した時刻 (NULL = 凍結されていない)。認められるまでログイン・復活できない
  ['users', 'freeze_reason', 'TEXT'], // 凍結の理由 (本人に見せる)
  ['users', 'appeal', 'TEXT'], // 本人からの申し立て (管理者の確認待ち)
  ['users', 'appeal_at', 'INTEGER'],
  ['users', 'appeal_rejected_at', 'INTEGER'], // 申し立てを認めなかった時刻 (24時間たつと、また送れる)
  ['users', 'birth_year', 'INTEGER'], // 生年月日 (年は任意)
  ['users', 'birth_month', 'INTEGER'],
  ['users', 'birth_day', 'INTEGER'],
  ['users', 'birth_show_year', 'INTEGER NOT NULL DEFAULT 0'], // 1 のとき、生まれた年もプロフィールに出す
  ['posts', 'created_ms', 'INTEGER'], // 投稿を受け取った時刻 (ミリ秒)。ハッピーニューイヤーの順位用
  ['posts', 'quote_gone', 'INTEGER NOT NULL DEFAULT 0'], // 引用元が削除された
];

const plain = (row) => (row ? { ...row } : null);

// Turso は、SQL で使っていない名前付きの値 (:me など) が渡されるとエラーにする。
// 手元の SQLite は無視するので気づきにくい。SQL に出てくる名前の値だけを渡すようにする
function fitArgs(sql, args) {
  if (!args || Array.isArray(args) || typeof args !== 'object') return args;
  const used = new Set([...sql.matchAll(/[:@$]([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]));
  return Object.fromEntries(Object.entries(args).filter(([k]) => used.has(k)));
}

// 小さなラッパー: 手元ではファイル、本番では Turso に同じコードでつなぐ
function wrap(rawExec) {
  const exec = ({ sql, args }) => rawExec({ sql, args: fitArgs(sql, args) });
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
  for (const [table, column, type] of COLUMNS) {
    const cols = (await client.execute(`PRAGMA table_info(${table})`)).rows.map((r) => r.name);
    if (!cols.includes(column)) {
      await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      // チェックマークを追加したときは、管理者に最初から付けておく
      if (column === 'verified') await client.execute('UPDATE users SET verified = 1 WHERE is_admin = 1');
      // 以前の招待コードは1人用だった
      if (column === 'max_uses') await client.execute('UPDATE invites SET max_uses = 1');
      if (column === 'use_count') await client.execute('UPDATE invites SET use_count = 1 WHERE used_by IS NOT NULL');
    }
  }
  // リポストは posts の1行 (本文なし・repost_of あり) として持つ。同じ投稿は1人1回まで
  await client.execute('CREATE UNIQUE INDEX IF NOT EXISTS posts_repost ON posts(user_id, repost_of) WHERE repost_of IS NOT NULL');
  await client.execute('CREATE INDEX IF NOT EXISTS posts_repost_of ON posts(repost_of)');
  await client.execute('CREATE INDEX IF NOT EXISTS posts_quote_of ON posts(quote_of)');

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
  // 複数の SQL を1回の通信でまとめて実行する (1つのトランザクション)。各文の行を配列で返す
  // Turso は1回の通信ごとに遅延があるので、続けて実行するものはなるべくこれでまとめる
  db.batch = async (stmts) => {
    const results = await client.batch(stmts.map(([sql, args = []]) => ({ sql, args: fitArgs(sql, args) })), 'write');
    return results.map((r) => r.rows.map(plain));
  };
  db.close = () => client.close();
  return db;
}

module.exports = { openDb };
