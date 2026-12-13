import { useState, type ReactNode } from 'react';
import type { Category } from '../analysis/analyze';

export const CAT: Record<Category, { label: string; color: string; icon: string }> = {
  brilliant: { label: 'Brilliant', color: '#22d3ee', icon: '!!' },
  great: { label: 'Great', color: '#60a5fa', icon: '!' },
  best: { label: 'Best', color: '#34d399', icon: '★' },
  excellent: { label: 'Excellent', color: '#86efac', icon: '✓' },
  good: { label: 'Good', color: '#a3b18a', icon: '·' },
  inaccuracy: { label: 'Inaccuracy', color: '#facc15', icon: '?!' },
  mistake: { label: 'Mistake', color: '#fb923c', icon: '?' },
  blunder: { label: 'Blunder', color: '#f43f5e', icon: '??' },
};

export const Card = ({ title, children, className = '', note }: { title?: ReactNode; children: ReactNode; className?: string; note?: string }) => (
  <section className={`card rise ${className}`}>
    {title && <h2 className="mb-3 text-sm font-semibold text-zinc-300">{title}</h2>}
    {children}
    {note && <p className="mt-2 text-xs text-zinc-500">{note}</p>}
  </section>
);
export const Stat = ({ label, value, hint, color }: { label: string; value: ReactNode; hint?: string; color?: string }) => (
  <div className="card !p-3">
    <div className="text-xs text-zinc-400">{label}</div>
    <div className="text-2xl font-bold tabular-nums" style={{ color }}>{value}</div>
    {hint && <div className="text-xs text-zinc-500">{hint}</div>}
  </div>
);
export const Empty = ({ children }: { children: ReactNode }) => <div className="rounded-xl border border-dashed border-edge p-6 text-center text-sm text-zinc-400">{children}</div>;
export const ErrorBox = ({ children }: { children: ReactNode }) => <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">{children}</div>;
export const Spinner = ({ label }: { label: string }) => (
  <div className="flex items-center gap-3 p-4 text-sm text-zinc-300"><span className="size-4 animate-spin rounded-full border-2 border-violet border-t-transparent" />{label}</div>
);
export const Progress = ({ value }: { value: number }) => (
  <div className="h-2 overflow-hidden rounded-full bg-edge"><div className="h-full bg-gradient-to-r from-violet to-mint transition-all" style={{ width: `${value * 100}%` }} /></div>
);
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
    <button className="btn !py-1 !text-xs" onClick={() => navigator.clipboard.writeText(text).then(() => setDone('Copied'), () => setDone('Copy blocked')).finally(() => setTimeout(() => setDone(''), 1500))}>
      {done || label}
    </button>
  );
}
