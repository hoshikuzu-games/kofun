// 予約投稿の一覧と取り消し
const { fmtJst } = require('../scheduled');

module.exports = (app, { db, v, flash, render }) => {
  app.get('/scheduled', async (req, res) => {
    const rows = await db.all(`SELECT s.id, s.body, s.publish_at,
      (SELECT COUNT(*) FROM scheduled_media m WHERE m.sched_id = s.id) AS images
      FROM scheduled_posts s WHERE s.user_id = ? ORDER BY s.publish_at, s.id`, [req.me.id]);
    render(req, res, '予約投稿', `
      <section class="card">
        <h1>予約投稿</h1>
        <p class="hint">時刻になると、自動で投稿されます。投稿するときの「時計」ボタンで予約できます。</p>
        <p><a href="/compose">新しく予約する</a></p>
        ${rows.map((r) => `<div class="sched-item">
          <div class="sched-time">${fmtJst(r.publish_at)}${r.images ? ` ・ 画像 ${r.images} 枚` : ''}</div>
          <div class="sched-body">${v.esc(r.body)}</div>
          <form method="post" action="/scheduled/${r.id}/delete" data-confirm="この予約を取り消しますか？"><button class="link danger">取り消す</button></form>
        </div>`).join('') || '<p class="empty">予約している投稿はありません。</p>'}
      </section>`);
  });

  app.post('/scheduled/:id/delete', async (req, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const mine = await db.get('SELECT id FROM scheduled_posts WHERE id = ? AND user_id = ?', [id, req.me.id]);
    if (mine) {
      await db.batch([['DELETE FROM scheduled_media WHERE sched_id = :id', { id }], ['DELETE FROM scheduled_posts WHERE id = :id', { id }]]);
      flash(res, 'ok', '予約を取り消しました。');
    }
    res.redirect('/scheduled');
  });
};
