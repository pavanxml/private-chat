import { useCallback, useRef, useState, type RefObject } from 'react';

type ScreenShare = {
  connection: RTCPeerConnection;
  sender: RTCRtpSender;
  camera: MediaStreamTrack;
  stream: MediaStream;
  stopping: boolean;
};

function stopCapture(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function useScreenShare(peer: RefObject<RTCPeerConnection>, notify: (message: string) => void) {
  const active = useRef<ScreenShare | null>(null);
  const pending = useRef<RTCPeerConnection | null>(null);
  const [stream, setStream] = useState<MediaStream>();
  const [busy, setBusy] = useState(false);
  const supported = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const isSharing = useCallback(() => Boolean(active.current || pending.current), []);

  const clear = useCallback(() => {
    const share = active.current;
    active.current = null;
    pending.current = null;
    stopCapture(share?.stream);
    setStream(undefined);
    setBusy(false);
  }, []);

  const restoreCamera = async (share: ScreenShare) => {
    if (active.current !== share || share.stopping) return;
    share.stopping = true;
    pending.current = share.connection;
    setBusy(true);
    stopCapture(share.stream);
    try {
      await share.sender.replaceTrack(share.camera.readyState === 'live' ? share.camera : null);
    } catch {
      if (peer.current === share.connection) notify('Could not restore the camera. You can still speak in the call.');
    } finally {
      if (active.current === share) clear();
    }
  };

  const toggle = async () => {
    const connection = peer.current;
    if (!supported || !connection || pending.current) return;
    if (active.current) return restoreCamera(active.current);
    const sender = connection.getSenders().find(({ track }) => track?.kind === 'video');
    const camera = sender?.track;
    if (!sender || !camera) {
      notify('Screen sharing needs an active video call.');
      return;
    }

    pending.current = connection;
    setBusy(true);
    let capture: MediaStream | undefined;
    try {
      capture = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 15 } },
        audio: false,
      });
      if (peer.current !== connection || pending.current !== connection) {
        stopCapture(capture);
        return;
      }
      const track = capture.getVideoTracks()[0];
      if (!track) throw new Error('The selected screen did not provide video.');

      const share = { connection, sender, camera, stream: capture, stopping: false };
      active.current = share;
      await sender.replaceTrack(track);
      if (active.current !== share) return;
      if (track.readyState === 'ended') {
        await restoreCamera(share);
        return;
      }
      track.addEventListener('ended', () => { void restoreCamera(share); }, { once: true });
      setStream(capture);
    } catch (error) {
      stopCapture(capture);
      if (pending.current === connection) {
        active.current = null;
        if (!(error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError'))) {
          notify('Could not start sharing your screen. Try choosing a tab or window.');
        }
      }
    } finally {
      if (pending.current === connection) {
        pending.current = null;
        setBusy(false);
      }
    }
  };

  return { stream, busy, supported, toggle, clear, isSharing };
}
