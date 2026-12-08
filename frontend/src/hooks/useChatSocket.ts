import { useEffect, useState, useCallback } from 'react';
import type { Socket } from 'socket.io-client';
import { connectSocket, disconnectSocket } from '@/api/socket';
import type { ChatMessage } from '@/types';

export type RoomMember = { id: string; name: string };
type Features = { calls: boolean; voice: boolean; attachments: boolean; messageActions: boolean; iceServers: RTCIceServer[] };

const baseFeatures: Features = { calls: false, voice: false, attachments: false, messageActions: false, iceServers: [] };

export function mergeMessages(...groups: ChatMessage[][]) {
  const byId = new Map<ChatMessage['id'], ChatMessage>();
  for (const message of groups.flat()) {
    const previous = byId.get(message.id);
    if (!previous) {
      byId.set(message.id, message);
      continue;
    }
    const keepPrevious = (previous.deleted_at ?? previous.edited_at ?? '') >
      (message.deleted_at ?? message.edited_at ?? '');
    byId.set(message.id, {
      ...(keepPrevious ? previous : message),
      owned: message.owned ?? previous.owned,
    });
  }
  return [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id));
}

interface Options {
  token: string;
  onRoomClosed: (message: string) => void;
}

export function useChatSocket({ token, onRoomClosed }: Options) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const [features, setFeatures] = useState(baseFeatures);

  useEffect(() => {
    const connection = connectSocket(token);
    setSocket(connection);
    connection.on('connect', () => connection.emit('room:status'));
    connection.on('disconnect', () => {
      setConnected(false);
      setMembers([]);
      setTypingUsers([]);
      setFeatures(baseFeatures);
    });
    connection.on('connect_error', (error: Error) => {
      if (!connection.active) onRoomClosed(error.message);
    });
    connection.on('presence:update', (payload: { members?: RoomMember[]; onlineUsers: string[] }) => {
      setMembers(payload.members ?? payload.onlineUsers.map((name) => ({ id: '', name })));
      setConnected(true);
    });
    connection.on('room:ready', (data: Features) => setFeatures((current) => current.calls ? current : data));
    connection.on('message:new', (message: ChatMessage) => {
      const owned = Boolean(connection.id && message.socket_id === connection.id);
      setMessages((current) => mergeMessages(current, [{ ...message, owned }]));
    });
    connection.on('message:changed', (message: ChatMessage) => {
      setMessages((current) => mergeMessages(current, [message]));
    });
    connection.on('history:cleared', () => setMessages([]));
    connection.on('typing:update', ({ username, typing }: { username: string; typing: boolean }) => {
      setTypingUsers((current) => typing ? [...new Set([...current, username])] : current.filter((name) => name !== username));
    });
    connection.on('error_message', ({ message }: { message: string }) => onRoomClosed(message));
    connection.on('room:closed', ({ message }: { message: string }) => onRoomClosed(message));
    connection.on('force_disconnect', ({ reason }: { reason: string }) => onRoomClosed(reason));
    return () => {
      connection.removeAllListeners();
      disconnectSocket();
    };
  }, [onRoomClosed, token]);

  const sendMessage = useCallback(async (content: string) => {
    if (!socket?.connected) throw new Error('Reconnect to the room to send messages.');
    const ack = await socket.timeout(10000).emitWithAck('message:send', { content });
    if (!ack?.success) throw new Error(ack?.message || 'Could not send the message.');
    if (ack.data) setMessages((current) => mergeMessages(current, [ack.data]));
  }, [socket]);
  const startTyping = useCallback(() => { socket?.volatile.emit('typing:start'); }, [socket]);
  const stopTyping = useCallback(() => { socket?.volatile.emit('typing:stop'); }, [socket]);

  return { messages, setMessages, members, typingUsers, connected, features, socket, sendMessage, startTyping, stopTyping };
}
