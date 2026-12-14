import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Link2, LockKeyhole, MessageCirclePlus, UserRound } from 'lucide-react';
import { SignInError, SignInField, SignInLayout, SignInSubmit } from '@/components/SignInLayout';
import InstallApp from '@/components/InstallApp';
import { joinRoomInvite } from '@/api/auth';
import { extractErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';

export default function RoomLoginPage() {
  const { roomCode } = useParams<{ roomCode?: string }>();
  const { hash, key } = useLocation();
  const inviteToken = new URLSearchParams(hash.slice(1)).get('invite');
  if (!roomCode || !inviteToken) return <OpenRoomInvite />;
  return <RoomSignIn key={key} roomCode={roomCode} inviteToken={inviteToken} />;
}

function OpenRoomInvite() {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  function openInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const url = new URL(link.trim(), window.location.origin);
      const token = new URLSearchParams(url.hash.slice(1)).get('invite');
      if (url.origin === window.location.origin && /^\/chat\/[a-z0-9]{1,16}\/?$/i.test(url.pathname) && token) {
        navigate(url.pathname + url.hash, { replace: true });
        return;
      }
    } catch {
      // Invalid URLs show the same message as incomplete or unrelated links.
    }
    setError('Paste the full Private Chat invite link from the room owner.');
  }

  return (
    <SignInLayout title="Join a room" description="Message, share photos and voice notes, or make calls in an invite-only room. Open your invite link with the room password ready.">
      <form className="sign-in-form" onSubmit={openInvite}>
        <SignInField icon={Link2} label="Invite link" name="inviteLink" required value={link}
          onChange={(event) => { setLink(event.target.value); setError(''); }}
          inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={2048} placeholder="Paste your invite link" />
        <SignInError message={error} />
        <SignInSubmit loading={false} label="Open invite" />
      </form>
      <Link className="sign-in-room-link" to="/my-room"><MessageCirclePlus size={17} aria-hidden="true" /> Create or manage my room</Link>
      <InstallApp />
    </SignInLayout>
  );
}

function RoomSignIn({ roomCode, inviteToken }: { roomCode: string; inviteToken: string }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { loginGuest } = useAuth();
  const navigate = useNavigate();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    const displayName = name.trim();
    if (!displayName) {
      setError('Enter the name you want room members to see.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const result = await joinRoomInvite(roomCode, inviteToken, displayName, password);
      loginGuest({
        token: result.token,
        username: result.username,
        displayName: result.displayName,
        roomId: result.room.id,
        roomCode: result.room.roomCode,
        roomName: result.room.name,
      });
      navigate(`/chat/${result.room.roomCode}/room`, { replace: true });
    } catch (failure) {
      setError(extractErrorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SignInLayout title="Join a room" description="Enter your display name and the password shared with this invite.">
      <form className="sign-in-form" onSubmit={submit}>
        <SignInField icon={UserRound} label="Your name" name="displayName" required value={name}
          onChange={(event) => setName(event.target.value)} autoComplete="nickname" maxLength={64} placeholder="Enter your name" />
        <SignInField icon={LockKeyhole} label="Room password" name="password" type="password" required value={password}
          onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" maxLength={72} placeholder="Password from the room owner" />
        <SignInError message={error} />
        <SignInSubmit loading={loading} label="Join chat" waiting="Joining…" />
      </form>
    </SignInLayout>
  );
}
