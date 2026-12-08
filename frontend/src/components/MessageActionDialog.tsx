import { useEffect, useRef, useState, type FormEvent } from 'react';
import { extractErrorMessage } from '@/api/client';
import type { ChatMessage } from '@/types';
import type { MessageAction } from './MessageBubble';

interface Props {
  action: MessageAction;
  message: ChatMessage;
  onSave: (content?: string) => Promise<void>;
  onClose: () => void;
}

export default function MessageActionDialog({ action, message, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(message.content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const editing = action === 'edit';

  useEffect(() => { dialog.current?.showModal(); }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await onSave(editing ? draft.trim() : undefined);
      dialog.current?.close();
    } catch (reason) {
      setError(extractErrorMessage(reason));
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} className="chat-message-dialog" aria-labelledby="message-action-title" onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}>
      <form onSubmit={submit}>
        <h2 id="message-action-title">{editing ? 'Edit message' : 'Delete message?'}</h2>
        {editing ? (
          <textarea aria-label="Message text" rows={4} maxLength={4000} value={draft} autoFocus required
            disabled={saving} onChange={(event) => setDraft(event.target.value)} />
        ) : <p>The message will be removed for everyone in this room.</p>}
        {error && <p className="message-action-error" role="alert">{error}</p>}
        <div className="message-dialog-actions">
          <button type="button" autoFocus={!editing} disabled={saving} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className={editing ? 'message-save' : 'message-delete'}
            disabled={saving || (editing && (!draft.trim() || draft.trim() === message.content))}>
            {saving ? (editing ? 'Saving…' : 'Deleting…') : editing ? 'Save changes' : 'Delete for everyone'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
