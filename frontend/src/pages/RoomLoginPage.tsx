import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Hash, LockKeyhole, MessageCirclePlus, UserRound } from 'lucide-react';
import { SignInError, SignInField, SignInLayout, SignInSubmit } from '@/components/SignInLayout';
import { roomLogin } from '@/api/auth';
import { extractErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';

export default function RoomLoginPage() {
  const { roomCode: invite } = useParams<{ roomCode?: string }>();
  return <RoomSignIn key={invite ?? ''} invite={invite} />;
}

function RoomSignIn({ invite }: { invite?: string }) {
  const [code, setCode] = useState(invite?.toUpperCase() || '');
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
    const username = name.trim();
    if (!roomCode || !username || !password) {
      setError('Enter your room code, username, and password.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await roomLogin(roomCode, username, password);
      loginGuest({
        token: result.token,
        username: result.username,
        roomId: result.room.id,
        roomCode: result.room.roomCode,
        roomName: result.room.name,
      });
      navigate(`/chat/${result.room.roomCode}/room`);
    } catch (failure) {
      setError(extractErrorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  return (
    <SignInLayout title="Log In" description="Enter the details from your room invite.">
      <form className="sign-in-form" onSubmit={submit}>
        <SignInField icon={Hash} label="Room code" name="roomCode" required value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={16} placeholder="e.g. ABCD123" />
        <SignInField icon={UserRound} label="Username" name="username" required value={name}
          onChange={(event) => setName(event.target.value)} autoComplete="username" autoCapitalize="none"
          spellCheck={false} maxLength={64} placeholder="Enter your username" />
        <SignInField icon={LockKeyhole} label="Password" name="password" type="password" required value={password}
          onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Enter your password" />
        <SignInError message={error} />
        <SignInSubmit loading={loading} />
      </form>
      {!invite && <Link className="sign-in-room-link" to="/my-room"><MessageCirclePlus size={17} aria-hidden="true" /> Create or manage my room</Link>}
    </SignInLayout>
  );
}
