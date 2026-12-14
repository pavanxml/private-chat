import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Inbox, Search } from 'lucide-react';
import type { ChatRoom, RoomDeletionRequest } from '@/types';
import { approveRoomDeletion, dismissRoomDeletion, findRoomByMobile, listRoomDeletionRequests } from '@/api/rooms';
import { extractErrorMessage } from '@/api/client';
import Button from './Button';
import Input from './Input';
import Modal from './Modal';
import { useToast } from './Toast';

const requestTitle = (request: RoomDeletionRequest) => request.room?.name ??
  (request.can_reset_access ? 'Access code without a room' : 'No matching room');

export default function RoomDeletionRequests({ onResolved, onViewChat }: {
  onResolved: () => void;
  onViewChat: (room: ChatRoom) => void;
}) {
  const [requests, setRequests] = useState<RoomDeletionRequest[] | null>(null);
  const [queueError, setQueueError] = useState('');
  const [reviewId, setReviewId] = useState<number | null>(null);
  const [verified, setVerified] = useState(false);
  const [action, setAction] = useState<'approve' | 'dismiss' | null>(null);
  const [phone, setPhone] = useState('');
  const [lookup, setLookup] = useState<ChatRoom | null | undefined>();
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const refresh = useRef<AbortController | null>(null);
  const { showToast } = useToast();
  const review = requests?.find((request) => request.id === reviewId);
  const canApprove = review?.room || review?.can_reset_access;

  const loadRequests = useCallback(async (replace = false) => {
    if (refresh.current && !replace) return;
    refresh.current?.abort();
    const controller = new AbortController();
    refresh.current = controller;
    try {
      const pending = await listRoomDeletionRequests(controller.signal);
      if (controller.signal.aborted) return;
      setRequests(pending);
      setQueueError('');
    } catch (error) {
      if (!controller.signal.aborted) setQueueError(extractErrorMessage(error));
    } finally {
      if (refresh.current === controller) refresh.current = null;
    }
  }, []);

  useEffect(() => {
    void loadRequests();
    const timer = window.setInterval(() => void loadRequests(), 8000);
    return () => {
      window.clearInterval(timer);
      refresh.current?.abort();
      refresh.current = null;
    };
  }, [loadRequests]);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (lookupBusy || !phone.trim()) return;
    setLookupBusy(true);
    setLookupError('');
    setLookup(undefined);
    try {
      setLookup(await findRoomByMobile(phone));
    } catch (error) {
      setLookupError(extractErrorMessage(error));
    } finally {
      setLookupBusy(false);
    }
  }

  async function resolveRequest(choice: 'approve' | 'dismiss') {
    if (!review || action || (choice === 'approve' && (!canApprove || !verified))) return;
    setAction(choice);
    try {
      if (choice === 'approve') {
        await approveRoomDeletion(review.id, !review.room);
        if (review.room && lookup?.id === review.room.id) setLookup(null);
        showToast(review.room ? 'Room deleted. This number can set a new code.' : 'Access code cleared. This number can be used again.', 'success');
        onResolved();
      } else {
        await dismissRoomDeletion(review.id);
        showToast('Deletion request dismissed.', 'success');
      }
      setReviewId(null);
      setRequests((current) => current?.filter((item) => item.id !== review.id) ?? null);
    } catch (error) {
      showToast(extractErrorMessage(error), 'error');
    } finally {
      setAction(null);
      void loadRequests(true);
    }
  }

  return (
    <section aria-labelledby="deletion-requests-title" className="mb-6 rounded-xl border border-[var(--outline)] bg-[var(--surface)] p-4">
      <h2 id="deletion-requests-title" className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Inbox size={18} aria-hidden="true" /> Room deletion requests
      </h2>
      <form role="search" aria-label="Find owner-managed room" className="mb-4 border-b border-[var(--outline)] pb-4" onSubmit={search}>
        <div className="flex max-w-lg flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Input label="Find a room by mobile number" type="tel" autoComplete="off" maxLength={40}
              required value={phone} placeholder="+91 …" disabled={lookupBusy} onChange={(event) => {
                setPhone(event.target.value);
                setLookup(undefined);
                setLookupError('');
              }} />
          </div>
          <Button type="submit" size="sm" variant="secondary" isLoading={lookupBusy} disabled={!phone.trim()} className="min-h-10">
            <Search size={15} aria-hidden="true" /> Find room
          </Button>
        </div>
        {lookupError && <p role="alert" className="mt-2 text-sm text-[color:var(--muted)]">{lookupError}</p>}
        {lookup === null && <p role="status" className="mt-2 text-sm text-[color:var(--muted)]">No room matches this mobile number.</p>}
        {lookup && <div role="status" className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <span className="break-words"><strong>{lookup.name}</strong> · <code>{lookup.room_code}</code> · {lookup.status === 'open' ? 'Open' : 'Closed'}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => onViewChat(lookup)}>View chat</Button>
        </div>}
      </form>
      {queueError && <p role="alert" className="mb-2 text-sm">Could not refresh deletion requests. {queueError}</p>}
      {!requests && !queueError && <p role="status" className="text-sm text-[color:var(--muted)]">Loading deletion requests…</p>}
      {requests?.length === 0 && !queueError && <p className="text-sm text-[color:var(--muted)]">No pending deletion requests.</p>}
      <ul className="flex flex-col gap-2">
        {requests?.map((request) => (
          <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-[var(--panel)] p-3">
            <div className="min-w-0 flex-1">
              <h3 className="break-words text-sm font-semibold">{requestTitle(request)}</h3>
              <p className="text-xs text-[color:var(--muted)]">{request.phone_number}{request.room && ` · ${request.room.room_code}`}</p>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{request.message}</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => { setVerified(false); setReviewId(request.id); }}>Review request</Button>
          </li>
        ))}
      </ul>
      <Modal isOpen={!!review} title={review?.can_reset_access ? 'Review access code reset' : 'Review room deletion'} onClose={() => { if (!action) setReviewId(null); }} footer={review && <>
        <Button variant="secondary" disabled={!!action} onClick={() => void resolveRequest('dismiss')} isLoading={action === 'dismiss'}>
          Dismiss request
        </Button>
        {canApprove && <Button variant="danger" disabled={!verified || !!action} onClick={() => void resolveRequest('approve')} isLoading={action === 'approve'}>
          {review.room ? 'Confirm deletion' : 'Clear access code'}
        </Button>}
      </>}>
        {review && <div className="flex flex-col gap-3 text-sm">
          <div>
            <p className="break-words font-semibold">{requestTitle(review)}</p>
            <p className="text-[color:var(--muted)]">{review.phone_number}{review.room && ` · ${review.room.room_code}`}</p>
            <time className="text-xs text-[color:var(--muted)]" dateTime={review.created_at}>{new Date(review.created_at).toLocaleString()}</time>
          </div>
          <blockquote className="whitespace-pre-wrap break-words rounded-lg bg-[var(--panel)] p-3">{review.message}</blockquote>
          {canApprove ? <>
            <p>{review.room ? 'Confirming permanently deletes this room, its messages, and its invites. The same mobile number can then set a new access code.'
              : 'This number has a saved code and no room. Clearing the code signs the owner out and lets them create a room with a new code.'}</p>
            <label className="flex items-start gap-2 font-medium">
              <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={verified}
                disabled={!!action} onChange={(event) => setVerified(event.target.checked)} />
              {review.room ? 'I verified that the requester owns this room.' : 'I verified that the requester owns this mobile number.'}
            </label>
          </> : <p>No room or access code matches this request. You can dismiss it safely.</p>}
        </div>}
      </Modal>
    </section>
  );
}
