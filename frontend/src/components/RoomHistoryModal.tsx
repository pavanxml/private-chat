import { useCallback, useEffect, useState } from 'react';
import Modal from '@/components/Modal';
import Button from '@/components/Button';
import MessageBubble from '@/components/MessageBubble';
import { getRoomMessages } from '@/api/rooms';
import { extractErrorMessage } from '@/api/client';
import type { ChatMessage, ChatRoom } from '@/types';

const pageSize = 100;

export default function RoomHistoryModal({ room, onClose }: { room: ChatRoom; onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (before?: number, signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const page = await getRoomMessages(room.id, true, { before, limit: pageSize, signal });
      if (signal?.aborted) return;
      setMessages((current) => before ? [...page, ...current] : page);
      setHasOlder(page.length === pageSize);
    } catch (failure) {
      if (!signal?.aborted) setError(extractErrorMessage(failure));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [room.id]);

  useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <Modal isOpen onClose={onClose} title={`Chat history · ${room.name}`}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>Refresh history</Button>
        {hasOlder && <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load(messages[0]?.id)}>
          Load older messages
        </Button>}
      </div>
      {error && <p role="alert" className="mb-3 text-sm">{error}</p>}
      {loading && <p role="status" className="mb-3 text-sm text-[color:var(--muted)]">Loading messages…</p>}
      {!loading && !error && messages.length === 0 && <p className="text-sm text-[color:var(--muted)]">No messages yet.</p>}
      <div className="max-h-[55dvh] overflow-auto rounded-lg">
        {messages.map((message) => (
          <div key={message.id} className="min-w-0 px-1 py-1">
            <MessageBubble message={message} own={false} grouped={false} senderOnline={false}
              roomId={room.id} privateAttachments asAdmin />
          </div>
        ))}
      </div>
    </Modal>
  );
}
