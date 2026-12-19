/** New version ready, and « install the app » (or how to on iPhone). */
import { useState } from 'react';
import { ios, standalone, usePwa } from '../pwa';

export function UpdateBanner() {
  const pwa = usePwa();
  if (!pwa.update) return null;
  return (
    <div className="fixed inset-x-2 bottom-20 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-violet px-4 py-3 text-sm text-white shadow-2xl lg:bottom-4" role="status" data-testid="update-banner">
      <span>✨ Nouvelle version de NeuilleChess</span>
      <button className="rounded-full bg-white px-3 py-1 font-semibold text-violet" onClick={pwa.applyUpdate}>Mettre à jour</button>
    </div>
  );
}

/** Card offering to install the site as an app (hidden once installed or dismissed). */
export function InstallCard({ compact = false }: { compact?: boolean }) {
  const pwa = usePwa();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('install-dismissed') === '1'; } catch { return false; } });
  if (standalone() || (compact && hidden) || (!pwa.canInstall && !ios())) return null;
  const dismiss = () => { setHidden(true); try { localStorage.setItem('install-dismissed', '1'); } catch { /* private mode */ } };
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-violet/40 bg-violet/10 p-3 text-sm" data-testid="install-card">
      <img src="icon-192.png" alt="" className="size-10 rounded-xl" />
      <p className="min-w-0 flex-1"><b className="block">Installer NeuilleChess</b>
        <span className="text-zinc-400">{pwa.canInstall ? 'Une icône sur votre écran, plein écran, et vos parties disponibles même hors connexion.' : 'Sur iPhone : touchez Partager ⬆️ puis « Sur l’écran d’accueil ».'}</span></p>
      {pwa.canInstall && <button className="btn btn-primary !py-1.5" onClick={() => void pwa.install()}>Installer</button>}
      {compact && <button className="px-1 text-zinc-500" aria-label="Masquer" onClick={dismiss}>✕</button>}
    </div>
  );
}
