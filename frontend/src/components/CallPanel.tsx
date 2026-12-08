import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Maximize2, Mic, MicOff, Minimize2, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { useRoomCall } from '@/hooks/useRoomCall';
import { getAvatarInitials } from './ChatSettings';

function Media({ stream, local, video }: { stream: MediaStream; local?: boolean; video: boolean }) {
  const ref = useRef<HTMLMediaElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.srcObject = stream;
    void element.play().catch(() => { if (!local) element.controls = true; });
    return () => { element.srcObject = null; };
  }, [local, stream, video]);
  return video ? (
    <video ref={ref as React.RefObject<HTMLVideoElement>} autoPlay muted={local} playsInline
      className={local ? 'call-self' : 'call-remote'} aria-label={local ? 'Your camera' : 'Remote camera'} />
  ) : <audio ref={ref as React.RefObject<HTMLAudioElement>} autoPlay aria-label="Call audio" />;
}

type Controller = ReturnType<typeof useRoomCall>;
type Call = NonNullable<Controller['call']>;

function CallDuration() {
  const started = useRef(Date.now());
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started.current) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  return <time className="call-duration" dateTime={`PT${seconds}S`} aria-label="Call duration">
    {minutes}:{String(seconds % 60).padStart(2, '0')}
  </time>;
}

function CallButton({ label, onClick, tone, pressed, children }: {
  label: string;
  onClick: () => void;
  tone?: 'answer' | 'end';
  pressed?: boolean;
  children: ReactNode;
}) {
  return <button type="button" className="call-button" data-tone={tone} aria-pressed={pressed} onClick={onClick}>
    {children}<span>{label}</span>
  </button>;
}

function CallCard({ call, controller }: { call: Call; controller: Controller }) {
  const { accept, end, toggle } = controller;
  const [minimized, setMinimized] = useState(false);
  const video = call.mode === 'video';
  const active = call.phase === 'connecting' || call.phase === 'connected';
  const incoming = call.phase === 'incoming';
  const showStage = video && active;
  const status = {
    incoming: `Incoming ${call.mode} call`,
    calling: call.id ? `Calling · ${call.mode}` : 'Getting ready…',
    connecting: 'Connecting…',
    connected: `${video ? 'Video' : 'Audio'} call connected`,
  }[call.phase];

  return (
    <section className="call-panel" aria-label={video ? 'Video call' : 'Audio call'}
      data-video={showStage} data-minimized={minimized}>
      <div className="call-header">
        <div className="call-person">
          <span className="avatar call-avatar" aria-hidden="true">{getAvatarInitials(call.name)}</span>
          <div>
            <strong>{call.name}</strong>
            <small role="status">{video ? <Video size={14} /> : <Phone size={14} />}{status}</small>
          </div>
        </div>
        <div className="call-header-actions">
          {call.phase === 'connected' && <CallDuration />}
          {showStage && (
            <button type="button" className="chat-icon" aria-label={minimized ? 'Show call video' : 'Minimize call video'}
              title={minimized ? 'Show video' : 'Minimize video'} onClick={() => setMinimized(!minimized)}>
              {minimized ? <Maximize2 size={17} /> : <Minimize2 size={17} />}
            </button>
          )}
        </div>
      </div>
      {showStage && (
        <div className="call-stage" aria-hidden={minimized}>
          {call.remote
            ? <Media stream={call.remote} video />
            : <div className="call-placeholder"><span className="avatar">{getAvatarInitials(call.name)}</span><span>Waiting for video</span></div>}
          {call.local && !call.cameraOff && (
            <div className="call-preview"><Media stream={call.local} local video /><span>You</span></div>
          )}
        </div>
      )}
      {!video && call.remote && <Media stream={call.remote} video={false} />}
      <div className="call-actions">
        {incoming && <CallButton label="Answer" tone="answer" onClick={() => void accept()}>
          {video ? <Video size={18} /> : <Phone size={18} />}
        </CallButton>}
        {active && call.local && (
          <CallButton label={call.muted ? 'Unmute' : 'Mute'} pressed={call.muted ?? false} onClick={() => toggle('audio')}>
            {call.muted ? <MicOff size={18} /> : <Mic size={18} />}
          </CallButton>
        )}
        {active && video && call.local && (
          <CallButton label={call.cameraOff ? 'Start video' : 'Stop video'} pressed={call.cameraOff ?? false} onClick={() => toggle('video')}>
            {call.cameraOff ? <VideoOff size={18} /> : <Video size={18} />}
          </CallButton>
        )}
        <CallButton label={incoming ? 'Decline' : call.phase === 'calling' ? 'Cancel call' : 'End call'} tone="end" onClick={end}>
          <PhoneOff size={18} />
        </CallButton>
      </div>
    </section>
  );
}

export default function CallPanel({ controller }: { controller: Controller }) {
  return controller.call ? <CallCard call={controller.call} controller={controller} /> : null;
}
