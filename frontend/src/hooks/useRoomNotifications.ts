import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import client from '@/api/client';
import type { ChatMessage } from '@/types';

let worker: Promise<ServiceWorkerRegistration> | undefined;
function readyWorker() {
  worker ??= navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .catch((error) => { worker = undefined; throw error; });
  return worker;
}

function decodeKey(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
}

export function useRoomNotifications(socket: Socket | null, roomId: number, code: string, token: string) {
  const id = 'private-chat-notifications:' + roomId;
  const path = `/chat/${code}/room`;
  const endpoint = `/guest/rooms/${roomId}/push`;
  const supported = 'Notification' in window && 'serviceWorker' in navigator;
  const [mode, setMode] = useState(() => {
    try {
      const saved = supported && Notification.permission === 'granted' ? localStorage.getItem(id) : null;
      return saved === 'push' || saved === 'open' ? saved : null;
    } catch {
      return null;
    }
  });
  const [working, setWorking] = useState(false);

  const disable = async () => {
    setMode(null);
    try { localStorage.removeItem(id); } catch { /* The current room is still muted. */ }
    if (!supported) return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    const notices = await registration?.getNotifications();
    notices?.filter((notice) => notice.data?.path === path).forEach((notice) => notice.close());
    if (mode !== 'push') return;
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await client.delete(endpoint, { headers: { Authorization: `Bearer ${token}` }, data: { endpoint: subscription.endpoint } });
    }
  };

  const toggle = async () => {
    if (!supported || working) return;
    setWorking(true);
    try {
      if (mode) { await disable(); return; }
      const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (permission !== 'granted') throw new Error('Allow notifications for Private Chat in your browser, then try again.');
      const registration = await readyWorker();
      let next: 'open' | 'push' = 'open';
      try {
        if (registration.pushManager) {
          const headers = { Authorization: `Bearer ${token}` };
          const { data: { data: key } } = await client.get<{ data: string | null }>(endpoint, { headers });
          if (key) {
            const subscription = await registration.pushManager.getSubscription()
              ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(key) });
            await client.put(endpoint, subscription.toJSON(), { headers });
            next = 'push';
          }
        }
      } catch {
        // The opened room can still show notifications when push is unavailable.
      }
      try { localStorage.setItem(id, next); } catch { /* Keep the current room setting. */ }
      setMode(next);
    } finally { setWorking(false); }
  };

  const test = async () => {
    if (Notification.permission !== 'granted') {
      throw new Error('Allow notifications for Private Chat in your browser, then try again.');
    }
    const registration = await readyWorker();
    await registration.showNotification('Private Chat test notification', {
      body: 'Desktop alerts are enabled for this room.',
      icon: '/icon-192.png',
      tag: 'private-chat-test',
      data: { path },
    });
  };

  useEffect(() => {
    if (!mode || !socket || !supported) return;
    void readyWorker().catch(() => {});
    let subscribed = true;
    const calls = new Set<string>();
    const show = (kind: 'message' | 'call', notificationId: string) => {
      if ((!document.hidden && document.hasFocus()) || Notification.permission !== 'granted') return;
      void readyWorker().then((registration) => {
        if (!subscribed || (kind === 'call' && !calls.has(notificationId))) return;
        registration.active?.postMessage({ type: 'room-notification', path, kind, id: notificationId });
      }).catch(() => {});
    };
    const message = (item: ChatMessage) => {
      if (item.message_type !== 'system' && item.socket_id !== socket.id && !item.owned) {
        show('message', String(item.id));
      }
    };
    const incoming = ({ id: callId }: { id: string }) => { calls.add(callId); show('call', callId); };
    const ended = ({ id: callId }: { id: string }) => {
      calls.delete(callId);
      void navigator.serviceWorker.getRegistration('/').then(async (registration) => {
        const matching = await registration?.getNotifications({ tag: 'call-' + callId });
        matching?.forEach((notification) => notification.close());
      }).catch(() => {});
    };
    socket.on('message:new', message);
    socket.on('call:incoming', incoming);
    socket.on('call:ended', ended);
    return () => {
      subscribed = false;
      socket.off('message:new', message);
      socket.off('call:incoming', incoming);
      socket.off('call:ended', ended);
    };
  }, [mode, path, socket, supported]);

  return { supported, mode, working, toggle, disable, test };
}
