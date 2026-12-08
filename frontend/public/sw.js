self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const roomPath = /^\/chat\/[A-Z0-9_-]+\/room$/;
const pendingAlerts = new Set();

function isRoomOpen(tab, path) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (match) => {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(match);
    };
    // Older tabs may not answer until they reload.
    const fallback = () => finish(new URL(tab.url).pathname === path);
    const timeout = setTimeout(fallback, 350);
    channel.port1.onmessage = ({ data }) => finish(data === path);
    try {
      tab.postMessage({ type: 'room-notification:location' }, [channel.port2]);
    } catch {
      fallback();
    }
  });
}

async function showRoomAlert({ path, id, kind = 'message' }) {
  if (!roomPath.test(path)) return;
  if (kind === 'message' ? !/^\d{1,19}$/.test(id) : kind !== 'call' || !/^[0-9a-f-]{36}$/i.test(id)) return;
  const tag = `${kind}-${id}`;
  if (pendingAlerts.has(tag)) return;
  pendingAlerts.add(tag);
  try {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const focusedTabs = tabs.filter((tab) => tab.visibilityState === 'visible' && tab.focused);
    if ((await Promise.all(focusedTabs.map((tab) => isRoomOpen(tab, path)))).some(Boolean)) return;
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
  if (event.data?.type !== 'room-notification' || event.source?.type !== 'window') return;
  if (new URL(event.source.url).origin !== self.location.origin) return;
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
    const matches = await Promise.all(tabs.map((tab) => isRoomOpen(tab, path)));
    const tab = tabs[matches.indexOf(true)];
    if (tab) await tab.focus();
    else await self.clients.openWindow(path);
  })());
});
