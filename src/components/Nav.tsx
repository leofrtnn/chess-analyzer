/** Main menu: a side column on wide screens, a bottom bar with a "more" sheet on phones. */
import { useEffect, useState } from 'react';
import { ask } from '../neuille/bus';
import { Mascot } from './Mascot';

const P: Record<string, string> = {
  // a counter-clockwise arrow around a square: rebuild a position
  retro: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4M9 9h6v6H9z',
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', games: 'M4 4h16v16H4zM4 12h16M12 4v16', analyze: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16.5 16.5L21 21M11 8v6M8 11h6',
  progress: 'M3 17l6-6 4 4 8-9M15 6h6v6', dashboard: 'M5 20V11M12 20V4M19 20v-6', compare: 'M7 4v16M17 4v16M3 8h8M13 16h8',
  training: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 12h.01', openings: 'M12 6c-2-2-5-2-9-1v14c4-1 7-1 9 1 2-2 5-2 9-1V5c-4-1-7-1-9 1zM12 6v14',
  more: 'M5 12h.01M12 12h.01M19 12h.01', global: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c6 6 6 12 0 18M12 3c-6 6-6 12 0 18', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  account: 'M12 3a4 4 0 100 8 4 4 0 000-8zM4 21c1-4 4-6 8-6s7 2 8 6',
  profile: 'M12 3a4 4 0 100 8 4 4 0 000-8zM5 21c0-4 3-7 7-7s7 3 7 7M17 4l2 2 3-3',
  import: 'M12 3v12M7 10l5 5 5-5M4 19h16',
};
export const Icon = ({ name, size = 20 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={P[name]} /></svg>
);

export interface NavItem { key: string; label: string; short?: string; href: string; }

export function Nav({ items, current }: { items: NavItem[]; current: string }) {
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [current]);
  const link = (i: NavItem, label = i.label) => (
    <a key={i.key} href={i.href} className="nav-item" aria-current={current === i.key ? 'page' : undefined} onClick={() => setMore(false)}><Icon name={i.key} /><span>{label}</span></a>
  );
  // the five main actions; the phone bar shows four of them, the fifth is under « Plus »
  const bar = ['analyze', 'games', 'profile', 'retro'];
  const extra = [{ key: 'account', label: 'Mon compte', href: '#/@account' }, { key: 'settings', label: 'Réglages', href: '#/@settings' }];
  return (
    <>
      <nav className="side-nav" aria-label="Menu principal">
        <a href="#/" className="brand"><Mascot mood="logo" size={40} /><span>Neuille<span className="text-violet">Chess</span></span></a>
        {items.map((i) => link(i))}
        <button className="nav-item nav-coach" onClick={() => ask()}><Mascot mood="logo" size={24} /><span>Neuille, mon coach</span></button>
        <div className="mt-auto">{extra.map((i) => link(i))}</div>
      </nav>
      {more && (
        <div className="more-sheet" role="dialog" aria-label="Toutes les pages" onClick={() => setMore(false)}>
          <div className="card grid grid-cols-2 gap-1" onClick={(e) => e.stopPropagation()}>
            {[...items.filter((i) => !bar.includes(i.key)), ...extra].map((i) => link(i))}
            <button className="nav-item nav-coach" onClick={() => { setMore(false); ask(); }}><Mascot mood="logo" size={22} /><span>Neuille, mon coach</span></button>
          </div>
        </div>
      )}
      <nav className="bottom-nav" aria-label="Menu principal">
        {bar.map((k) => items.find((i) => i.key === k)!).map((i) => link(i, i.short ?? i.label))}
        <button className="nav-item" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /><span>Plus</span></button>
      </nav>
    </>
  );
}
