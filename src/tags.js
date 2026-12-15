// ハッシュタグ
// 「#休日」「＃休日」(全角) のどちらでも同じタグとして扱う。英字は大文字小文字を区別しない
const TAG_RE = /(^|[^\w/&])[#＃]([\p{L}\p{N}_]{1,50})/gu;

const normalizeTag = (tag) => String(tag).normalize('NFKC').toLowerCase().replace(/^#/, '');

function extractTags(body) {
  const tags = new Set();
  for (const m of String(body || '').matchAll(TAG_RE)) tags.add(normalizeTag(m[2]));
  return [...tags].slice(0, 20);
}

// タグ機能を入れる前の投稿からタグを拾い直す (初回起動時に1回だけ)
async function backfillTags(db) {
  if (await db.get("SELECT 1 FROM settings WHERE key = 'tags_backfilled'")) return;
  const posts = await db.all("SELECT id, body FROM posts WHERE repost_of IS NULL AND (body LIKE '%#%' OR body LIKE '%＃%')");
  const stmts = [];
  for (const p of posts) {
    for (const tag of extractTags(p.body)) stmts.push(['INSERT OR IGNORE INTO post_tags (post_id, tag) VALUES (?, ?)', [p.id, tag]]);
  }
  stmts.push(["INSERT OR IGNORE INTO settings (key, value) VALUES ('tags_backfilled', '1')"]);
  await db.batch(stmts);
}

module.exports = { TAG_RE, normalizeTag, extractTags, backfillTags };
