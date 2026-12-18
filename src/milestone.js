// キリ番: みんなのはにわの合計が 100・500・1000… に届いたとき、そのはにわと投稿者を記録して、電光掲示板に出す
const MILESTONES = [100, 500, 1000, 5000, 10000, 50000, 100000, 500000, 1000000];

async function check(db) {
  const total = (await db.get('SELECT COUNT(*) AS n FROM posts')).n;
  const have = new Set((await db.all('SELECT n FROM milestones')).map((r) => r.n));
  for (const m of MILESTONES) {
    if (m > total || have.has(m)) continue;
    const p = await db.get('SELECT id, user_id FROM posts ORDER BY id LIMIT 1 OFFSET ?', [m - 1]); // m 番目のはにわ
    if (p) await db.run('INSERT OR IGNORE INTO milestones (n, post_id, user_id) VALUES (?, ?, ?)', [m, p.id, p.user_id]);
  }
  return total;
}

// 電光掲示板 (HTML)。まだ誰も届いていなくても「次のキリ番まであと○」を流す
async function ticker(db, v) {
  const total = await check(db);
  const rows = await db.all(`SELECT m.n, m.post_id, u.username, u.display_name, p.id AS pid, p.body FROM milestones m JOIN users u ON u.id = m.user_id
    LEFT JOIN posts p ON p.id = m.post_id ORDER BY m.n DESC LIMIT 6`);
  const items = rows.map((r) => {
    const body = r.body ? [...String(r.body).replace(/\s+/g, ' ')].slice(0, 24).join('') : '(画像などのはにわ)';
    const who = `@${v.esc(r.username)}`;
    return r.pid ? `<a href="/posts/${r.post_id}"><b>${r.n.toLocaleString('en-US')}はにわ目</b> ${who}「${v.esc(body)}」</a>` : `<span><b>${r.n.toLocaleString('en-US')}はにわ目</b> ${who}</span>`;
  });
  const next = MILESTONES.find((m) => m > total);
  if (next) items.push(`<span>次は ${next.toLocaleString('en-US')}はにわ目まで あと ${(next - total).toLocaleString('en-US')}</span>`);
  if (!items.length) return '';
  items.push('<a href="/milestones">キリ番の一覧</a>');
  const line = items.join('<i aria-hidden="true">◆</i>');
  return `<section class="led" aria-label="キリ番の掲示板"><div class="led-track" style="--dur:${Math.max(18, Math.round(line.replace(/<[^>]+>/g, '').length * .45))}s"><div>${line}</div><div aria-hidden="true">${line}</div></div></section>`;
}
// キリ番の一覧ページ (HTML)
async function listPage(db, v, me, feed, canSee) {
  const total = await check(db);
  const rows = await db.all(`SELECT m.n, m.post_id, m.created_at, u.username, u.display_name, p.body FROM milestones m JOIN users u ON u.id = m.user_id LEFT JOIN posts p ON p.id = m.post_id ORDER BY m.n DESC`);
  for (const r of rows) {
    const ok = await db.get(`SELECT 1 FROM posts WHERE id = :id AND ${canSee('posts.user_id', { mute: false })}`, { id: r.post_id, me: me.id });
    const post = ok ? await feed.getPost(db, r.post_id, me.id) : null;
    r.post_html = post ? v.postList([post], me, null, '') : '<p class="hint">(このはにわは、削除されたか、見られません)</p>';
  }
  const next = MILESTONES.find((m) => m > total);
  return `<section class="card narrow"><h1>キリ番</h1><p class="hint">みんなのはにわの合計が ${total.toLocaleString('en-US')} になりました。${next ? `次は ${next.toLocaleString('en-US')}はにわ目まで あと ${(next - total).toLocaleString('en-US')}。` : ''}</p>
    <ul class="dev-list">${rows.map((r) => `<li><b>${r.n.toLocaleString('en-US')}はにわ目</b> <a href="/u/${v.esc(r.username)}">${v.esc(r.display_name)} <span class="hint">@${v.esc(r.username)}</span></a>
      <div class="ms-post">${r.post_html}</div></li>`).join('') || '<li class="hint">まだありません。</li>'}</ul></section>`;
}
module.exports = { MILESTONES, check, ticker, listPage };
