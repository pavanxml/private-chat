import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, AudioLines, CheckCheck, Eye, EyeOff, LockKeyhole, MessageCircle, Phone, Play, Send, ShieldCheck, Video } from 'lucide-react';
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
  const [previewDraft, setPreviewDraft] = useState('');
  const [previewMessages, setPreviewMessages] = useState<{ id: number; text: string; time: string }[]>([]);
  const previewEnd = useRef<HTMLDivElement>(null);
  const previewId = useRef(0);
  const { session, loginGuest } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (previewMessages.length) previewEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [previewMessages]);

  function sendPreview(event: FormEvent) {
    event.preventDefault();
    const text = previewDraft.trim();
    if (!text) return;
    const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date());
    const id = ++previewId.current;
    setPreviewMessages((messages) => [...messages.slice(-29), { id, text, time }]);
    setPreviewDraft('');
  }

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
    <main className="messenger-entry">
      <div className="entry-window">
        <header className="entry-top">
          <div className="brand"><span className="brand-mark"><MessageCircle size={21} /></span><strong>Private Chat</strong></div>
          <div className="entry-top-actions">
            <Link to="/admin/login"><ShieldCheck size={16} /> <span>Admin</span></Link>
            <ThemeToggle />
          </div>
        </header>
        <div className="entry-body">
          <section className="preview-chat" aria-label="Example conversation">
            <header className="preview-room">
              <div className="avatar preview-room-avatar"><MessageCircle size={21} /></div>
              <div><h2>The Catch-up</h2><p>Example conversation</p></div>
              <div className="preview-actions" aria-hidden="true"><Phone size={18} /><Video size={21} /></div>
            </header>
            <div className="preview-thread" role="log" aria-label="Sample messages">
              <p className="preview-date">Today</p>
              <div className="preview-row">
                <span className="avatar preview-avatar coral" aria-hidden="true">AL</span>
                <div><span className="preview-name">Alex</span><p>Hey! Are we still on for tonight?</p><small>6:42 PM</small></div>
              </div>
              <div className="preview-row preview-own">
                <div><p>Yep! I’ll be free in about ten minutes.</p><small>6:42 PM <CheckCheck size={14} aria-hidden="true" /></small></div>
              </div>
              <div className="preview-row preview-extra">
                <span className="avatar preview-avatar coral" aria-hidden="true">AL</span>
                <div><span className="preview-name">Alex</span><p>Perfect. I’ll send you the plan.</p><small>6:43 PM</small></div>
              </div>
              <div className="preview-row preview-audio">
                <span className="avatar preview-avatar blue" aria-hidden="true">JD</span>
                <div><span className="preview-name">Jordan</span>
                  <div className="preview-voice"><span className="preview-play"><Play size={15} fill="currentColor" /></span>
                    <div className="preview-wave" aria-hidden="true">{waveform.map((height, index) => <i style={{ height }} key={index} />)}</div>
                    <span>0:14</span>
                  </div>
                  <small><AudioLines size={13} aria-hidden="true" /> Voice note · 6:43 PM</small>
                </div>
              </div>
              {previewMessages.map((message) => <div className="preview-row preview-own" key={message.id}>
                <div><p>{message.text}</p><small>{message.time} <CheckCheck size={14} aria-hidden="true" /></small></div>
              </div>)}
              <div className="preview-end" ref={previewEnd} />
            </div>
            <form className="preview-compose" onSubmit={sendPreview}>
              <input aria-label="Try a sample message" placeholder="Try a message in this preview…" maxLength={280}
                value={previewDraft} onChange={(event) => setPreviewDraft(event.target.value)} />
              <button className="preview-send" type="submit" aria-label="Send sample message" disabled={!previewDraft.trim()}><Send size={16} /></button>
            </form>
          </section>
          <section className="entry-join" aria-labelledby="entry-heading">
            <div className="join-form-wrap">
              <div className="join-form-icon"><LockKeyhole size={23} /></div>
              <h1 id="entry-heading">Join your room</h1>
              <p className="join-intro">Use the details from your invite.</p>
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
                <button className="join-submit" type="submit" disabled={loading}>{loading ? 'Joining…' : 'Join chat'} <ArrowRight size={18} /></button>
              </form>
              {session?.role === 'guest' && <Link className="resume-room" to={`/chat/${session.roomCode}/room`}>Open {session.roomName} <ArrowRight size={15} /></Link>}
              <p className="invite-hint"><LockKeyhole size={14} /> Ask your room admin for an invite.</p>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
