import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './messenger.css';

// A service worker's client URL can still be the URL from the initial page load.
navigator.serviceWorker?.addEventListener('message', ({ data, ports }) => {
  if (data?.type === 'room-notification:location') ports[0]?.postMessage(window.location.pathname);
});

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
