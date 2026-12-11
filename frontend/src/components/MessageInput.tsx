import { useEffect, useId, useImperativeHandle, useRef, useState, forwardRef, Suspense, lazy } from 'react';
import { AudioLines, Camera, ImagePlus, Mic, Paperclip, Plus, Send, Smile, Square, Trash2, X } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useMentionDraft } from '@/hooks/useMentionDraft';
import type { RoomMember } from '@/hooks/useChatSocket';
import type { ChatMention, ReplyMessage } from '@/types';
import ChatCamera from './ChatCamera';
import ReplyQuote from './ReplyQuote';

const EmojiPicker = lazy(() => import('emoji-picker-react'));
const quickEmojis = [
  { symbol: '😀', label: 'Grinning face' },
  { symbol: '❤️', label: 'Red heart' },
  { symbol: '👍', label: 'Thumbs up' },
  { symbol: '😂', label: 'Laughing face' },
  { symbol: '👋', label: 'Waving hand' },
  { symbol: '🎉', label: 'Party popper' },
];
const voiceLimit = 90;
const voiceFormats = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const photoTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const attachmentLimit = 20 * 1024 * 1024;

interface Props {
  onSend: (content: string, mentions: ChatMention[]) => Promise<void>;
  mentionMembers: RoomMember[];
  reply?: ReplyMessage;
  onCancelReply: () => void;
  onFileSelect: (file: File) => Promise<void>;
  onVoice: (audio: Blob) => Promise<void>;
  onTypingStart: () => void;
  onTypingStop: () => void;
  onError: (error: unknown) => void;
  disabled: boolean;
  voiceEnabled: boolean;
}

type Recording = { recorder: MediaRecorder; stream: MediaStream; timer: number; discard: boolean };

export type MessageInputHandle = { mention: (member: RoomMember) => void; focus: () => void };

const MessageInput = forwardRef<MessageInputHandle, Props>(function MessageInput({
  onSend, mentionMembers, reply, onCancelReply, onFileSelect, onVoice, onTypingStart, onTypingStop, onError, disabled, voiceEnabled,
}, ref) {
  const draft = useMentionDraft(mentionMembers);
  const { value, options, activeIndex } = draft;
  const mentionListId = useId();
  const mentionList = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttachments, setShowAttachments] = useState(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [audio, setAudio] = useState<Blob>();
  const [preview, setPreview] = useState('');
  const [photo, setPhoto] = useState<File>();
  const [photoPreview, setPhotoPreview] = useState('');
  const [showCamera, setShowCamera] = useState(false);
  const { isDark } = useTheme();
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const attachmentsRef = useRef<HTMLDivElement>(null);
  const attachmentToggleRef = useRef<HTMLButtonElement>(null);
  const recording = useRef<Recording>();
  const mounted = useRef(false);
  const typing = useRef<number>();

  const trackTyping = () => {
    onTypingStart();
    clearTimeout(typing.current);
    typing.current = window.setTimeout(onTypingStop, 1500);
  };

  function insertMention(member: RoomMember, start?: number) {
    const field = textRef.current;
    if (!field || disabled || pending) return;
    const caret = draft.insert(member, start ?? field.selectionStart, field.selectionEnd, start === undefined);
    if (caret === undefined) return;
    trackTyping();
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(caret, caret);
    });
  }

  useImperativeHandle(ref, () => ({ mention: insertMention, focus: () => textRef.current?.focus() }));

  useEffect(() => {
    mentionList.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(typing.current);
      const active = recording.current;
      if (!active) return;
      active.discard = true;
      window.clearInterval(active.timer);
      if (active.recorder.state !== 'inactive') active.recorder.stop();
      active.stream.getTracks().forEach((track) => track.stop());
      recording.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (!audio) { setPreview(''); return; }
    const url = URL.createObjectURL(audio);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [audio]);

  useEffect(() => {
    if (!photo) { setPhotoPreview(''); return; }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!pickerRef.current?.contains(event.target as Node)) setShowEmoji(false);
      if (!attachmentsRef.current?.contains(event.target as Node)) setShowAttachments(false);
    };
    if (showEmoji || showAttachments) document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [showEmoji, showAttachments]);

  const insertEmoji = (emoji: string) => {
    const field = textRef.current;
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? start;
    const draft = value.slice(0, start) + emoji + value.slice(end);
    if (draft.length > 4000) return;
    updateMessage(draft);
    setShowEmoji(false);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  function updateMessage(content: string, position: number | null = null) {
    draft.update(content, position);
    trackTyping();
  }

  const perform = async (task: () => Promise<void>) => {
    setPending(true);
    try { await task(); } catch (error) { onError(error); }
    finally { setPending(false); }
  };

  const selectAttachment = (file?: File) => {
    if (!file || disabled || pending || starting) return;
    if (file.size > attachmentLimit) {
      onError(new Error('Choose a file smaller than 20 MB.'));
      return;
    }
    if (file.type.startsWith('image/')) {
      if (!photoTypes.includes(file.type)) {
        onError(new Error('Use a JPG, PNG, GIF, or WebP photo.'));
        return;
      }
      setShowEmoji(false);
      setPhoto(file);
      onTypingStop();
      return;
    }
    void perform(() => onFileSelect(file));
  };

  const send = () => {
    if (pending || disabled || !value.trim()) return;
    const sentText = value;
    const { content, mentions } = draft.outgoing();
    void perform(async () => {
      await onSend(content, mentions);
      draft.clear(sentText);
      onTypingStop();
    });
  };

  const stop = (discard = false) => {
    const active = recording.current;
    if (!active) return;
    active.discard = discard;
    if (active.recorder.state !== 'inactive') active.recorder.stop();
  };

  const record = async () => {
    setStarting(true);
    let stream: MediaStream | undefined;
    try {
      const format = typeof MediaRecorder !== 'undefined' && voiceFormats.find((type) => MediaRecorder.isTypeSupported(type));
      if (!format || !navigator.mediaDevices?.getUserMedia) throw new Error('Voice messages are unavailable in this browser.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      const recorder = new MediaRecorder(stream, { mimeType: format, audioBitsPerSecond: 48000 });
      const chunks: Blob[] = [];
      const started = Date.now();
      const active = { recorder, stream, timer: 0, discard: false };
      recorder.ondataavailable = ({ data }) => { if (data.size > 0) chunks.push(data); };
      recorder.onstop = () => {
        clearInterval(active.timer);
        active.stream.getTracks().forEach((track) => track.stop());
        if (recording.current === active) recording.current = undefined;
        if (!mounted.current) return;
        setSeconds(null);
        const note = new Blob(chunks, { type: recorder.mimeType.split(';')[0] });
        if (!active.discard && note.size) setAudio(note);
      };
      recorder.onerror = () => {
        active.discard = true;
        onError(new Error('The recording stopped unexpectedly.'));
      };
      recorder.start();
      active.timer = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setSeconds(elapsed);
        if (elapsed >= voiceLimit) stop();
      }, 250);
      recording.current = active;
      setSeconds(0);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      onError(error instanceof DOMException && error.name === 'NotAllowedError'
        ? new Error('Allow microphone access to record a voice message.') : error);
    } finally {
      if (mounted.current) setStarting(false);
    }
  };

  return (
    <div className="composer">
      {reply && !photo && seconds === null && !audio && (
        <div className="composer-reply" aria-label="Replying to a message">
          <ReplyQuote original={reply} />
          <button type="button" className="chat-icon" aria-label="Cancel reply" onClick={() => {
            onCancelReply();
            textRef.current?.focus();
          }}><X size={18} /></button>
        </div>
      )}
      <input ref={fileRef} type="file" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        selectAttachment(file);
      }} accept={`${photoTypes.join(',')},application/pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip,video/mp4,video/webm,audio/mpeg,audio/ogg,audio/wav`} />
      <input ref={photoRef} type="file" hidden accept={photoTypes.join(',')} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        selectAttachment(file);
      }} />
      {photo ? (
        <div className="composer-row photo-composer" aria-label="Photo preview">
          {photoPreview && <img src={photoPreview} alt="Photo to send" />}
          <div className="photo-selection">
            <strong title={photo.name}>{photo.name}</strong>
            <small>{pending ? 'Uploading…' : 'Photo ready to send'}</small>
          </div>
          <button type="button" className="chat-icon" aria-label="Remove selected photo" title="Remove photo"
            disabled={pending} onClick={() => { setPhoto(undefined); requestAnimationFrame(() => textRef.current?.focus()); }}>
            <X size={20} />
          </button>
          <button type="button" className="chat-send" aria-label="Send photo" title="Send photo" disabled={disabled || pending}
            onClick={() => void perform(async () => {
              await onFileSelect(photo);
              setPhoto(undefined);
              requestAnimationFrame(() => textRef.current?.focus());
            })}><Send size={18} /></button>
        </div>
      ) : seconds !== null || audio ? (
        <div className="composer-row voice-composer">
          <AudioLines size={22} aria-hidden="true" />
          {seconds !== null ? <span role="status">Recording {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span> :
            <audio src={preview || undefined} controls aria-label="Recording preview" />}
          <button className="chat-icon" aria-label="Discard recording" disabled={pending} onClick={() => { stop(true); setAudio(undefined); }}><Trash2 size={19} /></button>
          {seconds !== null ?
            <button className="chat-send" aria-label="Stop recording" onClick={() => stop()}><Square size={17} fill="currentColor" /></button> :
            <button className="chat-send" aria-label="Send voice message" disabled={disabled || pending} onClick={() => {
              if (audio) void perform(async () => { await onVoice(audio); setAudio(undefined); });
            }}><Send size={18} /></button>}
        </div>
      ) : (
        <div className="composer-row message-composer">
          {!pending && options.length > 0 && (
            <div id={mentionListId} ref={mentionList} className="composer-mention-list" role="listbox" aria-label="Mention a room member">
              {options.map((member, index) => (
                <button key={member.presenceId} type="button" role="option" id={`${mentionListId}-${index}`}
                  tabIndex={-1} aria-selected={index === activeIndex} onPointerDown={(event) => event.preventDefault()}
                  onClick={() => insertMention(member, draft.start)}>
                  <span aria-hidden="true">@</span>{member.name}
                </button>
              ))}
            </div>
          )}
          <div className="attachment-control" ref={attachmentsRef} onKeyDown={(event) => {
            if (event.key === 'Escape' && showAttachments) {
              setShowAttachments(false);
              attachmentToggleRef.current?.focus();
            }
          }}>
            <button type="button" className="chat-icon attachment-toggle" ref={attachmentToggleRef} aria-label="Add attachment"
              aria-expanded={showAttachments} aria-controls="composer-attachments" disabled={disabled || pending || starting}
              onClick={() => { setShowEmoji(false); setShowAttachments(!showAttachments); }}><Plus size={22} /></button>
            <div id="composer-attachments" className="attachment-actions" data-open={showAttachments}>
              <button className="chat-icon" aria-label="Attach a file" title="Attach a file" disabled={disabled || pending}
                onClick={() => { setShowAttachments(false); fileRef.current?.click(); }}><Paperclip size={19} /><span>File</span></button>
              <button className="chat-icon" aria-label="Add a photo" title="Add a photo" disabled={disabled || pending || starting}
                onClick={() => { setShowAttachments(false); photoRef.current?.click(); }}><ImagePlus size={19} /><span>Photo</span></button>
              <button type="button" className="chat-icon" aria-haspopup="dialog" aria-label="Open camera" title="Open camera"
                disabled={disabled || pending || starting || !navigator.mediaDevices?.getUserMedia}
                onClick={() => { setShowAttachments(false); setShowCamera(true); }}><Camera size={19} /><span>Camera</span></button>
            </div>
          </div>
          <textarea ref={textRef} rows={1} maxLength={4000} value={value} placeholder={disabled ? 'Connecting…' : 'Message'} aria-label="Message" enterKeyHint="send"
            aria-autocomplete={mentionMembers.length ? 'list' : undefined}
            aria-controls={!pending && options.length ? mentionListId : undefined}
            aria-activedescendant={!pending && options.length ? `${mentionListId}-${activeIndex}` : undefined}
            onPaste={(event) => {
              const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith('image/')) ??
                Array.from(event.clipboardData.items).find((item) => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
              if (image && !disabled && !pending && !starting) {
                event.preventDefault();
                selectAttachment(image);
              }
            }}
            onChange={(event) => {
              updateMessage(event.currentTarget.value, event.currentTarget.selectionStart);
            }}
            onSelect={(event) => {
              const { selectionStart, selectionEnd } = event.currentTarget;
              draft.moveCaret(selectionStart === selectionEnd ? selectionStart : null);
            }}
            onBlur={() => draft.moveCaret(null)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (!pending && options.length > 0) {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  draft.moveOption(event.key === 'ArrowDown' ? 1 : -1);
                  return;
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  draft.moveCaret(null);
                  return;
                }
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  insertMention(options[activeIndex], draft.start);
                  return;
                }
              }
              if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); }
            }} />
          <div className="emoji-control" ref={pickerRef}>
            <button className="chat-icon" aria-label="Choose an emoji" aria-expanded={showEmoji}
              onClick={() => { setShowAttachments(false); setShowEmoji(!showEmoji); }}><Smile size={19} /></button>
            {showEmoji && (
              <div className="emoji-popover">
                <div className="emoji-shortcuts" role="group" aria-label="Quick emojis">
                  {quickEmojis.map(({ symbol, label }) => (
                    <button key={label} type="button" aria-label={label} onClick={() => insertEmoji(symbol)}>{symbol}</button>
                  ))}
                </div>
                <Suspense fallback={<p>Loading emoji…</p>}>
                  <EmojiPicker height="min(320px, 52dvh)" width="min(310px, calc(100vw - 30px))"
                    theme={(isDark ? 'dark' : 'light') as never} onEmojiClick={({ emoji }) => insertEmoji(emoji)} />
                </Suspense>
              </div>
            )}
          </div>
          <button className="chat-icon composer-mic" data-show-voice={voiceEnabled && !value.trim() && !pending} aria-label="Record voice message"
            title={voiceEnabled ? 'Record voice message' : 'Voice messages unavailable'}
            disabled={!voiceEnabled || disabled || starting || pending} onClick={() => void record()}><Mic size={19} /></button>
          <button className="chat-send composer-send" data-show-voice={voiceEnabled && !value.trim() && !pending}
            aria-label="Send message" disabled={disabled || pending || !value.trim()}
            onPointerDown={(event) => { if (document.activeElement === textRef.current) event.preventDefault(); }}
            onClick={send}><Send size={18} /></button>
        </div>
      )}
      <small className="composer-help" data-idle={!pending && !photo}>{pending ? 'Sending…' : photo ? 'Only room members can see your photo.' : 'Enter to send · Paste a photo to attach it'}{!pending && !photo && mentionMembers.length > 0 && ' · Type @ to mention'}</small>
      {showCamera && <ChatCamera onClose={() => setShowCamera(false)} sendPhoto={onFileSelect} disabled={disabled} />}
    </div>
  );
});

export default MessageInput;
