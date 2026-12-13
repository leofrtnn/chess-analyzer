import { useEffect, useState } from 'react';

/** The board area over the whole window, with the browser's own full screen where it exists (not on iPhone). */
export function useFullscreen(): [boolean, () => void] {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    document.documentElement.classList.add('board-is-full');
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    const left = () => { if (!document.fullscreenElement) setFull(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    document.addEventListener('fullscreenchange', left);
    addEventListener('keydown', key);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      removeEventListener('keydown', key);
      document.documentElement.classList.remove('board-is-full');
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [full]);
  return [full, () => setFull((f) => !f)];
}
