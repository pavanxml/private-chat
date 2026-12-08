import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Hash, KeyRound, MessageCirclePlus, Smartphone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import Button from '@/components/Button';
import Modal from '@/components/Modal';
import CredentialResultModal from '@/components/CredentialResultModal';
import { SignInError, SignInField, SignInLayout } from '@/components/SignInLayout';
import { roomLogin } from '@/api/auth';
import { extractErrorMessage } from '@/api/client';
import {
  createOwnerRoom, createRoomInvite, deleteOwnerRoom, getOwnerRoom,
  readOwnerToken, requestRoomCode, saveOwnerToken, verifyRoomCode,
} from '@/api/phoneRooms';
import { useAuth } from '@/context/AuthContext';
import type { ChatRoom, GeneratedCredential } from '@/types';

export default function PhoneRoomsPage() {
  const [token, setToken] = useState(readOwnerToken);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [roomName, setRoomName] = useState('');
  const [room, setRoom] = useState<ChatRoom | null>(null);
  const [invite, setInvite] = useState<GeneratedCredential | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [checkingRoom, setCheckingRoom] = useState(Boolean(token));
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const navigate = useNavigate();
  const { loginGuest } = useAuth();

  const signOut = useCallback(() => {
    saveOwnerToken(null);
    setToken(null);
    setRoom(null);
    setInvite(null);
    setShowInvite(false);
    setConfirmDelete(false);
    setCode('');
    setChallenge('');
    setError('');
  }, []);

  const showError = useCallback((failure: unknown) => {
    if (isAxiosError(failure) && failure.response?.status === 401) signOut();
    const response = isAxiosError(failure) ? failure.response : undefined;
    setError(response?.status === 503 && typeof response.data?.message === 'string'
      ? response.data.message : extractErrorMessage(failure));
  }, [signOut]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setCheckingRoom(true);
    setLoadFailed(false);
    void getOwnerRoom(token, controller.signal)
      .then((current) => { if (!controller.signal.aborted) setRoom(current); })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        setLoadFailed(true);
        showError(failure);
      })
      .finally(() => { if (!controller.signal.aborted) setCheckingRoom(false); });
    return () => controller.abort();
  }, [showError, token]);

  async function perform(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      showError(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function sendCode() {
    const issued = await requestRoomCode(phone);
    setCode('');
    setChallenge(issued);
  }

  function submitVerification(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      if (!challenge) return sendCode();
      const verified = await verifyRoomCode(challenge, code);
      saveOwnerToken(verified);
      setCode('');
      setChallenge('');
      setCheckingRoom(true);
      setToken(verified);
    });
  }

  function createRoom(event: FormEvent) {
    event.preventDefault();
    if (!token || !roomName.trim()) return;
    void perform(async () => {
      try {
        setRoom(await createOwnerRoom(token, roomName.trim()));
        setRoomName('');
      } catch (failure) {
        if (!isAxiosError(failure) || failure.response?.status !== 409) throw failure;
        const existing = await getOwnerRoom(token);
        if (!existing) throw failure;
        setRoom(existing);
      }
    });
  }

  function shareRoom() {
    if (!token || !room) return;
    void perform(async () => {
      setInvite(invite ?? await createRoomInvite(token, room.id));
      setShowInvite(true);
    });
  }

  function joinRoom() {
    if (!token || !room) return;
    void perform(async () => {
      const credentials = invite ?? await createRoomInvite(token, room.id);
      setInvite(credentials);
      const guest = await roomLogin(credentials.roomCode, credentials.username, credentials.password);
      loginGuest({ token: guest.token, username: guest.username, roomId: guest.room.id,
        roomCode: guest.room.roomCode, roomName: guest.room.name });
      navigate(`/chat/${guest.room.roomCode}/room`);
    });
  }

  function removeRoom() {
    if (!token || !room) return;
    void perform(async () => {
      await deleteOwnerRoom(token, room.id);
      setRoom(null);
      setInvite(null);
      setShowInvite(false);
      setConfirmDelete(false);
    });
  }

  return (
    <SignInLayout backToGuest title={token ? 'My room' : 'Create or manage a room'}
      description={token ? 'Manage your room and its guest invite.' : 'Verify your mobile number to manage one private room at a time.'}>
      {!token ? (
        <form className="sign-in-form" onSubmit={submitVerification}>
          {challenge ? (
            <SignInField icon={KeyRound} label="SMS code" name="code" type="text" autoComplete="one-time-code"
              inputMode="numeric" pattern="[0-9]{4,10}" required maxLength={10} value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} />
          ) : (
            <SignInField icon={Smartphone} label="Mobile number with country code" name="phone" type="tel"
              autoComplete="tel" required placeholder="+91 …" maxLength={40} value={phone}
              onChange={(event) => setPhone(event.target.value)} />
          )}
          <SignInError message={error} />
          <Button type="submit" isLoading={busy}>{challenge ? 'Verify code' : 'Send SMS code'}</Button>
          {challenge && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void perform(sendCode)}>Send another code</Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {
                setChallenge(''); setCode(''); setError('');
              }}>Change number</Button>
            </div>
          )}
        </form>
      ) : (
        <div className="sign-in-form">
          {checkingRoom && <p role="status">Loading your room…</p>}
          <SignInError message={error} />
          {!checkingRoom && loadFailed && (
            <Button type="button" variant="secondary" isLoading={busy} onClick={() => void perform(async () => {
              setRoom(await getOwnerRoom(token)); setLoadFailed(false);
            })}>Retry</Button>
          )}
          {!checkingRoom && !loadFailed && !room && (
            <form className="flex flex-col gap-3" onSubmit={createRoom}>
              <SignInField icon={MessageCirclePlus} label="Room name" name="roomName" required maxLength={128}
                value={roomName} onChange={(event) => setRoomName(event.target.value)} />
              <Button type="submit" isLoading={busy} disabled={!roomName.trim()}>Create room</Button>
            </form>
          )}
          {!checkingRoom && room && (
            <>
              <div className="owner-room-summary">
                <strong>{room.name}</strong>
                <span><Hash size={15} aria-hidden="true" /> {room.room_code}{room.status === 'closed' ? ' · Closed' : ''}</span>
              </div>
              {room.status === 'open' && (
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" disabled={busy} onClick={joinRoom}>Join chat</Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={shareRoom}>Share invite</Button>
                </div>
              )}
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete room</Button>
            </>
          )}
          <Button type="button" variant="ghost" disabled={busy || checkingRoom} onClick={signOut}>Sign out of room management</Button>
        </div>
      )}
      <CredentialResultModal credential={showInvite ? invite : null} onClose={() => setShowInvite(false)} />
      <Modal isOpen={confirmDelete && !!room} title="Delete your room?" onClose={() => { if (!busy) setConfirmDelete(false); }}
        footer={<>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button type="button" variant="danger" isLoading={busy} onClick={removeRoom}>Delete room</Button>
        </>}>
        <p className="text-sm">Messages and invites for <strong>{room?.name}</strong> will be deleted. You can then create a new room with the same number.</p>
        <SignInError message={error} />
      </Modal>
    </SignInLayout>
  );
}
