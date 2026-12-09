import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, MessageCircle, Plus, ShieldCheck } from 'lucide-react';
import Button from '@/components/Button';
import Input from '@/components/Input';
import Modal from '@/components/Modal';
import ThemeToggle from '@/components/ThemeToggle';
import RoomCard from '@/components/RoomCard';
import CredentialResultModal from '@/components/CredentialResultModal';
import ManageRoomModal from '@/components/ManageRoomModal';
import RoomHistoryModal from '@/components/RoomHistoryModal';
import RoomDeletionRequests from '@/components/RoomDeletionRequests';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/context/AuthContext';
import { extractErrorMessage } from '@/api/client';
import {
  listRooms,
  createRoom,
  closeRoom,
  reopenRoom,
  deleteRoom,
  clearRoomMessages,
  generateCredentials,
} from '@/api/rooms';
import type { ChatRoom, GeneratedCredential } from '@/types';

export default function AdminDashboardPage() {
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [creating, setCreating] = useState(false);

  const [expiryHours, setExpiryHours] = useState<string>('24');
  const [credentialTargetRoom, setCredentialTargetRoom] = useState<ChatRoom | null>(null);
  const [generatingCred, setGeneratingCred] = useState(false);
  const [generatedCredential, setGeneratedCredential] = useState<GeneratedCredential | null>(null);

  const [manageRoom, setManageRoom] = useState<ChatRoom | null>(null);
  const [historyRoom, setHistoryRoom] = useState<ChatRoom | null>(null);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState<ChatRoom | null>(null);
  const [confirmClearRoom, setConfirmClearRoom] = useState<ChatRoom | null>(null);
  const [submittingRoomAction, setSubmittingRoomAction] = useState(false);

  const { showToast } = useToast();
  const { session, logout } = useAuth();
  const navigate = useNavigate();

  const loadRooms = useCallback(async () => {
    try {
      const data = await listRooms();
      setRooms(data);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadRooms();
    const interval = setInterval(loadRooms, 8000); // light polling for presence/counts
    return () => clearInterval(interval);
  }, [loadRooms]);

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  const handleCreateRoom = async (e: FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    setCreating(true);
    try {
      await createRoom(newRoomName.trim());
      showToast('Chat room created.', 'success');
      setNewRoomName('');
      setShowCreateModal(false);
      loadRooms();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setCreating(false);
    }
  };

  const openCredentialModal = (room: ChatRoom) => {
    setCredentialTargetRoom(room);
    setExpiryHours('24');
  };

  const handleGenerateCredentials = async (e: FormEvent) => {
    e.preventDefault();
    if (!credentialTargetRoom) return;
    setGeneratingCred(true);
    try {
      const hours = expiryHours.trim() ? parseFloat(expiryHours) : undefined;
      const cred = await generateCredentials(credentialTargetRoom.id, hours);
      setGeneratedCredential(cred);
      setCredentialTargetRoom(null);
      loadRooms();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setGeneratingCred(false);
    }
  };

  const handleClose = async (room: ChatRoom) => {
    try {
      await closeRoom(room.id);
      showToast(`"${room.name}" closed.`, 'success');
      loadRooms();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleReopen = async (room: ChatRoom) => {
    try {
      await reopenRoom(room.id);
      showToast(`"${room.name}" reopened.`, 'success');
      loadRooms();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const handleClearHistory = async () => {
    if (!confirmClearRoom || submittingRoomAction) return;
    setSubmittingRoomAction(true);
    try {
      await clearRoomMessages(confirmClearRoom.id);
      showToast(`History cleared for "${confirmClearRoom.name}".`, 'success');
      setConfirmClearRoom(null);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSubmittingRoomAction(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteRoom || submittingRoomAction) return;
    setSubmittingRoomAction(true);
    try {
      await deleteRoom(confirmDeleteRoom.id);
      showToast(`"${confirmDeleteRoom.name}" deleted.`, 'success');
      setConfirmDeleteRoom(null);
      loadRooms();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSubmittingRoomAction(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--canvas)] text-[color:var(--text)]">
      <header className="sticky top-0 z-10 border-b border-[var(--outline)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-2 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="room-hash hidden shrink-0 sm:grid"><ShieldCheck size={21} aria-hidden="true" /></span>
            <div>
              <h1 className="text-base font-bold sm:text-lg">Private Chat Admin</h1>
              <p className="text-xs text-[color:var(--muted)]">Signed in as {session?.username}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="secondary" size="sm" onClick={handleLogout}>
              <LogOut size={15} aria-hidden="true" /> Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-screen-2xl px-4 py-7 sm:px-8">
        <RoomDeletionRequests onResolved={loadRooms} onViewChat={setHistoryRoom} />
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--outline)] pb-5">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Chat rooms</h2>
            {!loading && <p className="mt-1 text-sm text-[color:var(--muted)]">
              {rooms.length} total · {rooms.filter((room) => room.status === 'open').length} open
            </p>}
          </div>
          <Button onClick={() => setShowCreateModal(true)}><Plus size={17} aria-hidden="true" /> Create room</Button>
        </div>

        {loading && <p className="text-sm text-[color:var(--muted)]" role="status">Loading rooms…</p>}

        {!loading && rooms.length === 0 && (
          <div className="grid justify-items-center gap-3 rounded-2xl border border-dashed border-[var(--outline)] bg-[var(--panel)] p-12 text-center">
            <span className="room-hash"><MessageCircle size={22} aria-hidden="true" /></span>
            <p className="text-[color:var(--muted)]">Create a room to invite people to a private conversation.</p>
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => (
            <RoomCard
              key={room.id}
              room={room}
              onGenerateCredentials={openCredentialModal}
              onClose={handleClose}
              onReopen={handleReopen}
              onClearHistory={setConfirmClearRoom}
              onDelete={setConfirmDeleteRoom}
              onManage={setManageRoom}
              onViewChat={setHistoryRoom}
            />
          ))}
        </div>
      </main>

      {/* Create Room Modal */}
      <Modal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} title="Create Chat Room">
        <form onSubmit={handleCreateRoom} className="flex flex-col gap-4">
          <Input
            label="Room Name"
            placeholder="e.g. Project Falcon Discussion"
            value={newRoomName}
            onChange={(e) => setNewRoomName(e.target.value)}
            autoFocus
          />
          <Button type="submit" isLoading={creating} className="w-full">
            Create Room
          </Button>
        </form>
      </Modal>

      <Modal
        isOpen={!!credentialTargetRoom}
        onClose={() => setCredentialTargetRoom(null)}
        title={`Create invite · ${credentialTargetRoom?.name ?? ''}`}
      >
        <form onSubmit={handleGenerateCredentials} className="flex flex-col gap-4">
          <Input
            label="Expires In (hours)"
            type="number"
            min={0.1}
            step={0.5}
            placeholder="Leave blank for no expiry"
            value={expiryHours}
            onChange={(e) => setExpiryHours(e.target.value)}
          />
          <p className="text-xs text-[color:var(--muted)]">
            Share the same invite link and password with everyone you want in the room.
          </p>
          <Button type="submit" isLoading={generatingCred} className="w-full">
            Create invite
          </Button>
        </form>
      </Modal>

      <CredentialResultModal credential={generatedCredential} onClose={() => setGeneratedCredential(null)} />

      <ManageRoomModal room={manageRoom} onClose={() => setManageRoom(null)} />
      {historyRoom && <RoomHistoryModal key={historyRoom.id} room={historyRoom} onClose={() => setHistoryRoom(null)} />}

      <Modal isOpen={!!confirmClearRoom} title="Clear chat history?"
        onClose={() => { if (!submittingRoomAction) setConfirmClearRoom(null); }}
        footer={<>
          <Button variant="secondary" disabled={submittingRoomAction} onClick={() => setConfirmClearRoom(null)}>Cancel</Button>
          <Button variant="danger" isLoading={submittingRoomAction} onClick={handleClearHistory}>Clear history</Button>
        </>}>
        <p className="text-sm text-[color:var(--muted)]">
          All messages in <strong>{confirmClearRoom?.name}</strong> will be removed for everyone.
        </p>
      </Modal>

      {/* Delete confirmation */}
      <Modal
        isOpen={!!confirmDeleteRoom}
        onClose={() => { if (!submittingRoomAction) setConfirmDeleteRoom(null); }}
        title="Delete Chat Room?"
        footer={
          <>
            <Button variant="secondary" disabled={submittingRoomAction} onClick={() => setConfirmDeleteRoom(null)}>
              Cancel
            </Button>
            <Button variant="danger" isLoading={submittingRoomAction} onClick={handleConfirmDelete}>
              Delete Permanently
            </Button>
          </>
        }
      >
        <p className="text-sm text-[color:var(--muted)]">
          This will permanently delete <strong>{confirmDeleteRoom?.name}</strong>, all its invites, and its
          entire chat history. This action cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
