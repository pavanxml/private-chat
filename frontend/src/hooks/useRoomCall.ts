import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { CameraEffects } from '@/call-effects/options';
import { useCameraEffects } from './useCameraEffects';
import { useCallReactions } from './useCallReactions';
import { useScreenShare } from './useScreenShare';

export type CallMode = 'audio' | 'video';
type Phase = 'incoming' | 'calling' | 'connecting' | 'connected' | 'reconnecting';
type Invite = { id: string; name: string; mode: CallMode };
type Attempt = { id: string; version?: number };
type Signal = Attempt & { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
type Recovery = Invite & { version: number; startedAt: number };
type Accepted = { id?: string; startedAt?: number; resumable?: boolean; error?: string };
type ResumeTicket = { id: string; key: string; muted?: boolean; cameraOff?: boolean; end?: boolean };

type Call = Invite & {
  phase: Phase;
  version?: number;
  startedAt?: number;
  local?: MediaStream;
  remote?: MediaStream;
  muted?: boolean;
  cameraOff?: boolean;
  peerRecording?: boolean;
};

const endMessages: Record<string, string> = {
  declined: 'The call was declined.',
  timeout: 'There was no answer.',
  unavailable: 'The other participant disconnected.',
  replaced: 'The video call resumed in another page.',
};

function request(socket: Socket, event: string, data: object) {
  return socket.timeout(5000).emitWithAck(event, data) as Promise<Accepted>;
}

function readTicket(storageKey: string): ResumeTicket | null {
  try {
    const saved = sessionStorage.getItem(storageKey);
    const ticket = saved ? JSON.parse(saved) as ResumeTicket : null;
    return typeof ticket?.id === 'string' && typeof ticket.key === 'string' ? ticket : null;
  } catch {
    return null;
  }
}

function matches(call: Call | null, { id, version = 0 }: Attempt) {
  return call?.id === id && (call.version ?? 0) === version;
}

export function useRoomCall(socket: Socket | null, roomId: number, notify: (message: string) => void) {
  const storageKey = 'pc_call:' + roomId;
  const [call, setCall] = useState<Call | null>(null);
  const current = useRef<Call | null>(null);
  const [initialTicket] = useState(() => readTicket(storageKey));
  const ticket = useRef(initialTicket);
  const iceServers = useRef<RTCIceServer[]>([]);
  const peer = useRef<RTCPeerConnection | null>(null);
  const screenShare = useScreenShare(peer, notify);
  const clearScreenShare = screenShare.clear;
  const effects = useCameraEffects(peer, () => !screenShare.isSharing(), notify);
  const { active: renderedCamera, cancelPending: cancelCameraEffect, clear: clearCameraEffects } = effects;
  const reactions = useCallReactions();
  const { attach: attachReactions, clear: clearReactions } = reactions;
  const candidates = useRef<RTCIceCandidateInit[]>([]);
  const connectionTimer = useRef<ReturnType<typeof setTimeout>>();
  const update = useCallback((next: Call | null) => {
    current.current = next;
    setCall(next);
  }, []);
  const remember = useCallback((next: ResumeTicket | null) => {
    ticket.current = next;
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
    } catch {
      // In-memory recovery remains available when browser storage is blocked.
    }
  }, [storageKey]);

  const closePeer = useCallback(() => {
    clearTimeout(connectionTimer.current);
    const connection = peer.current;
    peer.current = null;
    cancelCameraEffect();
    clearScreenShare();
    clearReactions();
    connection?.close();
    candidates.current = [];
  }, [cancelCameraEffect, clearReactions, clearScreenShare]);

  const finish = useCallback((reason?: string) => {
    const active = current.current;
    if (reason && active?.id && socket?.connected) socket.emit('call:end', { id: active.id, reason });
    const saved = ticket.current;
    remember(reason === 'ended' && !socket?.connected && saved?.id === active?.id && saved
      ? { ...saved, end: true } : null);
    closePeer();
    clearCameraEffects();
    active?.local?.getTracks().forEach((track) => track.stop());
    update(null);
  }, [clearCameraEffects, closePeer, remember, socket, update]);

  const fail = useCallback((error: unknown) => {
    if (!current.current) return;
    finish('unavailable');
    const denied = error instanceof DOMException && error.name === 'NotAllowedError';
    notify(denied ? 'Allow microphone or camera access to join the call.' :
      error instanceof Error ? error.message : 'The call could not connect.');
  }, [finish, notify]);

  const openMedia = useCallback(async (active: Call) => {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      throw new Error('Calls require a supported browser and a secure connection.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: active.mode === 'video' ? { width: { ideal: 960 }, facingMode: 'user' } : false,
    });
    if (current.current !== active) {
      stream.getTracks().forEach((track) => track.stop());
      return null;
    }
    stream.getAudioTracks().forEach((track) => { track.enabled = !active.muted; });
    stream.getVideoTracks().forEach((track) => { track.enabled = !active.cameraOff; });
    return stream;
  }, []);

  const offer = useCallback(async (attempt: Attempt) => {
    const connection = peer.current;
    if (!socket?.connected || !connection || !matches(current.current, attempt)) return;
    const description = await connection.createOffer();
    if (peer.current !== connection) return;
    await connection.setLocalDescription(description);
    if (peer.current === connection && socket.connected) {
      socket.emit('call:signal', { ...attempt, description: connection.localDescription });
    }
  }, [socket]);

  const connect = useCallback(() => {
    const active = current.current;
    if (!socket || !active?.local || peer.current) return;
    const connection = new RTCPeerConnection({
      iceServers: iceServers.current.length ? iceServers.current : [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    peer.current = connection;
    const attempt = { id: active.id, version: active.version };
    if (active.phase !== 'reconnecting') update({ ...active, phase: 'connecting' });
    connectionTimer.current = setTimeout(() => fail(new Error('The connection timed out. Try again from a different network.')), 20000);
    connection.onicecandidate = ({ candidate }) => {
      if (candidate && peer.current === connection && socket.connected) {
        socket.emit('call:signal', { ...attempt, candidate: candidate.toJSON() });
      }
    };
    connection.ontrack = ({ streams }) => {
      const latest = current.current;
      if (peer.current === connection && latest && matches(latest, attempt)) update({ ...latest, remote: streams[0] });
    };
    connection.onconnectionstatechange = () => {
      const latest = current.current;
      if (peer.current !== connection || !latest || !matches(latest, attempt)) return;
      if (connection.connectionState === 'connected') {
        clearTimeout(connectionTimer.current);
        update({ ...latest, phase: 'connected', startedAt: latest.startedAt ?? Date.now() });
      }
      if (connection.connectionState === 'disconnected') {
        clearTimeout(connectionTimer.current);
        connectionTimer.current = setTimeout(() => fail(new Error('The call lost its connection.')), 15000);
      }
      if (connection.connectionState === 'failed') fail(new Error('The network could not connect this call.'));
    };
    if (active.mode === 'video') attachReactions(connection);
    for (const track of active.local.getTracks()) {
      const rendered = renderedCamera.current?.track;
      connection.addTrack(track.kind === 'video' && rendered?.readyState === 'live' ? rendered : track, active.local);
    }
  }, [attachReactions, fail, renderedCamera, socket, update]);

  useEffect(() => {
    if (!socket) return;
    let checkedSocketId: string | undefined;
    let preparingVersion: number | undefined;
    const roomReady = ({ iceServers: servers }: { iceServers?: RTCIceServer[] }) => {
      iceServers.current = servers ?? [];
      if (!socket.connected || socket.id === checkedSocketId) return;
      const socketId = socket.id;
      checkedSocketId = socketId;
      const saved = ticket.current;
      if (!saved) return;
      void request(socket, 'call:resume', saved).then((result) => {
        if (socket.id !== socketId || ticket.current?.key !== saved.key) return;
        if (result.error || saved.end) {
          finish();
          if (result.error && !saved.end) notify(result.error);
        }
      }).catch(() => {
        if (socket.id !== socketId || ticket.current?.key !== saved.key) return;
        finish();
        if (!saved.end) notify('The video call could not be rejoined.');
      });
    };
    const incoming = (invite: Invite) => {
      if (current.current) {
        socket.emit('call:end', { id: invite.id, reason: 'declined' });
        return;
      }
      update({ ...invite, phase: 'incoming' });
    };
    const accepted = ({ id, startedAt, resumable }: Accepted) => {
      const active = current.current;
      if (!active || active.id !== id) return;
      if (!resumable) remember(null);
      update({ ...active, startedAt });
      try {
        connect();
        void offer({ id }).catch((error) => {
          if (matches(current.current, { id }) && peer.current) fail(error);
        });
      } catch (error) {
        fail(error);
      }
    };
    let queue = Promise.resolve();
    const signal = ({ id, version, description, candidate }: Signal) => {
      const attempt = { id, version };
      queue = queue.then(async () => {
        if (!matches(current.current, attempt)) return;
        const connection = peer.current;
        if (!connection) return;
        try {
          if (!connection.remoteDescription && candidate) {
            candidates.current.push(candidate);
            return;
          }
          if (candidate) await connection.addIceCandidate(candidate);
          if (!description) return;
          await connection.setRemoteDescription(description);
          if (peer.current !== connection) return;
          for (const item of candidates.current.splice(0)) await connection.addIceCandidate(item);
          if (description.type === 'offer') {
            const answer = await connection.createAnswer();
            if (peer.current !== connection) return;
            await connection.setLocalDescription(answer);
            if (peer.current === connection && socket.connected) {
              socket.emit('call:signal', { ...attempt, description: connection.localDescription });
            }
          }
        } catch (error) {
          if (peer.current === connection) fail(error);
        }
      });
    };
    const ended = ({ id, reason }: { id: string; reason: string }) => {
      if (current.current?.id !== id && ticket.current?.id !== id) return;
      finish();
      if (endMessages[reason]) notify(endMessages[reason]);
    };
    const reconnecting = (recovery: Recovery) => {
      const saved = ticket.current;
      if (saved?.id !== recovery.id || saved.end) return;
      const active = current.current;
      if (matches(active, recovery)) return;
      preparingVersion = undefined;
      closePeer();
      update({ ...active, ...recovery, muted: saved.muted, cameraOff: saved.cameraOff,
        remote: undefined, peerRecording: false, phase: 'reconnecting' });
    };
    const restore = async (recovery: Recovery) => {
      reconnecting(recovery);
      const active = current.current;
      if (!active || !matches(active, recovery) || active.phase !== 'reconnecting' || preparingVersion === recovery.version) return;
      preparingVersion = recovery.version;
      try {
        if (!active.local) {
          const local = await openMedia(active);
          if (!local) return;
          update({ ...active, local });
        }
        connect();
        if (socket.connected) socket.emit('call:ready', { id: recovery.id, version: recovery.version });
      } catch (error) {
        if (matches(current.current, recovery)) fail(error);
      }
    };
    const restart = (attempt: Attempt) => {
      void offer(attempt).catch((error) => {
        if (matches(current.current, attempt) && peer.current) fail(error);
      });
    };
    const disconnected = (reason: string) => {
      checkedSocketId = undefined;
      preparingVersion = undefined;
      const active = current.current;
      if (reason === 'io server disconnect' || reason === 'io client disconnect') {
        finish();
      } else if (active?.mode === 'video' && ticket.current?.id === active.id && active.phase !== 'calling') {
        closePeer();
        update({ ...active, remote: undefined, peerRecording: false, phase: 'reconnecting' });
        connectionTimer.current = setTimeout(() => {
          finish();
          notify('The video call could not reconnect.');
        }, 45000);
      } else if (active) {
        finish();
      }
    };
    const recording = ({ id, active }: { id: string; active: boolean }) => {
      const call = current.current;
      if (call?.id === id && call.mode === 'video') update({ ...call, peerRecording: active });
    };
    socket.on('room:ready', roomReady);
    socket.on('call:incoming', incoming);
    socket.on('call:accepted', accepted);
    socket.on('call:signal', signal);
    socket.on('call:ended', ended);
    socket.on('call:reconnecting', reconnecting);
    socket.on('call:restore', restore);
    socket.on('call:restart', restart);
    socket.on('call:recording', recording);
    socket.on('disconnect', disconnected);
    if (socket.connected) socket.emit('room:status');
    return () => {
      socket.off('room:ready', roomReady);
      socket.off('call:incoming', incoming);
      socket.off('call:accepted', accepted);
      socket.off('call:signal', signal);
      socket.off('call:ended', ended);
      socket.off('call:reconnecting', reconnecting);
      socket.off('call:restore', restore);
      socket.off('call:restart', restart);
      socket.off('call:recording', recording);
      socket.off('disconnect', disconnected);
      if (current.current) finish('ended');
    };
  }, [closePeer, connect, fail, finish, notify, offer, openMedia, remember, socket, update]);

  const start = async (target: { id: string; name: string }, mode: CallMode) => {
    if (!socket?.connected || Boolean(current.current) || ticket.current) return;
    const active: Call = { id: '', name: target.name, mode, phase: 'calling' };
    update(active);
    let pending = active;
    try {
      const local = await openMedia(active);
      if (!local) return;
      pending = { ...active, local };
      update(pending);
      const resumeKey = mode === 'video' ? window.crypto.randomUUID?.() : undefined;
      const result = await request(socket, 'call:start', { target: target.id, mode, resumeKey });
      if (current.current !== pending) {
        if (result.id && socket.connected) socket.emit('call:end', { id: result.id, reason: 'cancelled' });
        return;
      }
      if (!result.id) throw new Error(result.error || 'Could not start the call.');
      if (resumeKey) remember({ id: result.id, key: resumeKey });
      update({ ...pending, id: result.id });
    } catch (error) {
      if (current.current === pending) fail(error);
    }
  };

  const accept = async () => {
    const active = current.current;
    if (!socket || active?.phase !== 'incoming') return;
    const pending: Call = { ...active, phase: 'connecting' };
    update(pending);
    try {
      const local = await openMedia(pending);
      if (!local) return;
      update({ ...pending, local });
      connect();
      const resumeKey = active.mode === 'video' ? window.crypto.randomUUID?.() : undefined;
      if (resumeKey) remember({ id: pending.id, key: resumeKey });
      const result = await request(socket, 'call:accept', { id: pending.id, resumeKey });
      if (current.current?.id !== active.id) return;
      if (result.error) throw new Error(result.error);
      if (!result.resumable) remember(null);
      update({ ...current.current, startedAt: result.startedAt });
    } catch (error) {
      if (current.current?.id === active.id && socket.connected) fail(error);
    }
  };

  const toggle = (type: 'audio' | 'video') => {
    const active = current.current;
    if (!active?.local) return;
    const tracks = active.local.getTracks().filter((track) => track.kind === type);
    if (!tracks.length) return;
    const enabled = !tracks[0].enabled;
    tracks.forEach((track) => { track.enabled = enabled; });
    if (type === 'video' && renderedCamera.current) renderedCamera.current.track.enabled = enabled;
    const settings = type === 'audio' ? { muted: !enabled } : { cameraOff: !enabled };
    if (ticket.current?.id === active.id) remember({ ...ticket.current, ...settings });
    update({ ...active, ...settings });
  };

  const announceRecording = (active: boolean) => {
    const call = current.current;
    if (socket?.connected && call?.id && call.mode === 'video') socket.emit('call:recording', { id: call.id, active });
  };

  const applyCameraEffect = (settings: CameraEffects) => {
    const active = current.current;
    if (active?.phase === 'connected') void effects.apply(active.local?.getVideoTracks()[0], settings);
  };
  const toggleScreenShare = () => {
    if (!effects.pending.current) void screenShare.toggle();
  };

  return { call, start, accept, toggle, screenShare, toggleScreenShare, effects, applyCameraEffect, reactions, announceRecording,
    end: () => finish(call?.phase === 'incoming' ? 'declined' : call?.phase === 'calling' ? 'cancelled' : 'ended') };
}
