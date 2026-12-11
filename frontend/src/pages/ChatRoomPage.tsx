import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, AudioLines, Bell, BellOff, LogOut, MessageCircle, MessageCirclePlus, Phone, Search, Users, Video, X } from 'lucide-react';
import ChatSettings, { getAvatarInitials, useChatAvatar } from '@/components/ChatSettings';
import MessageBubble, { type MessageAction } from '@/components/MessageBubble';
import MessageActionDialog from '@/components/MessageActionDialog';
import MessageInput, { type MessageInputHandle } from '@/components/MessageInput';
import CallPanel from '@/components/CallPanel';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/components/Toast';
import { mergeMessages, useChatSocket, type RoomMember } from '@/hooks/useChatSocket';
import { useRoomCall, type CallMode } from '@/hooks/useRoomCall';
import { changeMessage, getRoomMessages, uploadFile } from '@/api/rooms';
import { useMessageOwnership } from '@/hooks/useMessageOwnership';
import { useRoomNotifications } from '@/hooks/useRoomNotifications';
import client, { extractErrorMessage } from '@/api/client';
import { readOwnerToken } from '@/api/phoneRooms';
import type { ChatMention, ChatMessage } from '@/types';
import './mentions.css';
import './replies.css';

const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const deletedNoticeLifetime = 60 * 60 * 1000;
const sameDay = (first: ChatMessage, second?: ChatMessage) =>
  second && new Date(first.created_at).toDateString() === new Date(second.created_at).toDateString();

function roomParticipants(members: RoomMember[], socketId?: string) {
  const people = new Map<string, RoomMember>();
  for (const member of members) {
    const key = member.presenceId ?? (member.id || member.name);
    const current = people.get(key);
    if (!current || current.id !== socketId) people.set(key, member);
  }
  return [...people.values()];
}

function useVisibleMessages(messages: ChatMessage[]) {
  const [, refresh] = useState(0);
  const now = Date.now();
  let nextExpiry = Number.POSITIVE_INFINITY;
  const visible = messages.filter(({ deleted_at }) => {
    if (!deleted_at) return true;
    const expiresAt = Date.parse(deleted_at) + deletedNoticeLifetime;
    if (!(expiresAt > now)) return false;
    nextExpiry = Math.min(nextExpiry, expiresAt);
    return true;
  });
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(() => refresh((count) => count + 1), Math.max(0, nextExpiry - Date.now()) + 1);
    return () => window.clearTimeout(timer);
  }, [nextExpiry]);
  return visible;
}

type Guest = Extract<ReturnType<typeof useAuth>['session'], { role: 'guest' }>;

export default function ChatRoomPage() {
  const { roomCode } = useParams<{ roomCode: string }>();
  const { session } = useAuth();
  if (session?.role !== 'guest' || session.roomCode !== roomCode?.toUpperCase()) {
    return <main className="chat-empty"><p>Your room session has ended.</p><Link to="/" className="join-submit">Join a room</Link></main>;
  }
  return <Room key={session.token} session={session} />;
}

function Room({ session }: { session: Guest }) {
  const { logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { avatarColor, updateAvatarColor } = useChatAvatar(session.username);
  const [panel, setPanel] = useState(false);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedAction, setSelectedAction] = useState<{ action: MessageAction; message: ChatMessage } | null>(null);
  const [replyId, setReplyId] = useState<string>();
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [reload, setReload] = useState(0);
  const [nearEnd, setNearEnd] = useState(true);
  const nearEndRef = useRef(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageInput = useRef<MessageInputHandle>(null);

  const leave = useCallback(() => { logout(); navigate(session.ownerAccess ? '/my-room' : '/'); }, [logout, navigate, session.ownerAccess]);
  const error = useCallback((reason: unknown) => showToast(extractErrorMessage(reason), 'error'), [showToast]);
  const reportCallError = useCallback((message: string) => showToast(message, 'error'), [showToast]);
  const removed = useCallback((message: string) => { showToast(message, 'error'); leave(); }, [leave, showToast]);
  const chat = useChatSocket({ token: session.token, onRoomClosed: removed });
  const { messages, setMessages, connected, members, socket, features } = chat;
  const originals = new Map(messages.map((message) => [String(message.id), message]));
  const replyDraft = replyId ? originals.get(replyId) : undefined;
  const onlineSenders = new Set(members.flatMap(({ id, presenceId }) => presenceId ? [presenceId, id] : [id]).filter(Boolean));
  const displayMessages = useVisibleMessages(messages);
  const isOwnMessage = useMessageOwnership(session.roomId, session.username, socket?.id, members);
  const calls = useRoomCall(socket, session.roomId, reportCallError);
  const peerRecording = calls.call?.peerRecording;
  const alerts = useRoomNotifications(socket, session.roomId, session.roomCode, session.token);
  const leaveWithCleanup = () => { calls.end(); void alerts.disable().catch(() => {}); leave(); };
  const participants = roomParticipants(members, socket?.id);
  const others = participants.filter((member) => member.id !== socket?.id);
  const ownPresenceId = members.find((member) => member.id === socket?.id)?.presenceId;
  const mentionMembers = features.mentions && connected
    ? others.filter((member) => member.presenceId && member.presenceId !== ownPresenceId)
    : [];
  const mentionByPresence = new Map(mentionMembers.map((member) => [member.presenceId, member]));
  const canCall = features.calls && connected && !calls.call && others.some(({ id }) => Boolean(id));

  async function sendText(content: string, mentions: ChatMention[]) {
    await chat.sendMessage(content, mentions, replyDraft?.id);
    setReplyId((current) => current === replyId ? undefined : current);
  }
  useEffect(() => {
    if (peerRecording) showToast('The other participant is recording this video call.', 'info');
  }, [peerRecording, showToast]);
  const copyMessage = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      showToast('Message copied.', 'success');
    } catch {
      showToast('Could not copy the message.', 'error');
    }
  };

  useEffect(() => {
    let cancelled = false;
    setHistoryError(false);
    void getRoomMessages(session.roomId, false).then((history) => {
      if (!cancelled) setMessages((current) => mergeMessages(history, current));
    }).catch(() => {
      if (!cancelled) setHistoryError(true);
    }).finally(() => { if (!cancelled) setHistoryLoaded(true); });
    return () => { cancelled = true; };
  }, [connected, reload, session.roomId, setMessages]);

  useEffect(() => {
    const list = scrollRef.current;
    if (list && nearEndRef.current && !query) list.scrollTop = list.scrollHeight;
  }, [messages, query, chat.typingUsers]);

  useEffect(() => {
    const list = scrollRef.current;
    if (!list || query) return undefined;
    const keepLatestVisible = new ResizeObserver(() => {
      if (nearEndRef.current) list.scrollTop = list.scrollHeight;
    });
    keepLatestVisible.observe(list);
    return () => keepLatestVisible.disconnect();
  }, [query]);

  const startCall = (mode: CallMode) => {
    const eligible = others.filter(({ id }) => Boolean(id));
    if (eligible.length === 1) void calls.start(eligible[0], mode);
    else setPanel(true);
  };
  const visible = query.trim() ? displayMessages.filter((message) => !message.deleted_at && message.message_type !== 'system' &&
    [message.content, message.sender_name, message.file_name].some((value) => value?.toLowerCase().includes(query.trim().toLowerCase()))) : displayMessages;
  const typingUsers = chat.typingUsers;
  const file = async (selection: File) => {
    const message = await uploadFile(session.roomId, selection, socket?.id);
    setMessages((current) => mergeMessages(current, [message]));
  };
  const voice = async (audio: Blob) => {
    if (!socket?.connected || !socket.id) throw new Error('Reconnect before sending your recording.');
    const form = new FormData();
    form.set('socketId', socket.id);
    form.set('audio', audio, 'voice-message');
    const response = await client.post<{ data: ChatMessage }>(`/guest/rooms/${session.roomId}/voice`, form);
    setMessages((current) => mergeMessages(current, [response.data.data]));
  };

  return (
    <div className="room-page">
      <main className="room-main">
        <header className="room-header">
          <div className="room-title"><span className="room-hash"><MessageCircle size={22} /></span><div><h1>{session.roomName}</h1>
            <p><span className={connected ? 'online-dot' : 'online-dot offline'} />{connected ? `${participants.length} online` : 'Connecting…'}</p></div></div>
          <div className="room-tools">
            <button className="chat-icon" aria-label="Search messages" title="Search messages" aria-expanded={search} onClick={() => {
              setSearch(!search); setQuery('');
            }}><Search size={19} /></button>
            <button className="chat-icon" disabled={!canCall} aria-label="Start audio call" title="Start audio call" onClick={() => startCall('audio')}><Phone size={19} /></button>
            <button className="chat-icon" disabled={!canCall} aria-label="Start video call" title="Start video call" onClick={() => startCall('video')}><Video size={21} /></button>
            <button className="chat-icon people-toggle" aria-label="Participants" title="Participants" aria-expanded={panel} onClick={() => setPanel(!panel)}><Users size={19} /></button>
            <ChatSettings displayName={chat.displayName ?? session.displayName ?? session.username}
              renameAvailable={connected && Boolean(features.profileNames)}
              renameProfile={async (name) => { await chat.renameProfile(name); showToast('Display name updated.', 'success'); }}
              avatarColor={avatarColor} updateAvatarColor={updateAvatarColor}>
              {alerts.supported && (
                <button type="button" className="chat-setting-toggle" aria-pressed={Boolean(alerts.mode)}
                  disabled={alerts.working} onClick={() => void alerts.toggle().catch(error)}>
                  {alerts.mode ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}
                  Room notifications <span>{alerts.mode === 'open' ? 'On while open' : alerts.mode ? 'On' : 'Off'}</span>
                </button>
              )}
              {alerts.mode && (
                <button type="button" className="chat-setting-toggle" disabled={alerts.working}
                  onClick={() => void alerts.test().catch(error)}>
                  <Bell size={18} aria-hidden="true" /> Send a test notification
                </button>
              )}
              {readOwnerToken() && <button type="button" className="chat-setting-toggle" onClick={() => navigate('/my-room')}>
                <MessageCirclePlus size={18} aria-hidden="true" /> My room
              </button>}
              <button type="button" className="chat-setting-toggle chat-settings-leave" onClick={leaveWithCleanup}>
                <LogOut size={18} aria-hidden="true" /> Leave room
              </button>
            </ChatSettings>
          </div>
        </header>
        {search && (
          <div className="room-search"><Search size={17} /><input value={query} autoFocus onChange={(event) => setQuery(event.target.value)} placeholder="Find a message or person" aria-label="Find messages" />
            <button className="chat-icon" aria-label="Close search" onClick={() => { setSearch(false); setQuery(''); }}><X size={17} /></button></div>
        )}
        <div className="thread-shell">
          <div className="thread-viewport">
            <div ref={scrollRef} className="chat-thread" onScroll={(event) => {
              const element = event.currentTarget;
              const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
              nearEndRef.current = atBottom;
              setNearEnd(atBottom);
            }} role="log" aria-label="Room messages" tabIndex={0}>
              {historyError && <div className="thread-notice" role="status">Message history couldn’t load. <button onClick={() => setReload(reload + 1)}>Retry</button></div>}
              {!historyLoaded && <div className="thread-notice">Loading messages…</div>}
              {historyLoaded && !visible.some((message) => message.message_type !== 'system') && <div className="chat-empty">
                <span className="room-hash">{query ? <Search size={24} /> : <MessageCircle size={25} />}</span>
                <h2>{query ? 'No matching messages' : 'Start the conversation'}</h2>
                <p>{query ? 'Try another name or phrase.' : 'Send a message or a voice note to say hello.'}</p>
              </div>}
              {visible.map((message, index) => {
                const previous = visible[index - 1];
                const grouped = Boolean(sameDay(message, previous) && previous.sender_name === message.sender_name &&
                  previous.socket_id === message.socket_id && previous.message_type !== 'system' &&
                  Date.parse(message.created_at) - Date.parse(previous.created_at) < 120000);
                const own = message.owned ?? isOwnMessage(message.sender_name, message.socket_id);
                const canChange = connected && features.messageActions && message.owned;
                const sender = !own && message.sender_presence_id ? mentionByPresence.get(message.sender_presence_id) : undefined;
                const originalId = message.reply_to_id == null ? undefined : String(message.reply_to_id);
                const original = originalId ? originals.get(originalId) : undefined;
                return <Fragment key={message.id}>
                  {!sameDay(message, previous) && <div className="thread-date">{day.format(new Date(message.created_at))}</div>}
                  <MessageBubble message={message} own={own} grouped={grouped} roomId={session.roomId}
                    senderOnline={connected && onlineSenders.has(message.sender_presence_id ?? message.socket_id ?? '')}
                    privateAttachments={features.attachments} recipientId={ownPresenceId} reply={original ?? message.reply}
                    onOpenReply={original && !original.deleted_at && !search ? () => {
                      document.getElementById(`room-message-${original.id}`)?.scrollIntoView({ block: 'center' });
                    } : undefined}
                    onReply={connected && features.replies && !message.deleted_at ? () => {
                      setReplyId(String(message.id));
                      messageInput.current?.focus();
                    } : undefined}
                    onMention={sender ? () => messageInput.current?.mention(sender) : undefined}
                    onCopy={message.message_type === 'text' && navigator.clipboard
                      ? () => void copyMessage(message.content) : undefined}
                    onAction={canChange ? (action) => setSelectedAction({ action, message }) : undefined} />
                </Fragment>;
              })}
            </div>
            {!nearEnd && !search && <button className="chat-icon jump-button" aria-label="Scroll to latest messages" onClick={() => {
              scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
            }}><ArrowDown size={17} /></button>}
          </div>
          <CallPanel controller={calls} onRecordingNotice={showToast} />
        </div>
        <div className="room-typing" aria-live="polite">{typingUsers.length > 0 && <><AudioLines size={15} />{typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing…</>}</div>
        <MessageInput ref={messageInput} mentionMembers={mentionMembers} onSend={sendText} onFileSelect={file} onVoice={voice}
          reply={replyDraft} onCancelReply={() => setReplyId(undefined)} voiceEnabled={features.voice}
          onTypingStart={chat.startTyping} onTypingStop={chat.stopTyping} onError={error} disabled={!connected} />
      </main>
      {panel && <button className="room-scrim" type="button" aria-label="Close participants" onClick={() => setPanel(false)} />}
      <aside className="room-people" data-open={panel} aria-label="Room participants">
        <header><div><Users size={18} /><h2>Participants</h2></div><span className="people-count">{participants.length}</span><button className="chat-icon people-close" onClick={() => setPanel(false)} aria-label="Close participants"><X size={19} /></button></header>
        <div className="participant-list">{participants.map((member, index) => {
          const self = member.id ? member.id === socket?.id : member.name === session.username;
          return <div className="participant" key={member.id || index}>
            <div className="avatar" data-avatar-color={self ? avatarColor : undefined} aria-hidden="true">{getAvatarInitials(member.name)}</div>
            <div className="participant-label"><strong>{member.name}{self ? ' (you)' : ''}</strong><small><span className="online-dot" /> Online</small></div>
            {!self && features.calls && <div className="participant-actions">
              <button className="chat-icon" aria-label={`Audio call ${member.name}`} disabled={Boolean(calls.call)} onClick={() => { setPanel(false); void calls.start(member, 'audio'); }}><Phone size={15} /></button>
              <button className="chat-icon" aria-label={`Video call ${member.name}`} disabled={Boolean(calls.call)} onClick={() => { setPanel(false); void calls.start(member, 'video'); }}><Video size={17} /></button>
            </div>}
          </div>;
        })}</div>
      </aside>
      {selectedAction && (
        <MessageActionDialog {...selectedAction} onClose={() => setSelectedAction(null)} onSave={async (content) => {
          const message = await changeMessage(session.roomId, selectedAction.message.id, content);
          setMessages((current) => mergeMessages(current, [message]));
        }} />
      )}
    </div>
  );
}
