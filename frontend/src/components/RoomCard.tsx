import { format } from 'date-fns';
import { ChevronDown, KeyRound, MessageCircle, Settings2 } from 'lucide-react';
import type { ChatRoom } from '@/types';
import Card from '@/components/Card';
import Button from '@/components/Button';

interface RoomCardProps {
  room: ChatRoom;
  onGenerateCredentials: (room: ChatRoom) => void;
  onClose: (room: ChatRoom) => void;
  onReopen: (room: ChatRoom) => void;
  onClearHistory: (room: ChatRoom) => void;
  onDelete: (room: ChatRoom) => void;
  onManage: (room: ChatRoom) => void;
  onViewChat: (room: ChatRoom) => void;
}

export default function RoomCard({
  room,
  onGenerateCredentials,
  onClose,
  onReopen,
  onClearHistory,
  onDelete,
  onManage,
  onViewChat,
}: RoomCardProps) {
  const isOpen = room.status === 'open';

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-center gap-3">
        <span className="room-hash shrink-0"><MessageCircle size={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold" title={room.name}>{room.name}</h3>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[color:var(--muted)]">
            <code className="tracking-wide">{room.room_code}</code>
            {room.owner_managed && <span>Owner-managed</span>}
          </div>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${isOpen
          ? 'bg-[var(--accent-soft)] text-[color:var(--accent-ink)]'
          : 'bg-[var(--panel)] text-[color:var(--muted)]'}`}>
          {isOpen ? 'Open' : 'Closed'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-[var(--panel)] px-3 py-2 text-xs text-[color:var(--muted)]">
        <span className="inline-flex items-center gap-2"><span className={`online-dot ${(room.online_count ?? 0) > 0 ? '' : 'offline'}`} />{room.online_count ?? 0} online</span>
        <span>{room.credential_count ?? 0} active invite{(room.credential_count ?? 0) === 1 ? '' : 's'}</span>
        <time dateTime={room.created_at}>Created {format(new Date(room.created_at), 'MMM d, yyyy')}</time>
      </div>

      <div className="mt-auto flex flex-wrap gap-2">
        {!room.owner_managed && <Button size="sm" onClick={() => onGenerateCredentials(room)} disabled={!isOpen}>
          <KeyRound size={15} aria-hidden="true" /> Create invite
        </Button>}
        <Button size="sm" variant="secondary" onClick={() => onViewChat(room)}>
          <MessageCircle size={15} aria-hidden="true" /> View chat
        </Button>
        <Button size="sm" variant="secondary" onClick={() => onManage(room)}>
          <Settings2 size={15} aria-hidden="true" /> Manage room
        </Button>
      </div>
      <details className="group border-t border-[var(--outline)] pt-2">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between rounded-md px-1 text-sm text-[color:var(--muted)] hover:text-[color:var(--accent)] focus-visible:outline-[var(--accent)]">
          Room actions <ChevronDown size={16} className="group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => isOpen ? onClose(room) : onReopen(room)}>
            {isOpen ? 'Close room' : 'Reopen room'}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onClearHistory(room)}>Clear history</Button>
          <Button size="sm" variant="danger" onClick={() => onDelete(room)}>Delete room</Button>
        </div>
      </details>
    </Card>
  );
}
