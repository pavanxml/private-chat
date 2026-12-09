import { useEffect, useId, useRef, useState } from 'react';
import { Copy, Download, FileText, Maximize2, X } from 'lucide-react';
import client from '@/api/client';
import type { ChatMessage } from '@/types';

async function photoAsPng(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load the photo.');
  const blob = await response.blob();
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) { bitmap.close(); throw new Error('Photo conversion is unavailable.'); }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((png) => {
    if (png) resolve(png);
    else reject(new Error('Could not copy the photo.'));
  }, 'image/png'));
}

function SharedPhoto({ url, name }: { url: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [notice, setNotice] = useState('');
  const copyAvailable = typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);

  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': photoAsPng(url) })]);
      setNotice('Photo copied.');
    } catch {
      setNotice('Could not copy the photo. You can download it instead.');
    }
  };

  return <>
    <button type="button" className="message-photo" aria-label={`View photo ${name}`} onClick={() => {
      setNotice('');
      dialog.current?.showModal();
    }}>
      <img src={url} alt={name} loading="lazy" />
      <span><Maximize2 size={15} aria-hidden="true" /></span>
    </button>
    <dialog ref={dialog} className="photo-viewer" aria-labelledby={titleId}>
      <header>
        <h2 id={titleId} title={name}>{name}</h2>
        {copyAvailable && <button type="button" className="chat-icon" aria-label="Copy photo" title="Copy photo" onClick={() => void copy()}><Copy size={18} /></button>}
        <a className="chat-icon" href={url} download={name} aria-label="Download photo" title="Download photo"><Download size={18} /></a>
        <button type="button" className="chat-icon" aria-label="Close photo" title="Close photo" autoFocus onClick={() => dialog.current?.close()}><X size={20} /></button>
      </header>
      {notice && <p className="photo-viewer-notice" role="status">{notice}</p>}
      <img src={url} alt={name} />
    </dialog>
  </>;
}

export default function ChatAttachment({ roomId, message, privateAttachments, asAdmin }: {
  roomId: number; message: ChatMessage; privateAttachments: boolean; asAdmin?: boolean;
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
    const base = asAdmin ? '/rooms' : '/guest/rooms';
    void client.get<Blob>(`${base}/${roomId}/attachment/${message.id}`, { responseType: 'blob', signal: controller.signal })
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
  }, [asAdmin, privateAttachments, requested, message.id, roomId]);

  const publicUrl = message.file_url?.startsWith('/uploads/') ? (import.meta.env.VITE_API_URL || '') + message.file_url : '';
  const url = privateAttachments ? source : publicUrl;
  if (image && url) return <SharedPhoto url={url} name={name} />;
  if (url) return <a className="message-file" href={url} download={name} rel="noreferrer"><FileText size={20} />{name}<Download size={16} /></a>;
  return <button className="message-file" disabled={requested} onClick={() => { setError(false); setRequested(true); }}>
    <FileText size={20} />{error ? 'Retry attachment' : requested ? 'Loading attachment…' : name}
  </button>;
}
