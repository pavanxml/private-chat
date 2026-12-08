import { Check } from 'lucide-react';
import type { ChatMessage } from '@/types';
import VoiceMessage from './VoiceMessage';
import ChatAttachment from './ChatAttachment';

interface Props { message: ChatMessage; own: boolean; grouped: boolean; roomId: number; privateAttachments: boolean }
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const emojiOnly = /^\s*[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3\s]+$/u;

export default function MessageBubble({ message, own, grouped, roomId, privateAttachments }: Props) {
  if (message.message_type === 'system') return <p className="chat-system">{message.content}</p>;
  return (
    <div className={`message-row ${own ? 'message-own' : ''} ${grouped ? 'message-grouped' : ''}`}>
      {!own && (
        <div className="avatar avatar-small" data-hidden={grouped} aria-hidden="true">{message.sender_name.slice(0, 2)}</div>
      )}
      <div className="message-body">
        {!own && !grouped && <div className="message-name">{message.sender_name}</div>}
        <div className={`message-bubble ${message.message_type === 'text' && emojiOnly.test(message.content) ? 'emoji-message' : ''}`}>
          {message.message_type === 'voice' ? <VoiceMessage roomId={roomId} id={message.id} /> :
            (message.message_type === 'image' || message.message_type === 'file') && message.file_url ?
              <ChatAttachment message={message} roomId={roomId} privateAttachments={privateAttachments} /> : <p>{message.content}</p>}
        </div>
        <div className="message-time">
          <time dateTime={message.created_at}>{time.format(new Date(message.created_at))}</time>
          {own && <Check size={13} aria-label="Sent" />}
        </div>
      </div>
    </div>
  );
}
