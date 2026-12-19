import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyLite } from './lite';
import { registerServiceWorker } from './pwa';

applyLite();
registerServiceWorker();
// ask the browser never to evict the saved analyses when the disk fills up
void navigator.storage?.persist?.().catch(() => undefined);

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
