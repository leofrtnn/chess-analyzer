/**
 * Installable app and offline use (public/sw.js). The service worker is not used on « localhost », where the
 * development server and the browser tests run with mocked networks.
 */
import { useEffect, useState } from 'react';

type Listener = () => void;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());
let waiting: ServiceWorker | null = null;
let installEvent: (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null = null;

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.hostname === 'localhost') return;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e as typeof installEvent; emit(); });
  window.addEventListener('appinstalled', () => { installEvent = null; emit(); });
  void navigator.serviceWorker.register('sw.js').then((reg) => {
    const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; emit(); } });
    if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; emit(); }
    reg.addEventListener('updatefound', () => watch(reg.installing));
    // look for a new version when the app comes back to the screen
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void reg.update().catch(() => undefined); });
  }).catch(() => undefined);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (waiting && !reloaded) { reloaded = true; location.reload(); } });
}

export const standalone = () => matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export function usePwa() {
  const [, set] = useState(0);
  useEffect(() => { const l = () => set((n) => n + 1); listeners.add(l); return () => void listeners.delete(l); }, []);
  return {
    update: !!waiting,
    applyUpdate: () => waiting?.postMessage('skip-waiting'),
    canInstall: !!installEvent,
    install: async () => { if (!installEvent) return; await installEvent.prompt(); await installEvent.userChoice.catch(() => undefined); installEvent = null; emit(); },
  };
}
