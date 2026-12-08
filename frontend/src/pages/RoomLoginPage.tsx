import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, AudioLines, Check, Eye, EyeOff, Hash, LockKeyhole, MessageCircle, Phone, Play, ShieldCheck, Video } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';
import { roomLogin } from '@/api/auth';
import { extractErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';

const waveform = [8, 12, 21, 13, 24, 18, 9, 17, 24, 15, 23, 11, 18, 8, 13, 21, 10, 16, 7, 12, 20, 12, 8];

export default function RoomLoginPage() {
  const { roomCode: invite } = useParams<{ roomCode?: string }>();
  const [code, setCode] = useState(invite?.toUpperCase() || '');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { session, loginGuest } = useAuth();
  const navigate = useNavigate();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (loading) return;
    if (!code.trim() || !name.trim() || !password) { setError('Enter your room code, username, and password.'); return; }
    setLoading(true);
    try {
      const result = await roomLogin(code.trim().toUpperCase(), name.trim(), password);
      loginGuest({ token: result.token, username: result.username, roomId: result.room.id,
        roomCode: result.room.roomCode, roomName: result.room.name });
      navigate(`/chat/${result.room.roomCode}/room`);
    } catch (failure) {
      setError(extractErrorMessage(failure));
    } finally { setLoading(false); }
  }

  return (
    <div className="join-page">
      <section className="join-story">
        <div className="brand"><span className="brand-mark"><MessageCircle size={22} /></span><strong>Private Chat</strong></div>
        <div className="story-body">
          <div className="story-copy">
            <p className="story-label"><span /> INVITE-ONLY MESSAGING</p>
            <h1>A room for<br />your <em>people.</em></h1>
            <p className="story-summary">Send a quick message, leave a voice note, or hop on a call in one private space.</p>
          </div>
          <div className="story-card" aria-label="Example chat conversation">
            <div className="story-card-header">
              <div className="room-hash"><Hash size={20} /></div>
              <div><strong>The catch-up</strong><small><i /> Online now</small></div>
              <div className="story-call-icons"><Phone size={16} /><Video size={18} /></div>
            </div>
            <div className="story-messages">
              <div className="story-in"><span className="story-avatar">S</span><div><small>Sam</small><p>Hey! Got a minute to catch up?</p></div></div>
              <div className="story-out"><p>Yep, I’m here <span>✦</span></p><small>Now <Check size={13} /></small></div>
              <div className="story-voice"><span><Play size={14} fill="currentColor" /></span><div aria-hidden="true">{waveform.map((height, i) => <i style={{ height }} key={i} />)}</div><small>0:14</small></div>
            </div>
          </div>
        </div>
        <footer className="story-footer"><span><MessageCircle size={16} /> Live messages</span><span><AudioLines size={16} /> Voice notes</span><span><Video size={17} /> Audio &amp; video calls</span></footer>
      </section>
      <main className="join-form-panel">
        <div className="join-top"><Link to="/admin/login"><ShieldCheck size={17} /> Admin access</Link><ThemeToggle /></div>
        <div className="join-form-wrap">
          <div className="join-form-icon"><LockKeyhole size={24} /></div>
          <h2>Join a room</h2>
          <p className="join-intro">Enter the room code and credentials from your invite.</p>
          <form onSubmit={submit} className="join-form">
            <label>Room code<input required value={code} onChange={(event) => setCode(event.target.value.toUpperCase())}
              autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={16} placeholder="e.g. ABCD123" /></label>
            <label>Username<input required value={name} onChange={(event) => setName(event.target.value)}
              autoComplete="username" placeholder="Enter your username" maxLength={64} /></label>
            <label>Password<span className="password-field"><input required aria-label="Password" value={password} onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password" />
              <button className="chat-icon" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button></span></label>
            {error && <p className="join-error" role="alert">{error}</p>}
            <button className="join-submit" type="submit" disabled={loading}>{loading ? 'Joining…' : 'Join room'} <ArrowRight size={18} /></button>
          </form>
          {session?.role === 'guest' && <Link className="resume-room" to={`/chat/${session.roomCode}/room`}>Return to {session.roomName} <ArrowDownRight size={15} /></Link>}
          <p className="invite-hint"><LockKeyhole size={15} /> Ask your room admin if you need an invite.</p>
        </div>
      </main>
    </div>
  );
}
