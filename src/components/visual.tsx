/**
 * Small visual building blocks shared by the profile and the game report: grades with colours, a gauge, a stacked bar
 * of move qualities, stat tiles. Everything shown is computed from the analyses; nothing here invents a value.
 */
import type { ReactNode } from 'react';
import { CATEGORIES, type AnalyzedMove, type Category } from '../analysis/analyze';
import { CAT, RESULT_COLOR } from './ui';

/** Grade of an accuracy, for a quick read: colour + word. Bands chosen by NeuilleChess. */
export function grade(acc: number | null): { label: string; color: string } {
  if (acc === null) return { label: '—', color: '#8b82ab' };
  if (acc >= 90) return { label: 'Excellent', color: '#4fdc9c' };
  if (acc >= 80) return { label: 'Très bien', color: '#8ee08a' };
  if (acc >= 70) return { label: 'Bien', color: '#c9e06b' };
  if (acc >= 60) return { label: 'Correct', color: '#ffc53d' };
  if (acc >= 50) return { label: 'Fragile', color: '#ff9a52' };
  return { label: 'À travailler', color: '#ff6b81' };
}

/** Half-circle gauge from 0 to 100 with its grade. */
export function Gauge({ value, label, size = 'md' }: { value: number | null; label: string; size?: 'sm' | 'md' }) {
  const g = grade(value), v = Math.max(0, Math.min(100, value ?? 0)), r = 40, len = Math.PI * r;
  return (
    <figure className="flex flex-col items-center" data-gauge={label}>
      <svg viewBox="0 0 100 58" className={size === 'sm' ? 'w-28' : 'w-40'} role="img" aria-label={`${label} : ${value === null ? 'inconnue' : value.toFixed(1)} sur 100, ${g.label}`}>
        <path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke="var(--color-edge)" strokeWidth="10" strokeLinecap="round" />
        {value !== null && <path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke={g.color} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(v / 100) * len} ${len}`} />}
        <text x="50" y="47" textAnchor="middle" fontSize="22" fontWeight="760" fill="currentColor" style={{ fontStretch: '78%' }}>{value === null ? '—' : value.toFixed(0)}</text>
      </svg>
      <figcaption className="-mt-1 text-center"><b className="block text-sm" style={{ color: g.color }}>{g.label}</b><span className="text-xs text-zinc-400">{label}</span></figcaption>
    </figure>
  );
}

/** Scoreboard cell: what it counts, then the number in its colour, then a short note. Clickable when it leads somewhere. */
export function Tile({ value, label, color, onClick, sub }: { icon?: string; value: string; label: string; color: string; onClick?: () => void; sub?: string }) {
  const body = (
    <>
      <span className="block truncate text-[13px] text-zinc-400">{label}</span>
      <b className="t-num mt-0.5 block text-[1.85rem] leading-none" style={{ color }}>{value}</b>
      {sub && <span className="mt-1 block truncate text-xs text-zinc-500">{sub}</span>}
    </>
  );
  const cls = 'block min-w-0 rounded-[.9rem] bg-ink/55 px-3.5 py-3 text-left ring-1 ring-white/[.06]';
  return onClick ? <button className={`${cls} transition hover:bg-ink/80 hover:ring-white/[.14]`} onClick={onClick} data-stat={label}>{body}</button> : <div className={cls} data-stat={label}>{body}</div>;
}

/** How the moves were spread among the qualities, as one bar from brilliant to blunder. */
export function QualityBar({ moves, onPick, legend = true }: { moves: AnalyzedMove[]; onPick?: (c: Category) => void; legend?: boolean }) {
  const counts = CATEGORIES.map((c) => [c, moves.filter((m) => m.category === c).length] as const).filter(([, n]) => n > 0);
  const total = moves.length;
  if (!total) return null;
  return (
    <div data-quality-bar>
      <div className="flex h-3 gap-px overflow-hidden rounded-full" role="img" aria-label={counts.map(([c, n]) => `${CAT[c].label} ${Math.round((100 * n) / total)} %`).join(', ')}>
        {counts.map(([c, n]) => <i key={c} style={{ width: `${(100 * n) / total}%`, background: CAT[c].color }} title={`${CAT[c].label} : ${n}`} />)}
      </div>
      {legend && (
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {counts.map(([c, n]) => (
            <li key={c}>
              <button type="button" className="flex items-center gap-1 enabled:hover:underline" disabled={!onPick} onClick={() => onPick?.(c)}>
                <i className="size-2.5 rounded-full" style={{ background: CAT[c].color }} />{CAT[c].label} <b className="tabular-nums">{Math.round((100 * n) / total)} %</b>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Win / draw / loss split as a three-colour bar with the numbers. */
export function ResultBar({ win, draw, loss, compact = false }: { win: number; draw: number; loss: number; compact?: boolean }) {
  const total = win + draw + loss;
  if (!total) return <span className="text-xs text-zinc-500">aucune partie</span>;
  const pct = (n: number) => `${Math.round((100 * n) / total)} %`;
  return (
    <div>
      <div className={`flex gap-px overflow-hidden rounded-full ${compact ? 'h-1.5' : 'h-2.5'}`} role="img" aria-label={`Victoires ${pct(win)}, nulles ${pct(draw)}, défaites ${pct(loss)}`}>
        {[[win, RESULT_COLOR.win], [draw, RESULT_COLOR.draw], [loss, RESULT_COLOR.loss]].map(([n, c]) => <i key={c} style={{ width: `${(100 * Number(n)) / total}%`, background: String(c) }} />)}
      </div>
      {!compact && <p className="mt-1 flex gap-3 text-xs tabular-nums"><span style={{ color: RESULT_COLOR.win }}>{win} V</span><span className="text-zinc-400">{draw} N</span><span style={{ color: RESULT_COLOR.loss }}>{loss} D</span></p>}
    </div>
  );
}

/** Section of a page: a title over a hairline, optional one-line help for beginners, then the content. */
export function Block({ title, help, children, id, aside }: { icon?: string; title: string; help?: string; children: ReactNode; id?: string; aside?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-edge pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-[1.6rem] leading-tight">{title}</h2>
        {aside}
      </div>
      {help && <p className="mt-1 text-sm text-zinc-400">{help}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Line of values over time with a soft area, e.g. accuracy game after game (rolling average). */
export function TrendLine({ values, color = '#8e63ff', label, min = 0, max = 100 }: { values: number[]; color?: string; label: string; min?: number; max?: number }) {
  if (values.length < 3) return <p className="text-xs text-zinc-500">Pas encore assez de parties.</p>;
  const W = 320, H = 90, lo = Math.min(min, ...values), hi = Math.max(max, ...values);
  const x = (i: number) => (i / (values.length - 1)) * W, y = (v: number) => H - 6 - ((v - lo) / Math.max(1, hi - lo)) * (H - 12);
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-24 w-full" role="img" aria-label={`${label} : de ${values[0].toFixed(0)} à ${values.at(-1)!.toFixed(0)}`} preserveAspectRatio="none">
      <defs><linearGradient id={`fill-${label.length}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,${H} ${line} ${W},${H}`} fill={`url(#fill-${label.length})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export const rolling = (xs: number[], k = 10) => xs.map((_, i) => { const w = xs.slice(Math.max(0, i - k + 1), i + 1); return w.reduce((s, v) => s + v, 0) / w.length; });
