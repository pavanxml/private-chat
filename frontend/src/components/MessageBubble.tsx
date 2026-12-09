import { useId, useRef } from 'react';
import { Check, Copy, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import type { ChatMessage } from '@/types';
import VoiceMessage from './VoiceMessage';
import ChatAttachment from './ChatAttachment';

export type MessageAction = 'edit' | 'delete';
interface Props {
  message: ChatMessage;
  own: boolean;
  grouped: boolean;
  senderOnline: boolean;
  roomId: number;
  privateAttachments: boolean;
  asAdmin?: boolean;
  onAction?: (action: MessageAction) => void;
  onCopy?: () => void;
}
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const emojiOnly = /^\s*[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3\s]+$/u;

function MessageOptions({ own, editable, onCopy, onAction }: {
  own: boolean;
  editable: boolean;
  onCopy?: Props['onCopy'];
  onAction?: Props['onAction'];
}) {
  const menu = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  function openMenu() {
    const dialog = menu.current;
    const button = trigger.current;
    if (!dialog || !button || dialog.open) return;
    const anchor = button.getBoundingClientRect();
    button.focus({ preventScroll: true });
    dialog.showModal();
    const { width, height } = dialog.getBoundingClientRect();
    const left = own ? anchor.right - width : anchor.left;
    const top = anchor.bottom + height + 14 < window.innerHeight ? anchor.bottom + 5 : anchor.top - height - 5;
    dialog.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    dialog.style.top = `${Math.max(8, top)}px`;
  }

  function choose(action?: () => void) {
    menu.current?.close();
    action?.();
  }

  return (
    <div className="message-actions">
      <button ref={trigger} type="button" className="message-options-button" aria-label="Message options"
        title="Message options" aria-haspopup="dialog" aria-controls={menuId} onClick={openMenu}>
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      <dialog ref={menu} id={menuId} className="message-options-menu" aria-label="Message options"
        onClick={(event) => { if (event.target === event.currentTarget) menu.current?.close(); }}>
        {onCopy && <button type="button" onClick={() => choose(onCopy)}><Copy size={16} aria-hidden="true" /> Copy message</button>}
        {onAction && editable && (
          <button type="button" onClick={() => choose(() => onAction('edit'))}><Pencil size={16} aria-hidden="true" /> Edit message</button>
        )}
        {onAction && (
          <button type="button" className="message-option-delete" onClick={() => choose(() => onAction('delete'))}>
            <Trash2 size={16} aria-hidden="true" /> Delete message
          </button>
        )}
      </dialog>
    </div>
  );
}

export default function MessageBubble({ message, own, grouped, senderOnline, roomId, privateAttachments, asAdmin, onAction, onCopy }: Props) {
  if (message.message_type === 'system') return <p className="chat-system">{message.content}</p>;
  return (
    <div className={`message-row ${own ? 'message-own' : ''} ${grouped ? 'message-grouped' : ''}`}>
      {!own && (
        <div className="avatar avatar-small" data-hidden={grouped} aria-hidden="true">{message.sender_name.slice(0, 2)}</div>
      )}
      <div className="message-body">
        {!own && !grouped && <div className="message-name">
          <span>{message.sender_name}</span>
          {senderOnline && <span className="online-dot" role="img" aria-label="Online" title="Online" />}
        </div>}
        <div className="message-content" onPointerUp={(event) => {
          const target = event.target;
          if (event.pointerType !== 'touch' || !(target instanceof Element) || !target.closest('.message-bubble') ||
              target.closest('a, button, audio, video') || window.getSelection()?.toString()) return;
          event.currentTarget.querySelector<HTMLButtonElement>('.message-options-button')?.click();
        }}>
          {(onAction || onCopy) && !message.deleted_at && (
            <MessageOptions own={own} editable={message.message_type === 'text'} onAction={onAction} onCopy={onCopy} />
          )}
          <div className={`message-bubble ${message.deleted_at ? 'message-deleted' : message.message_type === 'text' && emojiOnly.test(message.content) ? 'emoji-message' : ''}`}>
            {message.deleted_at ? <p>Message deleted</p> :
              message.message_type === 'voice' ? <VoiceMessage roomId={roomId} id={message.id} asAdmin={asAdmin} /> :
                (message.message_type === 'image' || message.message_type === 'file') && message.file_url ?
                  <ChatAttachment message={message} roomId={roomId} privateAttachments={privateAttachments} asAdmin={asAdmin} /> : <p>{message.content}</p>}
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
