import { useRef, useState, type ReactNode } from 'react';
import { Check, Moon, Settings2, Sun, X } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import './chat-settings.css';

const themes = ['Grove', 'Ocean', 'Lilac', 'Sand'] as const;
const avatarColors = ['Mint', 'Blue', 'Violet', 'Rose'] as const;

type ChatTheme = (typeof themes)[number];
export type AvatarColor = (typeof avatarColors)[number];
interface Appearance { theme: ChatTheme; color: AvatarColor }

export function getAvatarInitials(name: string) {
  const words = name.trim().split(/\s+/u);
  const initials = words.length > 1
    ? [Array.from(words[0])[0], Array.from(words[words.length - 1])[0]]
    : Array.from(words[0]).slice(0, 2);
  return initials.join('') || '?';
}

export function useChatAppearance(username: string) {
  const key = 'pc_appearance:' + username;
  const [appearance, setAppearance] = useState<Appearance>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Appearance>;
      return {
        theme: saved?.theme && themes.includes(saved.theme) ? saved.theme : 'Grove',
        color: saved?.color && avatarColors.includes(saved.color) ? saved.color : 'Mint',
      };
    } catch {
      return { theme: 'Grove', color: 'Mint' };
    }
  });

  function update(next: Partial<Appearance>) {
    const updated = { ...appearance, ...next };
    setAppearance(updated);
    try { localStorage.setItem(key, JSON.stringify(updated)); } catch { /* Keep the selection for this session. */ }
  }

  return { appearance, update };
}

interface Props {
  username: string;
  appearance: Appearance;
  update: (appearance: Partial<Appearance>) => void;
  children?: ReactNode;
}

export default function ChatSettings({ username, appearance, update, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { isDark, toggleTheme } = useTheme();

  return (
    <>
      <button type="button" className="chat-icon" aria-label="Chat settings" title="Chat settings" aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}>
        <Settings2 size={19} aria-hidden="true" />
      </button>
      <dialog className="chat-settings" ref={dialogRef} aria-labelledby="chat-settings-title">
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
              <span className="avatar" data-avatar-color={appearance.color} aria-hidden="true">{getAvatarInitials(username)}</span>
              <div><strong>{username}</strong><small>Guest</small></div>
            </div>
            <fieldset className="chat-colors">
              <legend>Avatar color on this device</legend>
              {avatarColors.map((color) => (
                <label key={color}>
                  <input type="radio" name="chat-avatar-color" value={color}
                    checked={color === appearance.color} onChange={() => update({ color })} />
                  <span className="avatar" data-avatar-color={color} aria-hidden="true">
                    {color === appearance.color && <Check size={17} />}
                  </span>
                  <span>{color}</span>
                </label>
              ))}
            </fieldset>
          </section>
          <section aria-labelledby="chat-theme-title">
            <h3 id="chat-theme-title">Appearance</h3>
            <fieldset className="chat-themes">
              <legend>Chat background</legend>
              {themes.map((theme) => (
                <label key={theme} data-chat-theme={theme}>
                  <input type="radio" name="chat-theme" value={theme}
                    checked={theme === appearance.theme} onChange={() => update({ theme })} />
                  <span className="chat-theme-sample" aria-hidden="true"><i /><i /></span>
                  <span>{theme}</span>
                </label>
              ))}
            </fieldset>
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
