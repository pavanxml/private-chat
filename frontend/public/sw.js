self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const roomPath = /^\/chat\/[A-Z0-9_-]+\/room$/;
const pendingAlerts = new Set();

async function showRoomAlert({ path, id, kind = 'message' }) {
  if (!roomPath.test(path)) return;
  if (kind === 'message' ? !/^\d{1,19}$/.test(id) : kind !== 'call' || !/^[0-9a-f-]{36}$/i.test(id)) return;
  const tag = `${kind}-${id}`;
  if (pendingAlerts.has(tag)) return;
  pendingAlerts.add(tag);
  try {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (tabs.some((tab) => new URL(tab.url).pathname === path && tab.visibilityState === 'visible' && tab.focused)) return;
    if ((await self.registration.getNotifications({ tag })).length) return;
    await self.registration.showNotification(kind === 'call' ? 'Incoming call in Private Chat' : 'New message in Private Chat', {
      body: 'Open your room to view it.',
      icon: '/icon-192.png',
      tag,
      data: { path },
    });
  } finally {
    pendingAlerts.delete(tag);
  }
}

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'room-notification' || !event.source?.url) return;
  const source = new URL(event.source.url);
  if (source.origin !== self.location.origin || source.pathname !== event.data.path) return;
  event.waitUntil(showRoomAlert(event.data));
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload;
  try { payload = event.data.json(); } catch { return; }
  if (payload) event.waitUntil(showRoomAlert(payload));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = event.notification.data?.path;
  if (!roomPath.test(path)) return;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find((client) => new URL(client.url).pathname === path);
    if (tab) await tab.focus();
    else await self.clients.openWindow(path);
  })());
});
