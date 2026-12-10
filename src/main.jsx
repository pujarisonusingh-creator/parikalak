import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import KineticCalculator from './KineticCalculator.jsx';

const extension = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
const popup = document.documentElement.dataset.surface === 'popup';

// From the extension popup, "expand" opens the calculator full size in its own tab.
const openFullSize = popup
  ? () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
      window.close();
    }
  : undefined;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <KineticCalculator compact={popup} onExpand={openFullSize} />
  </StrictMode>,
);

// Installed web app: cache the page so it opens offline. Skipped in development and inside the extension.
if (import.meta.env.PROD && !extension && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
