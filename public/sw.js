// kofun のサービスワーカー: プッシュ通知を受け取って表示する
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(data.title || 'kofun', {
    body: data.body || '',
    icon: '/icon-192.png?v=3',
    badge: '/badge-96.png?v=3',
    tag: data.tag,
    data: { url: data.url || '/notifications' },
  }));
});

// 通知を押したら、そのページを開く (開いている kofun があればそれを使う)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && 'focus' in w) {
        await w.focus();
        if ('navigate' in w) return w.navigate(url).catch(() => self.clients.openWindow(url));
        return undefined;
      }
    }
    return self.clients.openWindow(url);
  })());
});
