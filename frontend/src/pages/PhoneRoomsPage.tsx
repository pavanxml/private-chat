import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronRight, Hash, KeyRound, LogOut, MessageCirclePlus, Smartphone, Trash2, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import Button from '@/components/Button';
import Modal from '@/components/Modal';
import CredentialResultModal from '@/components/CredentialResultModal';
import { SignInError, SignInField, SignInLayout } from '@/components/SignInLayout';
import { extractErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import {
  accessOwnerRoom, createOwnerRoom, createRoomInvite, deleteOwnerRoom, getOwnerRoom, joinOwnerRoom, listRoomInvites,
  readOwnerToken, requestOwnerRoomDeletion, revokeRoomInvite, saveOwnerToken,
} from '@/api/phoneRooms';
import type { ChatRoom, Credential, GeneratedCredential } from '@/types';

export default function PhoneRoomsPage() {
  const [token, setToken] = useState(readOwnerToken);
  const [phone, setPhone] = useState('');
  const [mode, setMode] = useState<'setup' | 'login'>('setup');
  const [accessCode, setAccessCode] = useState('');
  const [confirmCode, setConfirmCode] = useState('');
  const [showDeletionRequest, setShowDeletionRequest] = useState(false);
  const [requestPhone, setRequestPhone] = useState('');
  const [requestMessage, setRequestMessage] = useState('');
  const [requestResult, setRequestResult] = useState('');
  const [roomName, setRoomName] = useState('');
  const [room, setRoom] = useState<ChatRoom | null>(null);
  const [invite, setInvite] = useState<GeneratedCredential | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [showInvites, setShowInvites] = useState(false);
  const [invites, setInvites] = useState<Credential[]>([]);
  const [showJoin, setShowJoin] = useState(false);
  const [displayName, setDisplayName] = useState('');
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
    setShowInvites(false);
    setShowJoin(false);
    setInvites([]);
    setRoomName('');
    setDisplayName('');
    setConfirmDelete(false);
    setAccessCode('');
    setConfirmCode('');
    setMode('login');
    setError('');
  }, []);

  const showError = useCallback((failure: unknown) => {
    if (token && isAxiosError(failure) && failure.response?.status === 401) signOut();
    const response = isAxiosError(failure) ? failure.response : undefined;
    setError(response?.status === 503 && typeof response.data?.message === 'string'
      ? response.data.message : extractErrorMessage(failure));
  }, [signOut, token]);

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

  function changeMode(next: typeof mode) {
    setMode(next);
    setAccessCode('');
    setConfirmCode('');
    setError('');
  }

  function finishAccess(ownerToken: string) {
    saveOwnerToken(ownerToken);
    setAccessCode('');
    setConfirmCode('');
    setCheckingRoom(true);
    setToken(ownerToken);
  }

  function submitAccess(event: FormEvent) {
    event.preventDefault();
    if (mode === 'setup' && accessCode !== confirmCode) {
      setError('The access codes do not match.');
      return;
    }
    void perform(async () => {
      finishAccess(await accessOwnerRoom(mode, phone, accessCode, mode === 'setup' ? roomName.trim() : undefined));
      setRoomName('');
    });
  }

  function openDeletionRequest() {
    setError('');
    setRequestPhone(phone);
    setRequestMessage('I forgot my access code. Please delete my old room and clear the code for my number.');
    setRequestResult('');
    setShowDeletionRequest(true);
  }

  function submitDeletionRequest(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      setRequestResult(await requestOwnerRoomDeletion(requestPhone, requestMessage));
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

  function enterRoom(event: FormEvent) {
    event.preventDefault();
    if (!token || !room || !displayName.trim()) return;
    void perform(async () => {
      const { token: chatToken, room: joined, username, displayName: name } = await joinOwnerRoom(token, room.id, displayName);
      loginGuest({ token: chatToken, roomId: joined.id, roomCode: joined.roomCode, roomName: joined.name,
        username, displayName: name, ownerAccess: true });
      navigate(`/chat/${joined.roomCode}/room`, { replace: true });
    });
  }

  function manageInvites() {
    if (!token || !room) return;
    void perform(async () => {
      setInvites(await listRoomInvites(token, room.id));
      setShowInvites(true);
    });
  }

  function revokeInvite(id: number) {
    if (!token || !room) return;
    void perform(async () => {
      await revokeRoomInvite(token, room.id, id);
      setInvites((current) => current.filter((item) => item.id !== id));
    });
  }

  function shareRoom() {
    if (!token || !room) return;
    void perform(async () => {
      setInvite(await createRoomInvite(token, room.id));
      setShowInvite(true);
    });
  }

  function removeRoom() {
    if (!token || !room) return;
    void perform(async () => {
      await deleteOwnerRoom(token, room.id);
      signOut();
      setMode('setup');
    });
  }

  const settingCode = mode === 'setup';
  const activeInvites = invites.filter((item) => item.is_active && (!item.expires_at || Date.parse(item.expires_at) > Date.now()));

  return (
    <SignInLayout backToGuest title={token ? 'My room' : settingCode ? 'Set up my room' : 'Open my room'}
      description={token ? 'Invite friends with a link and password. The app admin can view and moderate rooms.' :
        settingCode ? 'Choose a room name and a private access code.' : 'Enter your mobile number and the access code you set.'}>
      {!token ? (
        <form className="sign-in-form" onSubmit={submitAccess}>
          <SignInField icon={Smartphone} label="Mobile number with country code" name="phone" type="tel"
            autoComplete="tel" required placeholder="+91 …" maxLength={40} value={phone}
            onChange={(event) => setPhone(event.target.value)} />
          {settingCode && <SignInField icon={MessageCirclePlus} label="Room name" name="roomName" required maxLength={128}
            value={roomName} onChange={(event) => setRoomName(event.target.value)} />}
          <SignInField icon={KeyRound} label="Access code" name="accessCode" type="password"
            autoComplete={settingCode ? 'new-password' : 'current-password'} inputMode="numeric" pattern="[0-9]{6,12}"
            placeholder="6–12 digits" minLength={6} maxLength={12} required value={accessCode}
            onChange={(event) => setAccessCode(event.target.value.replace(/\D/g, ''))} />
          {settingCode && <SignInField icon={KeyRound} label="Confirm access code" name="confirmCode" type="password"
            autoComplete="new-password" inputMode="numeric" pattern="[0-9]{6,12}" minLength={6} maxLength={12} required value={confirmCode}
            onChange={(event) => setConfirmCode(event.target.value.replace(/\D/g, ''))} />}
          {!showDeletionRequest && <SignInError message={error} />}
          <Button type="submit" isLoading={busy} disabled={settingCode && !roomName.trim()}>
            {settingCode ? 'Create room' : 'Open my room'}
          </Button>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => changeMode(mode === 'login' ? 'setup' : 'login')}>
              {mode === 'login' ? 'Set up my room' : 'Sign in with my code'}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={openDeletionRequest}>
              Request room deletion
            </Button>
          </div>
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
                  <Button type="button" disabled={busy} onClick={() => { setError(''); setShowJoin(true); }}>Open chat</Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={shareRoom}>Create invite</Button>
                </div>
              )}
              <div className="owner-room-actions">
                <Button type="button" variant="ghost" className="owner-room-action" disabled={busy} onClick={manageInvites}>
                  <KeyRound size={17} aria-hidden="true" /><span>Manage invites</span><ChevronRight size={15} aria-hidden="true" />
                </Button>
                <Button type="button" variant="ghost" className="owner-room-action owner-delete-action" disabled={busy}
                  onClick={() => { setError(''); setConfirmDelete(true); }}>
                  <Trash2 size={17} aria-hidden="true" /><span>Delete room</span><ChevronRight size={15} aria-hidden="true" />
                </Button>
              </div>
            </>
          )}
          <Button type="button" variant="ghost" className="owner-room-action" disabled={busy || checkingRoom} onClick={signOut}>
            <LogOut size={17} aria-hidden="true" /><span>Sign out of room management</span>
          </Button>
        </div>
      )}
      <Modal isOpen={showDeletionRequest} title="Request room deletion" onClose={() => { if (!busy) { setShowDeletionRequest(false); setError(''); } }}>
        {requestResult ? <p role="status" className="text-sm">{requestResult}</p> : (
          <form className="sign-in-form" onSubmit={submitDeletionRequest}>
            <p className="text-sm text-[color:var(--muted)]">The admin will receive your mobile number and message for review. Deletion requires admin approval.</p>
            <SignInField icon={Smartphone} label="Mobile number with country code" name="requestPhone" type="tel"
              autoComplete="tel" required maxLength={40} value={requestPhone} onChange={(event) => setRequestPhone(event.target.value)} />
            <label className="sign-in-field text-sm font-medium">
              Message to the admin
              <textarea className="min-h-24 rounded-lg border border-[var(--outline)] bg-[var(--surface)] p-2"
                required maxLength={500} value={requestMessage} onChange={(event) => setRequestMessage(event.target.value)} />
            </label>
            <SignInError message={error} />
            <Button type="submit" isLoading={busy} disabled={!requestMessage.trim()}>Send request</Button>
          </form>
        )}
      </Modal>
      <CredentialResultModal credential={showInvite ? invite : null} onClose={() => setShowInvite(false)} />
      <Modal isOpen={showJoin && !!room} title="Open your chat" onClose={() => { if (!busy) setShowJoin(false); }}>
        <form className="sign-in-form" onSubmit={enterRoom}>
          <SignInField icon={UserRound} label="Your name" name="displayName" required maxLength={64}
            autoComplete="nickname" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          <SignInError message={error} />
          <Button type="submit" isLoading={busy} disabled={!displayName.trim()}>Join chat</Button>
        </form>
      </Modal>
      <Modal isOpen={showInvites && !!room} title="Manage invites" onClose={() => { if (!busy) setShowInvites(false); }}>
        <div className="flex flex-col gap-3">
          <SignInError message={error} />
          {activeInvites.length === 0 ? <p className="text-sm text-[color:var(--muted)]">No active invites.</p> : (
            <>
              <p className="text-sm text-[color:var(--muted)]">Revoking an invite disconnects guests who joined with it.</p>
              <ul className="flex max-h-[40dvh] flex-col gap-2 overflow-auto">
                {activeInvites.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--panel)] p-3">
                    <div className="min-w-0 text-sm">
                      <strong>Invite #{item.id}</strong>
                      {item.expires_at && <p className="text-xs text-[color:var(--muted)]">Expires {new Date(item.expires_at).toLocaleString()}</p>}
                    </div>
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => revokeInvite(item.id)}>Revoke</Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Modal>
      <Modal isOpen={confirmDelete && !!room} title="Delete your room?" onClose={() => { if (!busy) setConfirmDelete(false); }}
        footer={<>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button type="button" variant="danger" isLoading={busy} onClick={removeRoom}>Delete room</Button>
        </>}>
        <p className="text-sm">Deleting <strong>{room?.name}</strong> removes its messages, invites and access code. You can set a new code with the same number.</p>
        <SignInError message={error} />
      </Modal>
    </SignInLayout>
  );
}
