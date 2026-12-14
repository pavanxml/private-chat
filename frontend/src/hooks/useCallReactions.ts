import { useCallback, useRef, useState } from 'react';
import { isCallEmoji, type CallEmoji } from '@/call-effects/options';

const label = 'private-chat-reactions';
const interval = 350;

export function useCallReactions() {
  const [ready, setReady] = useState(false);
  const [reaction, setReaction] = useState<{ emoji: CallEmoji; id: number; own: boolean }>();
  const active = useRef<{ outgoing: RTCDataChannel; incoming?: RTCDataChannel; lastSent?: number; lastReceived?: number }>();
  const expiry = useRef<number>();
  const sequence = useRef(0);

  const show = useCallback((emoji: CallEmoji, own: boolean) => {
    window.clearTimeout(expiry.current);
    setReaction({ emoji, id: ++sequence.current, own });
    expiry.current = window.setTimeout(() => setReaction(undefined), 2100);
  }, []);

  const clear = useCallback(() => {
    const channels = active.current;
    active.current = undefined;
    channels?.outgoing.close();
    channels?.incoming?.close();
    window.clearTimeout(expiry.current);
    setReaction(undefined);
    setReady(false);
  }, []);

  const attach = useCallback((connection: RTCPeerConnection) => {
    if (typeof connection.createDataChannel !== 'function') return;
    let outgoing: RTCDataChannel;
    try {
      outgoing = connection.createDataChannel(label, { ordered: false, maxRetransmits: 0 });
    } catch {
      return;
    }
    const channels: NonNullable<typeof active.current> = { outgoing };
    active.current = channels;
    const refresh = () => {
      if (active.current === channels) setReady(outgoing.readyState === 'open' && channels.incoming?.readyState === 'open');
    };
    outgoing.onopen = refresh;
    outgoing.onclose = refresh;
    connection.ondatachannel = ({ channel }) => {
      if (active.current !== channels || channel.label !== label || channels.incoming) {
        channel.close();
        return;
      }
      channels.incoming = channel;
      channel.onopen = refresh;
      channel.onclose = refresh;
      channel.onmessage = ({ data }) => {
        const now = performance.now();
        if (active.current !== channels || !isCallEmoji(data) || now - (channels.lastReceived ?? -Infinity) < interval) return;
        channels.lastReceived = now;
        show(data, false);
      };
      refresh();
    };
  }, [show]);

  function send(emoji: CallEmoji) {
    const channels = active.current;
    const now = performance.now();
    if (!channels || channels.outgoing.readyState !== 'open' || channels.incoming?.readyState !== 'open'
        || channels.outgoing.bufferedAmount > 512 || now - (channels.lastSent ?? -Infinity) < interval) return;
    try {
      channels.outgoing.send(emoji);
      channels.lastSent = now;
      show(emoji, true);
    } catch {
      setReady(false);
    }
  }

  return { attach, clear, reaction, ready, send };
}
