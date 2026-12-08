import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Hash, LockKeyhole, MessageCirclePlus, UserRound } from 'lucide-react';
import { SignInError, SignInField, SignInLayout, SignInSubmit } from '@/components/SignInLayout';
import { joinRoomInvite, roomLogin } from '@/api/auth';
import { extractErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';

export default function RoomLoginPage() {
  const { roomCode: invite } = useParams<{ roomCode?: string }>();
  const { hash, key } = useLocation();
  const inviteToken = invite ? new URLSearchParams(hash.slice(1)).get('invite') : null;
  return <RoomSignIn key={key} invite={invite} inviteToken={inviteToken} />;
}

function RoomSignIn({ invite, inviteToken }: { invite?: string; inviteToken: string | null }) {
  const [code, setCode] = useState(invite?.toUpperCase() || '');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { loginGuest } = useAuth();
  const navigate = useNavigate();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    const roomCode = code.trim().toUpperCase();
    const displayName = name.trim();
    if (!displayName) {
      setError('Enter the name you want room members to see.');
      return;
    }
    if (!roomCode || (!inviteToken && (!username.trim() || !password))) {
      setError('Enter the room code, username, and password from your invite.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = inviteToken
        ? await joinRoomInvite(roomCode, inviteToken, displayName)
        : await roomLogin(roomCode, username.trim(), password, displayName);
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
    <SignInLayout title="Join a room" description={inviteToken
      ? 'Choose the name that people in this room will see.'
      : 'Enter your name and the details from your room invite.'}>
      <form className="sign-in-form" onSubmit={submit}>
        <SignInField icon={UserRound} label="Your name" name="displayName" required value={name}
          onChange={(event) => setName(event.target.value)} autoComplete="nickname" maxLength={64} placeholder="Enter your name" />
        {!inviteToken && <>
          <SignInField icon={Hash} label="Room code" name="roomCode" required value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={16} placeholder="e.g. ABCD123" />
          <SignInField icon={UserRound} label="Invite username" name="username" required value={username}
            onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none"
            spellCheck={false} maxLength={64} placeholder="Username from your invite" />
          <SignInField icon={LockKeyhole} label="Invite password" name="password" type="password" required value={password}
            onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Password from your invite" />
        </>}
        <SignInError message={error} />
        <SignInSubmit loading={loading} label="Join chat" waiting="Joining…" />
      </form>
      {!invite && <Link className="sign-in-room-link" to="/my-room"><MessageCirclePlus size={17} aria-hidden="true" /> Create or manage my room</Link>}
    </SignInLayout>
  );
}
