import { useState } from 'react';
import { Inbox } from 'lucide-react';
import type { ChatRoom, RoomDeletionRequest } from '@/types';
import { approveRoomDeletion, dismissRoomDeletion } from '@/api/rooms';
import { extractErrorMessage } from '@/api/client';
import Button from './Button';
import Modal from './Modal';
import { useToast } from './Toast';

type Review = RoomDeletionRequest & { roomName: string; roomCode: string };

export default function RoomDeletionRequests({ rooms, onResolved }: { rooms: ChatRoom[]; onResolved: () => void }) {
  const [review, setReview] = useState<Review | null>(null);
  const [verified, setVerified] = useState(false);
  const [action, setAction] = useState<'approve' | 'dismiss' | null>(null);
  const { showToast } = useToast();
  const requests = rooms.flatMap((room) => room.deletion_request
    ? [{ ...room.deletion_request, roomName: room.name, roomCode: room.room_code }] : []);

  function close() {
    if (!action) setReview(null);
  }

  async function resolveRequest(choice: 'approve' | 'dismiss') {
    if (!review || action || (choice === 'approve' && !verified)) return;
    setAction(choice);
    try {
      if (choice === 'approve') {
        await approveRoomDeletion(review.id);
        showToast('Room deleted. This number can set a new code.', 'success');
      } else {
        await dismissRoomDeletion(review.id);
        showToast('Deletion request dismissed.', 'success');
      }
      setReview(null);
    } catch (error) {
      showToast(extractErrorMessage(error), 'error');
    } finally {
      setAction(null);
      onResolved();
    }
  }

  if (requests.length === 0 && !review) return null;

  return (
    <section aria-labelledby="deletion-requests-title" className="mb-6 rounded-xl border border-[var(--outline)] bg-[var(--surface)] p-4">
      <h2 id="deletion-requests-title" className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Inbox size={18} aria-hidden="true" /> Room deletion requests
      </h2>
      <ul className="flex flex-col gap-2">
        {requests.map((request) => (
          <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--panel)] p-3">
            <div className="min-w-0">
              <h3 className="break-words text-sm font-semibold">{request.roomName}</h3>
              <p className="text-xs text-[color:var(--muted)]">{request.phone_number} · {request.roomCode}</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => { setVerified(false); setReview(request); }}>Review request</Button>
          </li>
        ))}
      </ul>
      <Modal isOpen={!!review} title="Review room deletion" onClose={close} footer={review && <>
        <Button variant="secondary" disabled={!!action} onClick={() => void resolveRequest('dismiss')} isLoading={action === 'dismiss'}>
          Dismiss request
        </Button>
        <Button variant="danger" disabled={!verified || !!action} onClick={() => void resolveRequest('approve')} isLoading={action === 'approve'}>
          Confirm deletion
        </Button>
      </>}>
        {review && <div className="flex flex-col gap-3 text-sm">
          <div>
            <p className="break-words font-semibold">{review.roomName}</p>
            <p className="text-[color:var(--muted)]">{review.phone_number} · {review.roomCode}</p>
            <time className="text-xs text-[color:var(--muted)]" dateTime={review.created_at}>{new Date(review.created_at).toLocaleString()}</time>
          </div>
          <blockquote className="whitespace-pre-wrap break-words rounded-lg bg-[var(--panel)] p-3">{review.message}</blockquote>
          <p>Confirming permanently deletes this room, its messages, and its invites. The same mobile number can then set a new access code.</p>
          <label className="flex items-start gap-2 font-medium">
            <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={verified}
              disabled={!!action} onChange={(event) => setVerified(event.target.checked)} />
            I verified that the requester owns this room.
          </label>
        </div>}
      </Modal>
    </section>
  );
}
