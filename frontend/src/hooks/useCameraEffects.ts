import { useCallback, useRef, useState, type RefObject } from 'react';
import { originalCamera, type CameraEffects } from '@/call-effects/options';
import type { renderCamera } from '@/call-effects/renderCamera';

type RenderedCamera = Awaited<ReturnType<typeof renderCamera>>;

export function useCameraEffects(peer: RefObject<RTCPeerConnection>, canApply: () => boolean, notify: (message: string) => void) {
  const active = useRef<RenderedCamera>();
  const pending = useRef<AbortController>();
  const [settings, setSettings] = useState(originalCamera);
  const [preview, setPreview] = useState<MediaStream>();
  const [busy, setBusy] = useState(false);
  const supported = typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';

  const cancelPending = useCallback(() => {
    pending.current?.abort();
    pending.current = undefined;
    setBusy(false);
  }, []);

  const clear = useCallback(() => {
    cancelPending();
    active.current?.stop();
    active.current = undefined;
    setPreview(undefined);
    setSettings(originalCamera);
  }, [cancelPending]);

  async function apply(camera: MediaStreamTrack | undefined, next: CameraEffects) {
    const connection = peer.current;
    if (!supported || !camera?.enabled || !connection || pending.current || !canApply()) return;
    const sender = connection.getTransceivers().find(({ receiver }) => receiver.track.kind === 'video')?.sender;
    if (!sender) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    let rendered: RenderedCamera | undefined;
    try {
      if (next.filter !== 'original' || next.background !== 'original') {
        const { renderCamera } = await import('@/call-effects/renderCamera');
        request.signal.throwIfAborted();
        rendered = await renderCamera(camera, next, request.signal, () => {
          if (active.current === rendered) notify('The camera effect stopped. Choose Original or try another effect.');
        });
        rendered.track.enabled = camera.enabled;
      }
      request.signal.throwIfAborted();
      await sender.replaceTrack(rendered?.track ?? camera);
      request.signal.throwIfAborted();
      if (rendered) rendered.track.enabled = camera.enabled;
      active.current?.stop();
      active.current = rendered;
      setSettings(next);
      setPreview(rendered?.stream);
    } catch (error) {
      rendered?.stop();
      if (!request.signal.aborted) {
        notify(error instanceof Error && error.message.startsWith('Choose a JPG')
          ? error.message : 'This camera effect could not start. Try another effect or use the original camera.');
      }
    } finally {
      if (pending.current === request) {
        pending.current = undefined;
        setBusy(false);
      }
    }
  }

  return { active, apply, busy, cancelPending, clear, pending, preview, settings, supported };
}
