import { useEffect, useState } from 'react';
import { AudioLines, Play } from 'lucide-react';
import client from '@/api/client';

export default function VoiceMessage({ roomId, id, asAdmin }: { roomId: number; id: number; asAdmin?: boolean }) {
  const [requested, setRequested] = useState(false);
  const [source, setSource] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!requested) return;
    const controller = new AbortController();
    let url = '';
    const base = asAdmin ? '/rooms' : '/guest/rooms';
    void client.get<Blob>(`${base}/${roomId}/voice/${id}`, { responseType: 'blob', signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(data);
        setSource(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
          setRequested(false);
        }
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [asAdmin, id, requested, roomId]);

  if (source) return <audio className="voice-player" controls autoPlay src={source} aria-label="Voice message" />;
  return (
    <button className="voice-play" onClick={() => { setError(false); setRequested(true); }} disabled={requested}>
      <span className="voice-play-circle"><Play size={15} fill="currentColor" /></span>
      <span><strong>{error ? 'Retry voice message' : 'Voice message'}</strong><small>{requested ? 'Loading…' : 'Tap to load'}</small></span>
      <AudioLines size={22} className="voice-wave" aria-hidden="true" />
    </button>
  );
}
