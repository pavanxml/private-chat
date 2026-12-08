import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { useScreenShare } from './useScreenShare';

export type CallMode = 'audio' | 'video';
type Phase = 'incoming' | 'calling' | 'connecting' | 'connected';
type Invite = { id: string; name: string; mode: CallMode };
type Signal = { id: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

type Call = Invite & {
  phase: Phase;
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
};

function request(socket: Socket, event: string, data: object) {
  return socket.timeout(5000).emitWithAck(event, data) as Promise<{ id?: string; error?: string }>;
}

export function useRoomCall(socket: Socket | null, iceServers: RTCIceServer[], notify: (message: string) => void) {
  const [call, setCall] = useState<Call | null>(null);
  const current = useRef<Call | null>(null);
  const peer = useRef<RTCPeerConnection | null>(null);
  const screenShare = useScreenShare(peer, notify);
  const clearScreenShare = screenShare.clear;
  const candidates = useRef<RTCIceCandidateInit[]>([]);
  const connectionTimer = useRef<ReturnType<typeof setTimeout>>();
  const update = useCallback((next: Call | null) => {
    current.current = next;
    setCall(next);
  }, []);

  const finish = useCallback((reason?: string) => {
    const active = current.current;
    if (reason && active?.id && socket?.connected) socket.emit('call:end', { id: active.id, reason });
    clearTimeout(connectionTimer.current);
    const connection = peer.current;
    peer.current = null;
    clearScreenShare();
    connection?.close();
    active?.local?.getTracks().forEach((track) => track.stop());
    candidates.current = [];
    update(null);
  }, [clearScreenShare, socket, update]);

  const fail = useCallback((error: unknown) => {
    if (!current.current) return;
    finish('unavailable');
    const denied = error instanceof DOMException && error.name === 'NotAllowedError';
    notify(denied ? 'Allow microphone or camera access to make a call.' :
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
    return stream;
  }, []);

  const connect = useCallback(async (makeOffer: boolean) => {
    const active = current.current;
    if (!socket || !active?.local || peer.current) return;
    const connection = new RTCPeerConnection({
      iceServers: iceServers.length ? iceServers : [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    peer.current = connection;
    update({ ...active, phase: 'connecting' });
    connectionTimer.current = setTimeout(() => fail(new Error('The connection timed out. Try again from a different network.')), 20000);
    connection.onicecandidate = ({ candidate }) => {
      if (candidate && socket.connected) socket.emit('call:signal', { id: active.id, candidate: candidate.toJSON() });
    };
    connection.ontrack = ({ streams }) => {
      if (current.current?.id === active.id) update({ ...current.current, remote: streams[0] });
    };
    connection.onconnectionstatechange = () => {
      const latest = current.current;
      if (peer.current !== connection || latest?.id !== active.id) return;
      if (connection.connectionState === 'connected') {
        clearTimeout(connectionTimer.current);
        update({ ...latest, phase: 'connected' });
      }
      if (connection.connectionState === 'disconnected') {
        clearTimeout(connectionTimer.current);
        connectionTimer.current = setTimeout(() => fail(new Error('The call lost its connection.')), 15000);
      }
      if (connection.connectionState === 'failed') fail(new Error('The network could not connect this call.'));
    };
    for (const track of active.local.getTracks()) connection.addTrack(track, active.local);
    if (makeOffer) {
      await connection.setLocalDescription(await connection.createOffer());
      if (peer.current === connection) socket.emit('call:signal', { id: active.id, description: connection.localDescription });
    }
  }, [fail, iceServers, socket, update]);

  useEffect(() => {
    if (!socket) return;
    const incoming = (invite: Invite) => {
      if (current.current) {
        socket.emit('call:end', { id: invite.id, reason: 'declined' });
        return;
      }
      update({ ...invite, phase: 'incoming' });
    };
    const accepted = ({ id }: { id: string }) => {
      if (current.current?.id === id) void connect(true).catch((error) => {
        if (current.current?.id === id) fail(error);
      });
    };
    let queue = Promise.resolve();
    const signal = ({ id, description, candidate }: Signal) => {
      queue = queue.then(async () => {
        if (current.current?.id !== id) return;
        const connection = peer.current;
        if (!connection?.remoteDescription && candidate) {
          candidates.current.push(candidate);
          return;
        }
        if (!connection) return;
        if (candidate) await connection.addIceCandidate(candidate);
        if (!description) return;
        await connection.setRemoteDescription(description);
        for (const item of candidates.current.splice(0)) await connection.addIceCandidate(item);
        if (description.type === 'offer') {
          await connection.setLocalDescription(await connection.createAnswer());
          if (peer.current === connection) socket.emit('call:signal', { id, description: connection.localDescription });
        }
      }).catch((error) => {
        if (current.current?.id === id) fail(error);
      });
    };
    const ended = ({ id, reason }: { id: string; reason: string }) => {
      if (current.current?.id !== id) return;
      finish();
      if (endMessages[reason]) notify(endMessages[reason]);
    };
    const disconnected = () => finish();
    const recording = ({ id, active }: { id: string; active: boolean }) => {
      const call = current.current;
      if (call?.id === id && call.mode === 'video') update({ ...call, peerRecording: active });
    };
    socket.on('call:incoming', incoming);
    socket.on('call:accepted', accepted);
    socket.on('call:signal', signal);
    socket.on('call:ended', ended);
    socket.on('call:recording', recording);
    socket.on('disconnect', disconnected);
    return () => {
      socket.off('call:incoming', incoming);
      socket.off('call:accepted', accepted);
      socket.off('call:signal', signal);
      socket.off('call:ended', ended);
      socket.off('call:recording', recording);
      socket.off('disconnect', disconnected);
      finish('ended');
    };
  }, [connect, fail, finish, notify, socket, update]);

  const start = async (target: { id: string; name: string }, mode: CallMode) => {
    if (!socket?.connected || Boolean(current.current)) return;
    const active: Call = { id: '', name: target.name, mode, phase: 'calling' };
    update(active);
    let pending = active;
    try {
      const local = await openMedia(active);
      if (!local) return;
      pending = { ...active, local };
      update(pending);
      const result = await request(socket, 'call:start', { target: target.id, mode });
      if (current.current !== pending) {
        if (result.id) socket.emit('call:end', { id: result.id, reason: 'cancelled' });
        return;
      }
      if (!result.id) throw new Error(result.error || 'Could not start the call.');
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
      await connect(false);
      const result = await request(socket, 'call:accept', { id: pending.id });
      if (result.error) throw new Error(result.error);
    } catch (error) {
      if (current.current?.id === active.id) fail(error);
    }
  };

  const toggle = (type: 'audio' | 'video') => {
    const active = current.current;
    if (!active?.local) return;
    const tracks = active.local.getTracks().filter((track) => track.kind === type);
    if (!tracks.length) return;
    const enabled = !tracks[0].enabled;
    tracks.forEach((track) => { track.enabled = enabled; });
    update({ ...active, ...(type === 'audio' ? { muted: !enabled } : { cameraOff: !enabled }) });
  };

  const announceRecording = (active: boolean) => {
    const call = current.current;
    if (socket?.connected && call?.id && call.mode === 'video') socket.emit('call:recording', { id: call.id, active });
  };

  return { call, start, accept, toggle, screenShare, announceRecording,
    end: () => finish(call?.phase === 'incoming' ? 'declined' : call?.phase === 'calling' ? 'cancelled' : 'ended') };
}
