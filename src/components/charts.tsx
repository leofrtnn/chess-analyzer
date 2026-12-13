import { useState } from 'react';
import { Empty } from './ui';

export interface Series { name: string; color: string; values: (number | null)[]; }
const W = 600, H = 220, L = 38, B = 20, T = 8;

export function LineChart({ series, labels, min, max, onSelect, marker, unit = '' }: {
  series: Series[]; labels: string[]; min?: number; max?: number; onSelect?: (i: number) => void; marker?: number; unit?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (all.length < 2 || labels.length < 2) return <Empty>Pas encore assez de données pour ce graphique.</Empty>;
  const lo = min ?? Math.floor(Math.min(...all) - 1), hi = max ?? Math.ceil(Math.max(...all) + 1);
  const x = (i: number) => L + (i * (W - L - 6)) / (labels.length - 1);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const index = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(labels.length - 1, Math.round(((((e.clientX - box.left) / box.width) * W - L) / (W - L - 6)) * (labels.length - 1))));
  };
  const at = hover ?? marker;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none" role="img" aria-label={series.map((s) => s.name).join(', ')}
        onPointerMove={(e) => setHover(index(e))} onPointerLeave={() => setHover(null)} onClick={(e) => onSelect?.(index(e as never))}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const v = lo + f * (hi - lo);
          return <g key={f}><line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="#252936" /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#71717a">{Math.round(v)}</text></g>;
        })}
        <text x={L} y={H - 4} fontSize="11" fill="#71717a">{labels[0]}</text>
        <text x={W} y={H - 4} fontSize="11" fill="#71717a" textAnchor="end">{labels[labels.length - 1]}</text>
        {series.map((s) => {
          const pts = s.values.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
          return <g key={s.name}><polyline points={pts.join(' ')} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" />
            {pts.length < 40 && s.values.map((v, i) => v !== null && <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={s.color} />)}</g>;
        })}
        {at !== undefined && at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#a78bfa" strokeDasharray="3 3" />}
      </svg>
      <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
        {series.map((s) => <span key={s.name}><i className="mr-1 inline-block size-2 rounded-full" style={{ background: s.color }} />{s.name}{at != null && s.values[at] != null ? `: ${+s.values[at]!.toFixed(1)}${unit}` : ''}</span>)}
        {at != null && <span className="ml-auto">{labels[at]}</span>}
      </div>
    </div>
  );
}

export function Bars({ rows, max, unit = '' }: { rows: { label: string; values: { value: number | null; color: string; name?: string }[] }[]; max?: number; unit?: string }) {
  const top = max ?? Math.max(1, ...rows.flatMap((r) => r.values.map((v) => v.value ?? 0)));
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1 text-xs text-zinc-400">{r.label}</div>
          {r.values.map((v, i) => (
            <div key={i} className="mb-1 flex items-center gap-2 text-xs" title={v.name}>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-edge"><div className="h-full rounded-full transition-all" style={{ width: `${(100 * (v.value ?? 0)) / top}%`, background: v.color }} /></div>
              <span className="w-24 text-right tabular-nums">{v.value === null ? '—' : +v.value.toFixed(1) + unit}{v.name && <em className="ml-1 not-italic text-zinc-500">{v.name}</em>}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function Heatmap({ values }: { values: number[] }) {
  const top = Math.max(...values);
  if (!top) return <Empty>Aucune erreur ni gaffe dans les parties analysées.</Empty>;
  return (
    <div className="mx-auto grid max-w-xs grid-cols-8 overflow-hidden rounded-lg border border-edge">
      {values.map((v, i) => {
        const name = 'abcdefgh'[i % 8] + (8 - (i >> 3));
        return <div key={i} title={`${name} : ${v} erreur(s)`} className="relative flex aspect-square items-center justify-center text-xs font-bold"
          style={{ background: v ? `rgba(244,63,94,${0.2 + (0.8 * v) / top})` : (i + (i >> 3)) % 2 ? '#171a23' : '#1f2330' }}>
          {v || ''}<span className="absolute bottom-0 left-0.5 text-[8px] font-normal text-zinc-500">{name}</span></div>;
      })}
    </div>
  );
}

export function Donut({ parts, center }: { parts: { label: string; value: number; color: string }[]; center: string }) {
  const [active, setActive] = useState<number | null>(null);
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <Empty>Aucune partie dans cette sélection.</Empty>;
  let offset = 25;
  const shown = active === null ? null : parts[active];
  return (
    <div className="flex flex-wrap items-center justify-center gap-4">
      <svg viewBox="0 0 42 42" className="w-40" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        {parts.map((p, i) => {
          const share = (100 * p.value) / total, start = offset;
          offset -= share;
          return p.value > 0 && <circle key={p.label} r="15.9155" cx="21" cy="21" fill="none" stroke={p.color} strokeWidth={active === i ? 7 : 5} strokeDasharray={`${share} ${100 - share}`} strokeDashoffset={start} onPointerEnter={() => setActive(i)} onClick={() => setActive(i)} onPointerLeave={() => setActive(null)} />;
        })}
        <text x="21" y="21" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#fff">{shown ? `${Math.round((100 * shown.value) / total)}%` : center}</text>
        <text x="21" y="27" textAnchor="middle" fontSize="3" fill="#9ca0b8">{shown ? shown.label : `${total} au total`}</text>
      </svg>
      <ul className="space-y-1 text-sm">{parts.map((p, i) => <li key={p.label}><button className="flex cursor-pointer items-center gap-2" onClick={() => setActive(i === active ? null : i)}><i className="size-2.5 rounded-full" style={{ background: p.color }} />{p.label}<b className="tabular-nums">{p.value}</b></button></li>)}</ul>
    </div>
  );
}

export function Radar({ axes }: { axes: { label: string; value: number | null }[] }) {
  const n = axes.length, at = (i: number, r: number) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [180 + r * Math.cos(a), 135 + r * Math.sin(a)]; };
  const ring = (r: number) => axes.map((_, i) => at(i, r).join(',')).join(' ');
  const known = axes.map((a, i) => (a.value === null ? null : at(i, a.value))).filter((x): x is number[] => !!x);
  return (
    <svg viewBox="0 0 360 270" className="mx-auto w-full max-w-md" role="img" aria-label={axes.map((a) => `${a.label} ${a.value ?? 'inconnu'}`).join(', ')}>
      {[25, 50, 75, 100].map((r) => <polygon key={r} points={ring(r)} fill="none" stroke="#2c3044" />)}
      {axes.map((a, i) => { const [x, y] = at(i, 100), [lx, ly] = at(i, 116); return <g key={a.label}><line x1="180" y1="135" x2={x} y2={y} stroke="#2c3044" strokeDasharray={a.value === null ? '3 3' : undefined} /><text x={lx} y={ly} textAnchor={lx > 190 ? 'start' : lx < 170 ? 'end' : 'middle'} fontSize="11" fill={a.value === null ? '#71717a' : '#d4d4d8'}>{a.label.replace('Gestion de l’avantage', 'Avantage').replace('Précision tactique', 'Tactique')} {a.value ?? '?'}</text></g>; })}
      {known.length >= 3 && <polygon points={known.map((p) => p.join(',')).join(' ')} fill="#8b5cf6" fillOpacity=".3" stroke="#a78bfa" strokeWidth="2" />}
      {known.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill="#c4b5fd" />)}
    </svg>
  );
}
