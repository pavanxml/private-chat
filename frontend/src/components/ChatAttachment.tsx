import { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import client from '@/api/client';
import type { ChatMessage } from '@/types';

export default function ChatAttachment({ roomId, message, privateAttachments }: {
  roomId: number; message: ChatMessage; privateAttachments: boolean;
}) {
  const image = message.message_type === 'image';
  const [requested, setRequested] = useState(image);
  const [source, setSource] = useState('');
  const [error, setError] = useState(false);
  const name = message.file_name || (image ? 'Shared image' : 'Attachment');

  useEffect(() => {
    if (!privateAttachments || !requested) return;
    const controller = new AbortController();
    let url = '';
    void client.get<Blob>(`/guest/rooms/${roomId}/attachment/${message.id}`, { responseType: 'blob', signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(data);
        setSource(url);
      }).catch(() => {
        if (controller.signal.aborted) return;
        setError(true);
        setRequested(false);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [privateAttachments, requested, message.id, roomId]);

  const publicUrl = message.file_url?.startsWith('/uploads/') ? (import.meta.env.VITE_API_URL || '') + message.file_url : '';
  const url = privateAttachments ? source : publicUrl;
  if (image && url) return <img src={url} alt={name} loading="lazy" />;
  if (url) return <a className="message-file" href={url} download={name} rel="noreferrer"><FileText size={20} />{name}<Download size={16} /></a>;
  return <button className="message-file" disabled={requested} onClick={() => { setError(false); setRequested(true); }}>
    <FileText size={20} />{error ? 'Retry attachment' : requested ? 'Loading attachment…' : name}
  </button>;
}
