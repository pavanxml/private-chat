import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { CircleDot, GripVertical, Maximize2, Mic, MicOff, Minimize2, MonitorOff, MonitorUp, Phone, PhoneOff, PictureInPicture2, Smile, Sparkles, Square, Video, VideoOff } from 'lucide-react';
import { callBackgrounds, callEmojis, callFilters, originalCamera, type CallEmoji, type CameraEffects } from '@/call-effects/options';
import type { useRoomCall } from '@/hooks/useRoomCall';
import { useCallRecorder } from '@/hooks/useCallRecorder';
import { getAvatarInitials } from './ChatSettings';
import './call-effects.css';

function Media({ stream, local, video, screen }: { stream: MediaStream; local?: boolean; video: boolean; screen?: boolean }) {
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
      className={local ? (screen ? 'call-self call-self-screen' : 'call-self') : 'call-remote'}
      aria-label={screen ? 'Your shared screen' : local ? 'Your camera' : 'Remote video'} />
  ) : <audio ref={ref as React.RefObject<HTMLAudioElement>} autoPlay aria-label="Call audio" />;
}

type Controller = ReturnType<typeof useRoomCall>;
type Call = NonNullable<Controller['call']>;
type RecordingNotice = Parameters<typeof useCallRecorder>[2];

type Position = { x: number; y: number };
const viewKey = 'pc_video_call_view';

function readCallView(id: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(viewKey) ?? 'null') as {
      id: string; mini: boolean; position: Position | null;
    } | null;
    return saved?.id === id ? saved : null;
  } catch {
    return null;
  }
}
const directions = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

function clampPosition(panel: HTMLElement, host: HTMLElement, { x, y }: Position): Position {
  const inset = 8;
  const clamp = (value: number, limit: number) => Math.max(0, Math.min(Math.max(inset, value), limit - inset));
  return { x: clamp(x, host.clientWidth - panel.offsetWidth), y: clamp(y, host.clientHeight - panel.offsetHeight) };
}

function CallDuration({ startedAt }: { startedAt: number }) {
  const elapsed = () => Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const [seconds, setSeconds] = useState(elapsed);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(elapsed()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  return <time className="call-duration" dateTime={`PT${seconds}S`} aria-label="Call duration">
    {minutes}:{String(seconds % 60).padStart(2, '0')}
  </time>;
}

function CallButton({ label, onClick, tone, pressed, expanded, controls, disabled, children }: {
  label: string;
  onClick: () => void;
  tone?: 'answer' | 'end';
  pressed?: boolean;
  expanded?: boolean;
  controls?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return <button type="button" className="call-button" data-tone={tone} aria-label={label} title={label}
    aria-pressed={pressed} aria-expanded={expanded} aria-controls={controls} disabled={disabled} onClick={onClick}>
    {children}<span>{label}</span>
  </button>;
}

function CallCard({ call, controller, onRecordingNotice }: { call: Call; controller: Controller; onRecordingNotice: RecordingNotice }) {
  const { accept, end, toggle, screenShare, effects, applyCameraEffect, reactions } = controller;
  const effectMenuId = useId();
  const [menu, setMenu] = useState<'effects' | 'reactions'>();
  const [effectSection, setEffectSection] = useState<'filter' | 'background'>('filter');
  const backgroundFile = useRef<HTMLInputElement>(null);
  const [savedView] = useState(() => readCallView(call.id));
  const [mini, setMini] = useState(savedView?.mini ?? false);
  const [nativeFullScreen, setNativeFullScreen] = useState(false);
  const [viewportFullScreen, setViewportFullScreen] = useState(false);
  const changingView = useRef(false);
  const [position, setPosition] = useState<Position | null>(savedView?.position ?? null);
  const panelRef = useRef<HTMLElement>(null);
  const recorder = useCallRecorder(panelRef, controller.announceRecording, onRecordingNotice);
  const stopRecording = recorder.stop;
  const handleRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ id: number; start: Position; offset: Position } | null>(null);
  const video = call.mode === 'video';
  const reconnecting = call.phase === 'reconnecting';
  const active = call.phase === 'connecting' || call.phase === 'connected' || reconnecting;
  const incoming = call.phase === 'incoming';
  const showStage = video && active;
  const fullScreen = nativeFullScreen || viewportFullScreen;
  const movable = showStage && !fullScreen;
  const minimized = mini && movable;
  const sharing = Boolean(screenShare.stream);
  const preview = screenShare.stream ?? (call.cameraOff ? undefined : effects.preview ?? call.local);
  const inVideoCall = video && call.phase === 'connected';
  const canUseEffects = inVideoCall && effects.supported && Boolean(call.local) && !call.cameraOff && !sharing && !screenShare.busy;
  const visibleMenu = menu === 'effects' ? canUseEffects : menu === 'reactions' && inVideoCall && reactions.ready;
  const status = {
    incoming: `Incoming ${call.mode} call`,
    calling: call.id ? `Calling · ${call.mode}` : 'Getting ready…',
    connecting: 'Connecting…',
    reconnecting: 'Reconnecting…',
    connected: sharing ? 'Sharing your screen' : `${video ? 'Video' : 'Audio'} call connected`,
  }[call.phase];

  useEffect(() => {
    const panel = panelRef.current;
    const syncFullScreen = () => setNativeFullScreen(document.fullscreenElement === panel);
    document.addEventListener('fullscreenchange', syncFullScreen);
    return () => document.removeEventListener('fullscreenchange', syncFullScreen);
  }, []);

  useEffect(() => {
    if (reconnecting) stopRecording();
  }, [reconnecting, stopRecording]);

  useEffect(() => {
    if (!video || !call.id) return;
    try {
      sessionStorage.setItem(viewKey, JSON.stringify({ id: call.id, mini, position }));
    } catch {
      // The window stays movable when browser storage is blocked.
    }
  }, [call.id, mini, position, video]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const host = panel?.parentElement;
    if (!movable || !panel || !host) return;
    const keepInView = () => setPosition((current) => {
      if (!current) return current;
      const clamped = clampPosition(panel, host, current);
      return current.x === clamped.x && current.y === clamped.y ? current : clamped;
    });
    keepInView();
    const observer = new ResizeObserver(keepInView);
    observer.observe(host);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [minimized, movable]);

  function move(position: Position) {
    const panel = panelRef.current;
    const host = panel?.parentElement;
    if (panel && host) setPosition(clampPosition(panel, host, position));
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!movable || event.button !== 0 || !event.isPrimary) return;
    if (event.target instanceof Element && event.target.closest('button:not(.call-drag-handle)')) return;
    const panel = panelRef.current;
    if (!panel) return;
    event.preventDefault();
    handleRef.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      offset: { x: panel.offsetLeft, y: panel.offsetTop },
    };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    move({ x: active.offset.x + event.clientX - active.start.x, y: active.offset.y + event.clientY - active.start.y });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }

  function moveWithKeys(event: KeyboardEvent<HTMLButtonElement>) {
    const direction = directions[event.key as keyof typeof directions];
    const panel = panelRef.current;
    if (!direction || !panel) return;
    event.preventDefault();
    const step = event.shiftKey ? 48 : 16;
    move({ x: panel.offsetLeft + step * direction.x, y: panel.offsetTop + step * direction.y });
  }

  async function changeView(view: 'mini' | 'full-screen') {
    const panel = panelRef.current;
    if (!panel || changingView.current) return;
    changingView.current = true;
    try {
      if (view === 'mini' || fullScreen) {
        if (document.fullscreenElement === panel) {
          await document.exitFullscreen();
          setNativeFullScreen(false);
        }
        setViewportFullScreen(false);
        if (view === 'mini') setMini((current) => fullScreen || !current);
        return;
      }

      if (document.fullscreenEnabled && panel.requestFullscreen) {
        try {
          await panel.requestFullscreen();
          setNativeFullScreen(document.fullscreenElement === panel);
          return;
        } catch {
          // The browser can restrict fullscreen, including inside embedded views.
        }
      }
      if (panel.isConnected) setViewportFullScreen(true);
    } finally {
      changingView.current = false;
    }
  }

  function fullScreenKeys(event: KeyboardEvent<HTMLElement>) {
    if (visibleMenu && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setMenu(undefined);
      event.currentTarget.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus();
      return;
    }
    if (!fullScreen) return;
    if (viewportFullScreen && event.key === 'Escape') {
      event.stopPropagation();
      setViewportFullScreen(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey ? event.target === first : event.target === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  return (
    <section ref={panelRef} className="call-panel" aria-label={video ? 'Video call' : 'Audio call'}
      data-video={showStage} data-movable={movable} data-minimized={minimized} data-fullscreen={fullScreen}
      role={fullScreen ? 'dialog' : undefined} aria-modal={fullScreen || undefined} onKeyDown={fullScreenKeys}
      style={movable && position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : undefined}>
      <div className="call-header" onPointerDown={beginDrag} onPointerMove={moveDrag}
        onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
        <div className="call-person">
          {movable && <button ref={handleRef} type="button" className="chat-icon call-drag-handle"
            aria-label="Move call window with arrow keys" title="Drag to move the call" onKeyDown={moveWithKeys}>
            <GripVertical size={17} aria-hidden="true" />
          </button>}
          <span className="avatar call-avatar" aria-hidden="true">{getAvatarInitials(call.name)}</span>
          <div>
            <strong>{call.name}</strong>
            <small role="status">{video ? <Video size={14} /> : <Phone size={14} />}{status}</small>
          </div>
        </div>
        <div className="call-header-actions">
          {call.startedAt !== undefined && !incoming && <CallDuration startedAt={call.startedAt} />}
          {showStage && (
            <>
              <button type="button" className="call-layout-button" aria-label={minimized ? 'Expand video call' : 'Mini window'}
                title={minimized ? 'Expand video call' : 'Mini window'}
                onClick={() => { void changeView('mini').catch(() => {}); }}>
                {minimized ? <Maximize2 size={16} aria-hidden="true" /> : <PictureInPicture2 size={16} aria-hidden="true" />}
                <span>{minimized ? 'Expand' : 'Mini window'}</span>
              </button>
              <button type="button" className="call-layout-button"
                aria-label={fullScreen ? 'Exit full screen' : 'Full screen'} title={fullScreen ? 'Exit full screen' : 'Full screen'}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  void changeView('full-screen').catch(() => {});
                }}>
                {fullScreen ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                <span>{fullScreen ? 'Exit full screen' : 'Full screen'}</span>
              </button>
            </>
          )}
        </div>
      </div>
      {(recorder.state === 'recording' || call.peerRecording) && (
        <div className="call-recording-status" role="status">
          <span aria-hidden="true" />
          {recorder.state === 'recording' ? 'Recording' : ''}
          {recorder.state === 'recording' && call.peerRecording ? ' · ' : ''}
          {call.peerRecording ? 'The other participant is recording' : ''}
        </div>
      )}
      {showStage && (
        <div className="call-stage">
          {call.remote
            ? <Media stream={call.remote} video />
            : <div className="call-placeholder"><span className="avatar">{getAvatarInitials(call.name)}</span><span>{reconnecting ? 'Restoring video' : 'Waiting for video'}</span></div>}
          {preview && (
            <div className="call-preview"><Media stream={preview} local video screen={sharing} /><span>{sharing ? 'Screen' : 'You'}</span></div>
          )}
          {reactions.reaction && (
            <div className="call-reaction" key={reactions.reaction.id} role="status" data-own={reactions.reaction.own}>
              <span aria-hidden="true">{reactions.reaction.emoji}</span>
              <span className="sr-only">{reactions.reaction.own ? 'You sent' : call.name + ' sent'} {callEmojis[reactions.reaction.emoji]}</span>
            </div>
          )}
        </div>
      )}
      {!video && call.remote && <Media stream={call.remote} video={false} />}
      {visibleMenu && (
      <div id={effectMenuId} className="call-effect-picker" role="group" aria-label={menu === 'effects' ? 'Camera effects' : 'Call reactions'}>
          {menu === 'effects' ? (
            <>
              <div className="call-effect-tabs" role="group" aria-label="Effect category">
                <button type="button" aria-pressed={effectSection === 'filter'} onClick={() => setEffectSection('filter')}>Filters</button>
                <button type="button" aria-pressed={effectSection === 'background'} onClick={() => setEffectSection('background')}>Backgrounds</button>
                {(effects.settings.filter !== 'original' || effects.settings.background !== 'original') &&
                  <button type="button" disabled={effects.busy} onClick={() => applyCameraEffect(originalCamera)}>Reset effects</button>}
              </div>
              <div className="call-effect-options" role="group" aria-label={effectSection === 'filter' ? 'Filters' : 'Backgrounds'} aria-busy={effects.busy}>
                {Object.entries(effectSection === 'filter' ? callFilters : callBackgrounds).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={effects.settings[effectSection] === value} disabled={effects.busy}
                    onClick={() => {
                      if (value === 'photo') backgroundFile.current?.click();
                      else if (effectSection === 'filter') applyCameraEffect({ ...effects.settings, filter: value as CameraEffects['filter'] });
                      else applyCameraEffect({ filter: effects.settings.filter, background: value as CameraEffects['background'] });
                    }}>
                    <span className="call-effect-swatch" data-effect={value} aria-hidden="true" />{label}
                  </button>
                ))}
                {effects.busy && <span className="call-effect-loading" role="status">Applying effect…</span>}
              </div>
              <input ref={backgroundFile} hidden type="file" accept="image/jpeg,image/png,image/webp"
                aria-label="Choose a background photo" onChange={(event) => {
                  const photo = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (photo) applyCameraEffect({ ...effects.settings, background: 'photo', photo });
                }} />
            </>
          ) : (
            <div className="call-emoji-options" role="group" aria-label="Send a reaction">
              {Object.entries(callEmojis).map(([emoji, label]) => (
                <button type="button" key={emoji} aria-label={label} title={label} onClick={() => {
                  reactions.send(emoji as CallEmoji);
                  setMenu(undefined);
                  panelRef.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus();
                }}>{emoji}</button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="call-actions">
        {incoming && <CallButton label="Answer" tone="answer" onClick={() => void accept()}>
          {video ? <Video size={18} /> : <Phone size={18} />}
        </CallButton>}
        {active && call.local && (
          <CallButton label={call.muted ? 'Unmute' : 'Mute'} pressed={call.muted ?? false} onClick={() => toggle('audio')}>
            {call.muted ? <MicOff size={18} /> : <Mic size={18} />}
          </CallButton>
        )}
        {active && video && call.local && !sharing && (
          <CallButton label={call.cameraOff ? 'Start video' : 'Stop video'} pressed={call.cameraOff ?? false} onClick={() => toggle('video')}>
            {call.cameraOff ? <VideoOff size={18} /> : <Video size={18} />}
          </CallButton>
        )}
        {inVideoCall && effects.supported && (
          <CallButton label="Effects" expanded={visibleMenu && menu === 'effects'} controls={visibleMenu ? effectMenuId : undefined}
            disabled={!canUseEffects} onClick={() => setMenu((current) => current === 'effects' ? undefined : 'effects')}>
            <Sparkles size={18} />
          </CallButton>
        )}
        {inVideoCall && (
          <CallButton label="Reactions" expanded={visibleMenu && menu === 'reactions'} controls={visibleMenu ? effectMenuId : undefined}
            disabled={!reactions.ready} onClick={() => setMenu((current) => current === 'reactions' ? undefined : 'reactions')}>
            <Smile size={18} />
          </CallButton>
        )}
        {inVideoCall && screenShare.supported && (
          <CallButton label={sharing ? 'Stop sharing' : 'Share screen'} pressed={sharing} disabled={screenShare.busy || effects.busy}
            onClick={() => { setMenu(undefined); controller.toggleScreenShare(); }}>
            {sharing ? <MonitorOff size={18} /> : <MonitorUp size={18} />}
          </CallButton>
        )}
        {video && call.phase === 'connected' && recorder.supported && (
          <CallButton
            label={recorder.state === 'recording' ? 'Stop recording' : recorder.state === 'saving' ? 'Saving recording…' : 'Record call'}
            pressed={recorder.state === 'recording'}
            disabled={!call.local || !call.remote || recorder.state === 'starting' || recorder.state === 'saving'}
            onClick={() => {
              if (recorder.state === 'recording') recorder.stop();
              else if (call.local && call.remote) void recorder.start(call.local, call.remote);
            }}>
            {recorder.state === 'recording' ? <Square size={16} /> : <CircleDot size={18} />}
          </CallButton>
        )}
        <CallButton label={incoming ? 'Decline' : call.phase === 'calling' ? 'Cancel call' : 'End call'} tone="end"
          onClick={() => { recorder.stop(); end(); }}>
          <PhoneOff size={18} />
        </CallButton>
      </div>
    </section>
  );
}

export default function CallPanel({ controller, onRecordingNotice }: { controller: Controller; onRecordingNotice: RecordingNotice }) {
  return controller.call ? <CallCard call={controller.call} controller={controller} onRecordingNotice={onRecordingNotice} /> : null;
}
