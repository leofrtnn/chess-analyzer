import { useState } from 'react';
import { Empty } from './ui';

export function Bars({ rows, max, unit = '' }: { rows: { label: string; onClick?: () => void; values: { value: number | null; color: string; name?: string }[] }[]; max?: number; unit?: string }) {
  const top = max ?? Math.max(1, ...rows.flatMap((r) => r.values.map((v) => v.value ?? 0)));
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label}>
          {r.onClick ? <button className="mb-1 cursor-pointer text-left text-xs text-zinc-300 underline decoration-edge underline-offset-2 hover:text-white" onClick={r.onClick}>{r.label} ›</button> : <div className="mb-1 text-xs text-zinc-400">{r.label}</div>}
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

export function Donut({ parts, center }: { parts: { label: string; value: number; color: string; onClick?: () => void }[]; center: string }) {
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
      <ul className="space-y-1 text-sm">{parts.map((p, i) => <li key={p.label} className="flex items-center gap-1"><button className="flex cursor-pointer items-center gap-2" onClick={() => setActive(i === active ? null : i)}><i className="size-2.5 rounded-full" style={{ background: p.color }} />{p.label}<b className="tabular-nums">{p.value}</b></button>{p.onClick && p.value > 0 && <button className="cursor-pointer px-1 text-xs text-electric underline" aria-label={`Voir : ${p.label}`} onClick={p.onClick}>voir</button>}</li>)}</ul>
    </div>
  );
}

export function Radar({ axes, other, others = [] }: { axes: { label: string; value: number | null }[]; other?: (number | null)[]; others?: { values: (number | null)[]; color: string; name: string }[] }) {
  const n = axes.length, at = (i: number, r: number) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [180 + r * Math.cos(a), 135 + r * Math.sin(a)]; };
  const ring = (r: number) => axes.map((_, i) => at(i, r).join(',')).join(' ');
  const known = axes.map((a, i) => (a.value === null ? null : at(i, a.value))).filter((x): x is number[] => !!x);
  const theirs = (other ?? []).map((v, i) => (v === null ? null : at(i, v))).filter((x): x is number[] => !!x);
  return (
    <svg viewBox="0 0 360 270" className="mx-auto w-full max-w-md" role="img" aria-label={axes.map((a) => `${a.label} ${a.value ?? 'inconnu'}`).join(', ')}>
      {[25, 50, 75, 100].map((r) => <polygon key={r} points={ring(r)} fill="none" stroke="#2c3044" />)}
      {axes.map((a, i) => { const [x, y] = at(i, 100), [lx, ly] = at(i, 116); return <g key={a.label}><line x1="180" y1="135" x2={x} y2={y} stroke="#2c3044" strokeDasharray={a.value === null ? '3 3' : undefined} /><text x={lx} y={ly} textAnchor={lx > 190 ? 'start' : lx < 170 ? 'end' : 'middle'} fontSize="11" fill={a.value === null ? '#71717a' : '#d4d4d8'}>{a.label.replace('Gestion de l’avantage', 'Avantage').replace('Précision tactique', 'Tactique')} {a.value ?? '?'}</text></g>; })}
      {known.length >= 3 && <polygon points={known.map((p) => p.join(',')).join(' ')} fill="#8b5cf6" fillOpacity=".3" stroke="#a78bfa" strokeWidth="2" />}
      {theirs.length >= 3 && <polygon points={theirs.map((p) => p.join(',')).join(' ')} fill="#38bdf8" fillOpacity=".15" stroke="#38bdf8" strokeWidth="2" strokeDasharray="5 4" />}
      {others.map((o) => { const pts = o.values.map((v, i) => (v === null ? null : at(i, v))).filter((x): x is number[] => !!x); return pts.length >= 3 && <polygon key={o.name} points={pts.map((p) => p.join(',')).join(' ')} fill={o.color} fillOpacity=".1" stroke={o.color} strokeWidth="2" strokeDasharray="5 4"><title>{o.name}</title></polygon>; })}
      {known.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill="#c4b5fd" />)}
    </svg>
  );
}
