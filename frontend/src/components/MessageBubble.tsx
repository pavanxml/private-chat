import { Check, Copy, Pencil, Trash2 } from 'lucide-react';
import type { ChatMessage } from '@/types';
import VoiceMessage from './VoiceMessage';
import ChatAttachment from './ChatAttachment';

export type MessageAction = 'edit' | 'delete';
interface Props {
  message: ChatMessage;
  own: boolean;
  grouped: boolean;
  roomId: number;
  privateAttachments: boolean;
  onAction?: (action: MessageAction) => void;
  onCopy?: () => void;
}
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const emojiOnly = /^\s*[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3\s]+$/u;

export default function MessageBubble({ message, own, grouped, roomId, privateAttachments, onAction, onCopy }: Props) {
  if (message.message_type === 'system') return <p className="chat-system">{message.content}</p>;
  return (
    <div className={`message-row ${own ? 'message-own' : ''} ${grouped ? 'message-grouped' : ''}`}>
      {!own && (
        <div className="avatar avatar-small" data-hidden={grouped} aria-hidden="true">{message.sender_name.slice(0, 2)}</div>
      )}
      <div className="message-body">
        {!own && !grouped && <div className="message-name">{message.sender_name}</div>}
        <div className="message-content">
          {(onAction || onCopy) && !message.deleted_at && (
            <div className="message-actions" role="group" aria-label="Message actions">
              {onCopy && (
                <button type="button" aria-label="Copy message" title="Copy message" onClick={onCopy}><Copy size={16} /></button>
              )}
              {onAction && message.message_type === 'text' && (
                <button type="button" aria-label="Edit message" title="Edit message" onClick={() => onAction('edit')}><Pencil size={16} /></button>
              )}
              {onAction && <button type="button" aria-label="Delete message" title="Delete message" onClick={() => onAction('delete')}><Trash2 size={16} /></button>}
            </div>
          )}
          <div className={`message-bubble ${message.deleted_at ? 'message-deleted' : message.message_type === 'text' && emojiOnly.test(message.content) ? 'emoji-message' : ''}`}>
            {message.deleted_at ? <p>Message deleted</p> :
              message.message_type === 'voice' ? <VoiceMessage roomId={roomId} id={message.id} /> :
                (message.message_type === 'image' || message.message_type === 'file') && message.file_url ?
                  <ChatAttachment message={message} roomId={roomId} privateAttachments={privateAttachments} /> : <p>{message.content}</p>}
          </div>
        </div>
        <div className="message-time">
          {message.edited_at && !message.deleted_at && <span>Edited</span>}
          <time dateTime={message.created_at}>{time.format(new Date(message.created_at))}</time>
          {own && !message.deleted_at && <Check size={13} aria-label="Sent" />}
        </div>
      </div>
    </div>
  );
}
