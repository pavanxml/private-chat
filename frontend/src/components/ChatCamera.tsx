import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import Button from './Button';

export default function ChatCamera({ onClose, sendPhoto, disabled }: {
  onClose: () => void;
  sendPhoto: (file: File) => Promise<void>;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const sending = useRef(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    let current = true;
    let camera: MediaStream | undefined;
    void (async () => {
      try {
        camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (!current || !preview.current) {
          camera.getTracks().forEach((track) => track.stop());
          return;
        }
        preview.current.srcObject = camera;
        await preview.current.play();
        if (current) setReady(true);
      } catch {
        camera?.getTracks().forEach((track) => track.stop());
        if (current) setError('The camera could not open. Check your browser’s camera permission.');
      }
    })();
    return () => {
      current = false;
      modal?.close();
      camera?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function capture() {
    const video = preview.current;
    if (sending.current || disabled || !video?.videoWidth || !video.videoHeight) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('The photo could not be captured.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
      if (!photo) throw new Error('The photo could not be captured.');
      await sendPhoto(new File([photo], 'camera-photo.jpg', { type: 'image/jpeg' }));
      onClose();
    } catch {
      setError('Could not send the photo. Take it again to retry.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="chat-camera" aria-labelledby="chat-camera-title"
    onCancel={(event) => { event.preventDefault(); if (!sending.current) onClose(); }}>
    <header className="chat-settings-header">
      <h2 id="chat-camera-title">Camera</h2>
      <button type="button" className="chat-icon" aria-label="Close camera" disabled={busy} onClick={onClose}><X size={19} /></button>
    </header>
    <video ref={preview} autoPlay muted playsInline aria-label="Live camera" hidden={!ready} />
    {!ready && !error && <p role="status">Opening camera…</p>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <Button type="button" isLoading={busy} disabled={!ready || disabled} onClick={() => void capture()}>
        <Camera size={17} aria-hidden="true" /> Take and send photo
      </Button>
    </footer>
  </dialog>;
}
