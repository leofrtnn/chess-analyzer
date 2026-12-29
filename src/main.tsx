import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyLite } from './lite';
import { registerServiceWorker } from './pwa';
import { installSoundUnlock } from './sound/play';
import { preloadPieces } from './components/pieces';
import { getPrefs, onPrefs } from './prefs';

applyLite();
registerServiceWorker();
installSoundUnlock();
// the drawings of the chosen pieces load at once, before any board needs them
preloadPieces(getPrefs().pieces);
onPrefs(() => preloadPieces(getPrefs().pieces));
// ask the browser never to evict the saved analyses when the disk fills up
void navigator.storage?.persist?.().catch(() => undefined);

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
