import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const formats = ['video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm'];

function drawVideo(context: CanvasRenderingContext2D, video: HTMLVideoElement | null, x: number, y: number,
  width: number, height: number) {
  if (!video || video.readyState < 2 || !video.videoWidth) return;
  const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
  const w = video.videoWidth * scale;
  const h = video.videoHeight * scale;
  context.drawImage(video, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

function downloadRecording(file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  const date = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
  link.download = `private-chat-call-${date}.${file.type.startsWith('video/mp4') ? 'mp4' : 'webm'}`;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function useCallRecorder(panel: RefObject<HTMLElement>, onRecordingChange: (active: boolean) => void,
  notify: (message: string, type: 'error' | 'info') => void) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'saving'>('idle');
  const recording = useRef<MediaRecorder>();
  const pending = useRef(false);
  const cancelStart = useRef(false);
  const mounted = useRef(false);
  const format = typeof MediaRecorder !== 'undefined' && formats.find((type) => MediaRecorder.isTypeSupported(type));
  const supported = Boolean(format && typeof HTMLCanvasElement.prototype.captureStream === 'function');

  const stop = useCallback(() => {
    cancelStart.current = true;
    const recorder = recording.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      if (mounted.current) setState('saving');
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
    };
  }, [stop]);

  async function start(local: MediaStream, remote: MediaStream) {
    if (!format || !supported || recording.current || pending.current || !panel.current) return;
    pending.current = true;
    cancelStart.current = false;
    setState('starting');
    let canvasStream: MediaStream | undefined;
    let audio: AudioContext | undefined;
    let mixedAudio: MediaStream | undefined;
    let timer: number | undefined;
    const release = () => {
      window.clearInterval(timer);
      canvasStream?.getTracks().forEach((track) => track.stop());
      mixedAudio?.getTracks().forEach((track) => track.stop());
      if (audio && audio.state !== 'closed') void audio.close().catch(() => {});
    };
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 540;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Recording is unavailable.');
      const draw = () => {
        const other = panel.current?.querySelector<HTMLVideoElement>('.call-remote') ?? null;
        const own = panel.current?.querySelector<HTMLVideoElement>('.call-self') ?? null;
        const ownScreen = own?.classList.contains('call-self-screen');
        const main = ownScreen || !other ? own : other;
        const inset = ownScreen ? other : other ? own : null;
        context.fillStyle = '#10281f';
        context.fillRect(0, 0, canvas.width, canvas.height);
        drawVideo(context, main, 0, 0, canvas.width, canvas.height);
        drawVideo(context, inset, 710, 389, 234, 135);
      };
      draw();
      canvasStream = canvas.captureStream(15);
      const audioTracks = [...local.getAudioTracks(), ...remote.getAudioTracks()];
      if (audioTracks.length) {
        audio = new AudioContext();
        const mix = audio.createMediaStreamDestination();
        mixedAudio = mix.stream;
        for (const track of audioTracks) audio.createMediaStreamSource(new MediaStream([track])).connect(mix);
        await audio.resume();
        if (!mounted.current || cancelStart.current) {
          release();
          if (mounted.current) setState('idle');
          return;
        }
        for (const track of mix.stream.getAudioTracks()) canvasStream.addTrack(track);
      }
      const recorder = new MediaRecorder(canvasStream, { mimeType: format, videoBitsPerSecond: 1300000 });
      const chunks: Blob[] = [];
      let failed = false;
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onstart = () => {
        if (!mounted.current || recorder.state !== 'recording') return;
        onRecordingChange(true);
        setState('recording');
      };
      recorder.onerror = () => { failed = true; };
      recorder.onstop = () => {
        release();
        recording.current = undefined;
        onRecordingChange(false);
        if (mounted.current) setState('idle');
        const file = new Blob(chunks, { type: recorder.mimeType.split(';')[0] });
        if (file.size) {
          downloadRecording(file);
          notify(failed ? 'Recording was interrupted. The download contains the available portion.' : 'Call recording download started.', 'info');
        } else {
          notify('The call ended before a recording could be saved.', 'error');
        }
      };
      recorder.start(1000);
      recording.current = recorder;
      timer = window.setInterval(draw, 65);
    } catch {
      release();
      if (mounted.current) {
        setState('idle');
        notify('Could not start recording this call.', 'error');
      }
    } finally {
      pending.current = false;
    }
  }

  return { state, supported, start, stop };
}
