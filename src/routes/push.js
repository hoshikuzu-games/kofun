// プッシュ通知の登録・解除 (端末ごと)
module.exports = (app, { db, push }) => {
  app.get('/push/key', (req, res) => res.json({ publicKey: push.publicKey }));

  app.post('/push/subscribe', async (req, res) => {
    const { endpoint, keys = {} } = req.body || {};
    if (!push.publicKey) return res.status(503).json({ error: 'プッシュ通知は使えません' });
    if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000
      || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string' || keys.p256dh.length > 200 || keys.auth.length > 100) {
      return res.status(400).json({ error: '登録内容が正しくありません' });
    }
    // 同じ端末で別の人がログインし直したときは持ち主を付け替える
    await db.run(`INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)
      ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [endpoint, req.me.id, keys.p256dh, keys.auth]);
    res.json({ ok: true });
  });

  app.post('/push/unsubscribe', async (req, res) => {
    const endpoint = String(req.body?.endpoint || '');
    await db.run('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', [endpoint, req.me.id]);
    res.json({ ok: true });
  });

  // 「テスト通知を送る」
  app.post('/push/test', (req, res) => {
    push.toUsers([req.me.id], { title: 'kofun', body: '通知のテストです。届いていれば設定は完了です 🎉', url: '/notifications', tag: 'test' });
    res.json({ ok: true });
  });
};
