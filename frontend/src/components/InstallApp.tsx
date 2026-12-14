import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export default function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed || (!prompt && !ios && !showHelp)) return null;

  async function install() {
    if (!prompt) {
      setShowHelp(!showHelp);
      return;
    }
    setPrompt(null);
    try {
      await prompt.prompt();
    } catch {
      setShowHelp(true);
    }
  }

  return (
    <div className="sign-in-install">
      <button type="button" className="sign-in-room-link" aria-expanded={prompt ? undefined : showHelp} onClick={() => void install()}>
        <Download size={17} aria-hidden="true" /> Install app
      </button>
      {showHelp && <p>{ios
        ? <>In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</>
        : <>Open the browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</>
      }</p>}
    </div>
  );
}
