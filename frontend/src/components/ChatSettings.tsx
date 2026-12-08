import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Check, Moon, Pencil, Settings2, Sun, X } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import Button from '@/components/Button';
import Input from '@/components/Input';
import './chat-settings.css';

const avatarColors = ['Mint', 'Sage', 'Fern', 'Pine'] as const;
type AvatarColor = (typeof avatarColors)[number];

export function getAvatarInitials(name: string) {
  const words = name.trim().split(/\s+/u);
  const initials = words.length > 1
    ? [Array.from(words[0])[0], Array.from(words[words.length - 1])[0]]
    : Array.from(words[0]).slice(0, 2);
  return initials.join('') || '?';
}

export function useChatAvatar(username: string) {
  const key = 'pc_appearance:' + username;
  const [avatarColor, setAvatarColor] = useState<AvatarColor>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as { color?: AvatarColor };
      return saved?.color && avatarColors.includes(saved.color) ? saved.color : 'Mint';
    } catch {
      return 'Mint';
    }
  });

  function updateAvatarColor(color: AvatarColor) {
    setAvatarColor(color);
    try { localStorage.setItem(key, JSON.stringify({ color })); } catch { /* Keep the selection for this session. */ }
  }

  return { avatarColor, updateAvatarColor };
}

interface Props {
  displayName: string;
  renameAvailable: boolean;
  renameProfile: (name: string) => Promise<void>;
  avatarColor: AvatarColor;
  updateAvatarColor: (color: AvatarColor) => void;
  children?: ReactNode;
}

export default function ChatSettings({ displayName, renameAvailable, renameProfile, avatarColor, updateAvatarColor, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { isDark, toggleTheme } = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [renameError, setRenameError] = useState('');
  const renameButtonRef = useRef<HTMLButtonElement>(null);

  function clearRename() {
    setDraft(null);
    setRenameError('');
  }

  function closeEditor() {
    clearRename();
    requestAnimationFrame(() => renameButtonRef.current?.focus());
  }

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draft?.trim();
    if (savingName || !renameAvailable || !name) return;
    setSavingName(true);
    setRenameError('');
    try {
      await renameProfile(name);
      closeEditor();
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : 'Could not save your display name.');
    } finally {
      setSavingName(false);
    }
  }

  return (
    <>
      <button type="button" className="chat-icon" aria-label="Chat settings" title="Chat settings" aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}>
        <Settings2 size={19} aria-hidden="true" />
      </button>
      <dialog className="chat-settings" ref={dialogRef} aria-labelledby="chat-settings-title" onClose={clearRename}>
        <header className="chat-settings-header">
          <h2 id="chat-settings-title">Chat settings</h2>
          <button type="button" className="chat-icon" aria-label="Close settings" onClick={() => dialogRef.current?.close()}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <div className="chat-settings-body">
          <section aria-labelledby="chat-profile-title">
            <h3 id="chat-profile-title">Your profile</h3>
            <div className="chat-setting-profile">
              <span className="avatar" data-avatar-color={avatarColor} aria-hidden="true">{getAvatarInitials(displayName)}</span>
              <div className="chat-profile-name"><strong>{displayName}</strong></div>
              {draft === null && <Button type="button" size="sm" variant="secondary" ref={renameButtonRef}
                disabled={savingName || !renameAvailable} onClick={() => setDraft(displayName)}>
                <Pencil size={14} aria-hidden="true" /> Rename
              </Button>}
            </div>
            {draft !== null && (
              <form className="chat-profile-rename" onSubmit={saveName}>
                <Input label="Display name" id="room-display-name" value={draft} maxLength={64} required autoFocus
                  autoComplete="off" disabled={savingName} aria-invalid={Boolean(renameError)}
                  aria-describedby="room-display-name-hint"
                  onChange={(event) => { setDraft(event.target.value); setRenameError(''); }} />
                <p id="room-display-name-hint">Room members will see this name on new messages.</p>
                {renameError && <p role="alert" className="chat-profile-error">{renameError}</p>}
                <div className="chat-profile-actions">
                  <Button type="button" size="sm" variant="ghost" disabled={savingName} onClick={closeEditor}>Cancel</Button>
                  <Button type="submit" size="sm" isLoading={savingName}
                    disabled={!renameAvailable || !draft.trim() || draft.trim() === displayName}>Save name</Button>
                </div>
              </form>
            )}
            <fieldset className="chat-colors">
              <legend>Avatar color on this device</legend>
              {avatarColors.map((color) => (
                <label key={color}>
                  <input type="radio" name="chat-avatar-color" value={color}
                    checked={color === avatarColor} onChange={() => updateAvatarColor(color)} />
                  <span className="avatar" data-avatar-color={color} aria-hidden="true">
                    {color === avatarColor && <Check size={17} />}
                  </span>
                  <span>{color}</span>
                </label>
              ))}
            </fieldset>
          </section>
          <section aria-labelledby="chat-theme-title">
            <h3 id="chat-theme-title">Appearance</h3>
            <button type="button" className="chat-setting-toggle" aria-pressed={isDark} onClick={toggleTheme}>
              {isDark ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
              Dark mode
              <span>{isDark ? 'On' : 'Off'}</span>
            </button>
          </section>
          {children && <div className="chat-settings-actions">{children}</div>}
        </div>
      </dialog>
    </>
  );
}
