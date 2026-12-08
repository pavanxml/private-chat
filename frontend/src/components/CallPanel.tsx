import { useEffect, useRef } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { useRoomCall } from '@/hooks/useRoomCall';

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

export default function CallPanel({ controller }: { controller: ReturnType<typeof useRoomCall> }) {
  const { call, accept, end, toggle } = controller;
  if (!call) return null;
  const video = call.mode === 'video';
  const status = {
    incoming: video ? 'Incoming video call' : 'Incoming audio call',
    calling: 'Calling…',
    connecting: 'Connecting…',
    connected: video ? 'Video call' : 'Audio call',
  }[call.phase];
  return (
    <section className="call-panel" aria-label="Call">
      <div className="call-stage">
        {call.remote && <Media stream={call.remote} video={video} />}
        {(!video || !call.remote) && <div className="avatar avatar-large" aria-hidden="true">{call.name.slice(0, 2)}</div>}
        {video && call.local && !call.cameraOff && <Media stream={call.local} video local />}
      </div>
      <div className="call-toolbar">
        <div><strong>{call.name}</strong><small role="status">{status}</small></div>
        <div className="call-actions">
          {call.phase === 'incoming' && <button className="chat-icon call-answer" aria-label="Answer call" onClick={() => void accept()}><Phone size={19} /></button>}
          {call.local && <button className="chat-icon" aria-pressed={call.muted ?? false} aria-label={call.muted ? 'Unmute' : 'Mute'} onClick={() => toggle('audio')}>{call.muted ? <MicOff size={19} /> : <Mic size={19} />}</button>}
          {video && call.local && <button className="chat-icon" aria-pressed={call.cameraOff ?? false} aria-label={call.cameraOff ? 'Turn camera on' : 'Turn camera off'} onClick={() => toggle('video')}>{call.cameraOff ? <VideoOff size={19} /> : <Video size={19} />}</button>}
          <button className="chat-icon call-end" aria-label={call.phase === 'incoming' ? 'Decline call' : 'End call'} onClick={end}><PhoneOff size={19} /></button>
        </div>
      </div>
    </section>
  );
}
