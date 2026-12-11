import type { ReplyMessage } from '@/types';

const attachments = { image: 'Photo', file: 'Attachment', voice: 'Voice message' } as const;

export default function ReplyQuote({ original, onOpen }: { original: ReplyMessage; onOpen?: () => void }) {
  const { message_type: type } = original;
  const excerpt = original.deleted_at ? 'Message deleted'
    : type === 'text' || type === 'system' ? original.content.trim().slice(0, 240) : attachments[type];
  const quote = <><strong>{original.sender_name}</strong><span>{excerpt}</span></>;
  return onOpen
    ? <button className="reply-quote" type="button" title="Go to original message" onClick={onOpen}>{quote}</button>
    : <div className="reply-quote">{quote}</div>;
}
