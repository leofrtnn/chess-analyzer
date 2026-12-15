import { useState, type ReactNode } from 'react';
import type { Category, Phase } from '../analysis/analyze';
import { Mascot, type Mood } from './Mascot';

export const CAT: Record<Category, { label: string; color: string; icon: string }> = {
  brilliant: { label: 'Brillant', color: '#22d3ee', icon: '!!' },
  great: { label: 'Très bon', color: '#60a5fa', icon: '!' },
  best: { label: 'Meilleur', color: '#22c55e', icon: '★' },
  excellent: { label: 'Excellent', color: '#4ade80', icon: '✓' },
  good: { label: 'Bon', color: '#a3c585', icon: '·' },
  inaccuracy: { label: 'Imprécision', color: '#fbab3c', icon: '?!' },
  mistake: { label: 'Erreur', color: '#f9703e', icon: '?' },
  blunder: { label: 'Gaffe', color: '#f43f5e', icon: '??' },
};
/** « Délicat » is shown on top of the move's own quality (see analysis/analyze.ts isTricky). */
export const TRICKY = { label: 'Délicat', color: '#c084fc', icon: '!?' };
/** What to show for a move: « Délicat » when it is one, its quality otherwise. */
export const shown = (m: { category: Category; tricky?: boolean }) => (m.tricky ? TRICKY : CAT[m.category]);
export const PHASE_FR: Record<Phase, string> = { opening: 'Ouverture', middlegame: 'Milieu de jeu', endgame: 'Finale' };
export const CADENCE_FR: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapide', daily: 'Différé' };
export const RESULT_FR = { win: 'Victoire', loss: 'Défaite', draw: 'Nulle' } as const;

/** Tap or hover to explain a technical term. */
export function Info({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block align-middle">
      <button type="button" aria-label={text} title={text} onClick={() => setOpen(!open)} onBlur={() => setOpen(false)} className="ml-1 size-4 cursor-pointer rounded-full border border-zinc-500 text-[10px] leading-none text-zinc-400">i</button>
      {open && <span role="tooltip" className="absolute left-1/2 top-6 z-20 w-52 -translate-x-1/2 rounded-lg border border-edge bg-raised p-2 text-left text-xs font-normal text-zinc-200 shadow-xl">{text}</span>}
    </span>
  );
}
export const Card = ({ title, info, children, className = '', note }: { title?: ReactNode; info?: string; children: ReactNode; className?: string; note?: string }) => (
  <section className={`card rise ${className}`}>
    {title && <h2 className="mb-3 font-semibold">{title}{info && <Info text={info} />}</h2>}
    {children}
    {note && <p className="mt-3 text-xs text-zinc-500">{note}</p>}
  </section>
);
export const Stat = ({ label, value, hint, color, info, onClick }: { label: string; value: ReactNode; hint?: string; color?: string; info?: string; onClick?: () => void }) => (
  <div className={`rounded-xl bg-panel p-3 ${onClick ? 'cursor-pointer ring-1 ring-edge hover:ring-violet' : ''}`} {...(onClick && { role: 'button', tabIndex: 0, onClick, onKeyDown: (e: { key: string }) => e.key === 'Enter' && onClick() })}>
    <div className="text-xs text-zinc-400">{label}{info && <Info text={info} />}</div>
    <div className="text-2xl font-bold tabular-nums" style={{ color }}>{value}</div>
    {hint && <div className="text-xs text-zinc-500">{hint}{onClick ? ' ›' : ''}</div>}
  </div>
);
export const Empty = ({ children, mood = 'waiting' }: { children: ReactNode; mood?: Mood }) => (
  <div className="flex items-center gap-3 rounded-xl border border-dashed border-edge p-4 text-sm text-zinc-400"><Mascot mood={mood} size={56} /><div>{children}</div></div>
);
export const ErrorBox = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="flex items-center gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-100"><Mascot mood="sad" size={56} /><div>{children}</div></div>
);
export const Loading = ({ label }: { label: string }) => (
  <div role="status" className="flex flex-col items-center gap-2 p-6 text-sm text-zinc-300"><div className="bob"><Mascot mood="loading" size={96} /></div>{label}</div>
);
export const Progress = ({ value, color }: { value: number; color?: string }) => (
  <div className="h-2 overflow-hidden rounded-full bg-edge"><div className="h-full rounded-full bg-gradient-to-r from-violet to-electric transition-all" style={{ width: `${value * 100}%`, ...(color ? { background: color } : {}) }} /></div>
);
export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex overflow-x-auto border-b border-edge">
      {options.map(([v, l]) => <button key={v} role="tab" aria-selected={value === v} className="tab" onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}
export function Select<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <select aria-label={label} className="field !text-sm" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState('');
  return (
    <button className="btn !py-1 !text-xs" onClick={() => navigator.clipboard.writeText(text).then(() => setDone('Copié'), () => setDone('Copie bloquée')).finally(() => setTimeout(() => setDone(''), 1500))}>
      {done || label}
    </button>
  );
}
