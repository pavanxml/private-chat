import { useEffect, useState, useCallback, useMemo } from 'react';
import type { Socket } from 'socket.io-client';
import { connectSocket, disconnectSocket } from '@/api/socket';
import type { ChatMention, ChatMessage, ReplyMessage } from '@/types';

export type RoomMember = { id: string; name: string; presenceId?: string };
type Features = {
  calls: boolean; voice: boolean; attachments: boolean; messageActions: boolean; profileNames?: boolean;
  mentions?: boolean; replies?: boolean; iceServers: RTCIceServer[];
};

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
  const [typing, setTyping] = useState<Record<string, string>>({});
  const [displayName, setDisplayName] = useState<string>();
  const [connected, setConnected] = useState(false);
  const [features, setFeatures] = useState(baseFeatures);

  useEffect(() => {
    const connection = connectSocket(token);
    let ownPresenceId: string | undefined;
    setSocket(connection);
    connection.on('connect', () => connection.emit('room:status'));
    connection.on('disconnect', () => {
      ownPresenceId = undefined;
      setConnected(false);
      setMembers([]);
      setTyping({});
      setFeatures(baseFeatures);
    });
    connection.on('connect_error', (error: Error) => {
      if (!connection.active) onRoomClosed(error.message);
    });
    connection.on('presence:update', (payload: { members?: RoomMember[]; onlineUsers: string[] }) => {
      const self = payload.members?.find((member) => member.id === connection.id);
      ownPresenceId = self?.presenceId;
      setMembers(payload.members ?? payload.onlineUsers.map((name) => ({ id: '', name })));
      setDisplayName(self?.name);
      setConnected(true);
    });
    connection.on('room:ready', (data: Features) => setFeatures((current) => current.calls ? current : data));
    connection.on('message:new', (message: ChatMessage) => {
      const owned = Boolean((connection.id && message.socket_id === connection.id) ||
        (ownPresenceId && message.sender_presence_id === ownPresenceId));
      setMessages((current) => mergeMessages(current, [{ ...message, owned }]));
    });
    connection.on('message:changed', (message: ChatMessage) => {
      setMessages((current) => mergeMessages(current, [message]));
    });
    connection.on('history:cleared', () => setMessages([]));
    connection.on('typing:update', ({ id, username, typing }: { id?: string; username: string; typing: boolean }) => {
      setTyping((current) => {
        const key = id ?? username;
        if (typing) return { ...current, [key]: username };
        if (!Object.prototype.hasOwnProperty.call(current, key)) return current;
        const next = { ...current };
        delete next[key];
        return next;
      });
    });
    connection.on('error_message', ({ message }: { message: string }) => onRoomClosed(message));
    connection.on('room:closed', ({ message }: { message: string }) => onRoomClosed(message));
    connection.on('force_disconnect', ({ reason }: { reason: string }) => onRoomClosed(reason));
    return () => {
      connection.removeAllListeners();
      disconnectSocket();
    };
  }, [onRoomClosed, token]);

  const sendMessage = useCallback(async (content: string, mentions: ChatMention[] = [], replyTo?: ReplyMessage['id']) => {
    if (!socket?.connected) throw new Error('Reconnect to the room to send messages.');
    const ack = await socket.timeout(10000).emitWithAck('message:send', { content, mentions, replyTo });
    if (!ack?.success) throw new Error(ack?.message || 'Could not send the message.');
    if (ack.data) setMessages((current) => mergeMessages(current, [ack.data]));
  }, [socket]);
  const startTyping = useCallback(() => { socket?.volatile.emit('typing:start'); }, [socket]);
  const stopTyping = useCallback(() => { socket?.volatile.emit('typing:stop'); }, [socket]);

  const renameProfile = async (name: string) => {
    if (!socket?.connected) throw new Error('Reconnect to the room to change your name.');
    const ack = await socket.timeout(10000).emitWithAck('profile:rename', { name });
    if (!ack?.success) throw new Error(ack?.message || 'Could not save your display name.');
  };

  const typingUsers = useMemo(() => [...new Set(Object.values(typing))], [typing]);
  return { messages, setMessages, members, typingUsers, connected, features, socket, sendMessage, startTyping, stopTyping, displayName, renameProfile };
}
