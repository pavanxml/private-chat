self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  if (!event.data) return;
  const { path, id } = event.data.json();
  if (!/^\/chat\/[A-Z0-9_-]+\/room$/.test(path)) return;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (tabs.some((tab) => new URL(tab.url).pathname === path && tab.visibilityState === 'visible' && tab.focused)) return;
    await self.registration.showNotification('New message in Private Chat', {
      body: 'Open your room to read it.', icon: '/icon-192.png', tag: 'message-' + id, data: { path },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = event.notification.data?.path;
  if (!/^\/chat\/[A-Z0-9_-]+\/room$/.test(path)) return;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find((client) => new URL(client.url).pathname === path);
    if (tab) await tab.focus();
    else await self.clients.openWindow(path);
  })());
});
