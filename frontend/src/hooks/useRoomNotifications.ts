import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import client from '@/api/client';
import type { ChatMessage } from '@/types';

const readyWorker = async () => {
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
};

function decodeKey(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
}

export function useRoomNotifications(socket: Socket | null, roomId: number, code: string, username: string) {
  const id = 'private-chat-notifications:' + roomId;
  const path = `/chat/${code}/room`;
  const endpoint = `/guest/rooms/${roomId}/push`;
  const supported = 'Notification' in window && 'serviceWorker' in navigator;
  const [mode, setMode] = useState(() => supported && Notification.permission === 'granted' ? localStorage.getItem(id) : null);
  const [working, setWorking] = useState(false);

  const disable = async () => {
    setMode(null);
    localStorage.removeItem(id);
    if (!supported || mode !== 'push') return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await subscription.unsubscribe();
      await client.delete(endpoint, { data: { endpoint: subscription.endpoint } });
    }
  };

  const toggle = async () => {
    if (!supported || working) return;
    setWorking(true);
    try {
      if (mode) { await disable(); return; }
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked in your browser settings.');
      const registration = await readyWorker();
      let next = 'open';
      if (registration.pushManager) {
        const key = await client.get<{ data: string | null }>(endpoint).then(({ data }) => data.data).catch(() => null);
        if (key) {
          const subscription = await registration.pushManager.getSubscription()
            ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(key) });
          await client.put(endpoint, subscription.toJSON());
          next = 'push';
        }
      }
      localStorage.setItem(id, next);
      setMode(next);
    } finally { setWorking(false); }
  };

  useEffect(() => {
    if (!mode || !socket || !supported) return;
    const show = (title: string, tag: string) => {
      if ((!document.hidden && document.hasFocus()) || Notification.permission !== 'granted') return;
      void readyWorker().then((registration) => registration.showNotification(title,
        { body: 'Open your room to view it.', tag, icon: '/icon-192.png', data: { path } })).catch(() => {});
    };
    const message = (item: ChatMessage) => {
      if (mode === 'open' && item.message_type !== 'system' && (item.socket_id ? item.socket_id !== socket.id : item.sender_name !== username)) {
        show('New message in Private Chat', 'message-' + item.id);
      }
    };
    const incoming = ({ id: callId }: { id: string }) => show('Incoming call in Private Chat', 'call-' + callId);
    const ended = ({ id: callId }: { id: string }) => {
      void navigator.serviceWorker.getRegistration('/').then(async (registration) => {
        const matching = await registration?.getNotifications({ tag: 'call-' + callId });
        matching?.forEach((notification) => notification.close());
      });
    };
    socket.on('message:new', message);
    socket.on('call:incoming', incoming);
    socket.on('call:ended', ended);
    return () => {
      socket.off('message:new', message);
      socket.off('call:incoming', incoming);
      socket.off('call:ended', ended);
    };
  }, [mode, path, socket, supported, username]);

  return { supported, mode, working, toggle, disable };
}
