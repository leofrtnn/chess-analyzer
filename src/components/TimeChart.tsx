/** Filled, zoomable line chart used for the game's advantage curve and for the player's progress. No data dots. */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { decimate } from '../stats/decimate';
import { Empty } from './ui';

export interface Point { label: string; value: number | null; note?: string; }
export interface Marker { index: number; color: string; kind: 'error' | 'moment'; title: string; }
export interface Zone { label: string; from: number; to: number; }
/** A second curve on the same axes, one value per point. */
export interface Second { values: (number | null)[]; name: string; color: string; }
type Range = [number, number];

const L = 36, R = 8, T = 10;

/** Monotone cubic path: smooth, and never overshoots the data. */
export function smooth(p: [number, number][]): string {
  if (p.length < 2) return '';
  const n = p.length, d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0] || 1));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i])));
  return p.slice(1).reduce((s, q, i) => {
    const h = (q[0] - p[i][0]) / 3;
    return `${s} C${p[i][0] + h},${p[i][1] + m[i] * h} ${q[0] - h},${q[1] - m[i + 1] * h} ${q[0]},${q[1]}`;
  }, `M${p[0][0]},${p[0][1]}`);
}

export const niceStep = (span: number) => { const raw = span / 5, mag = 10 ** Math.floor(Math.log10(raw || 1)); return [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw)!; };

export function TimeChart({ points, min, max, baseline, format = (v) => String(Math.round(v)), cursor, onSelect, markers = [], zones = [], trend, split, compact, height = 240, color = '#a78bfa', name, second }: {
  points: Point[]; min?: number; max?: number; baseline?: number; format?: (v: number) => string; cursor?: number; onSelect?: (i: number) => void;
  markers?: Marker[]; zones?: Zone[]; trend?: boolean; split?: boolean; compact?: boolean; height?: number; color?: string; name: string; second?: Second;
}) {
  const id = useId().replace(/:/g, '');
  const last = Math.max(1, points.length - 1);
  const [view, setView] = useState<Range | null>(null);
  // the cursor and the readout are moved directly in the page: following the mouse or the game never redraws the curve
  const hover = useRef<number | null>(null);
  const caret = useRef<HTMLDivElement | null>(null);
  const readout = useRef<HTMLSpanElement | null>(null), figure = useRef<HTMLElement | null>(null), other = useRef<HTMLSpanElement | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [box, setBox] = useState<Range | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  // drawn at its real pixel width so labels stay the same size on a phone and on a desktop
  const [width, setWidth] = useState(640);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el || compact || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => { if (el.clientWidth) setWidth(el.clientWidth); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [el, compact]);
  const W = compact ? 640 : width;
  const pointers = useRef(new Map<number, number>());
  const drag = useRef<{ x: number; view: Range; moved: boolean; mode: 'pan' | 'select' | 'pinch'; dist?: number } | null>(null);

  const [a, b] = view ? [Math.min(view[0], last - 1), Math.min(view[1], last)] : [0, last];
  const zoomed = !compact && (a > 0 || b < last);
  const clampView = (from: number, to: number): Range | null => {
    const span = Math.max(Math.min(4, last), Math.min(last, to - from));
    if (span >= last) return null;
    const start = Math.max(0, Math.min(last - span, from));
    return [start, start + span];
  };
  const zoom = (factor: number, center = (a + b) / 2) => setView(clampView(center - (center - a) * factor, center + (b - center) * factor));
  const pan = (by: number) => setView(clampView(a + by, b + by));

  // indexes of another game or period make no sense: start unzoomed
  useEffect(() => setView(null), [name]);
  // the selected move stays visible while zoomed
  useEffect(() => { if (view && cursor !== undefined && (cursor < a || cursor > b)) setView(clampView(cursor - (b - a) / 2, cursor + (b - a) / 2)); }, [cursor]);
  useEffect(() => {
    const el = svg.current;
    if (!el || compact) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.25 : 0.8, indexAt(e.clientX));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const domain = useMemo(() => {
    const values = [...points.map((p) => p.value), ...(second?.values ?? [])].filter((v): v is number => v !== null);
    if (points.filter((p) => p.value !== null).length < 2) return null;
    const low = values.reduce((m, v) => Math.min(m, v), Infinity), high = values.reduce((m, v) => Math.max(m, v), -Infinity);
    let lo = min ?? low, hi = max ?? high;
    if (min === undefined) lo = Math.floor(lo - (hi - lo) * 0.1 - 1);
    if (max === undefined) hi = Math.ceil(hi + (hi - lo) * 0.05 + 1);
    if (lo < 0 && low >= 0 && min === undefined) lo = 0;
    return [lo, hi] as const;
  }, [points, second, min, max]);
  const [lo, hi] = domain ?? [0, 1];
  const H = height, B = compact ? 4 : 22, left = compact ? 4 : L;
  const x = (i: number) => left + ((i - a) / (b - a || 1)) * (W - left - R);
  const y = (v: number) => T + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo || 1)) * (H - T - B);
  function indexAt(clientX: number) {
    const r = svg.current!.getBoundingClientRect();
    return a + ((((clientX - r.left) / r.width) * W - left) / (W - left - R)) * (b - a);
  }
  const nearest = (clientX: number) => Math.max(0, Math.min(points.length - 1, Math.round(indexAt(clientX))));
  const base = y(baseline ?? lo);

  // everything that does not follow the cursor is drawn once and reused while you move through a game or hover
  const layer = useMemo(() => {
    if (!domain) return null;
    const from = Math.max(0, Math.floor(a) - 1), to = Math.min(points.length - 1, Math.ceil(b) + 1);
    const place = (values: (number | null)[]) => {
      const out: [number, number][] = [];
      for (let i = from; i <= to; i++) { const v = values[i]; if (v !== null && v !== undefined) out.push([x(i), y(v)]); }
      return decimate(out, Math.max(80, Math.round(W / 2)));
    };
    const all = place(points.map((p) => p.value));
    const path = smooth(all);
    const pieces = path.match(/C[^C]+/g) ?? [];
    const area = all.length > 1 ? `${path} L${all[all.length - 1][0]},${base} L${all[0][0]},${base} Z` : '';
    const step = niceStep(hi - lo);
    const ticks: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(4));
    const xEvery = Math.max(1, Math.round((b - a) / Math.max(3, W / 110)));
    const labels: number[] = [];
    for (let i = Math.ceil(a / xEvery) * xEvery; i <= b; i += xEvery) if (x(i) < W - 30) labels.push(i);
    // rising and falling stretches: two paths, however long the series
    let up = '', down = '';
    if (trend) for (let i = 1; i < all.length; i++) {
      const seg = `M${all[i - 1][0]},${all[i - 1][1]} ${pieces[i - 1]}`;
      if (all[i][1] < all[i - 1][1] - 0.3) up += seg; else if (all[i][1] > all[i - 1][1] + 0.3) down += seg;
    }
    return (
      <>
        <defs>
          <clipPath id={`${id}p`}><rect x={left} y="0" width={Math.max(0, W - left - R)} height={H - B} /></clipPath>
          <clipPath id={`${id}u`}><rect x={left} y="0" width={Math.max(0, W - left - R)} height={Math.max(0, base)} /></clipPath>
          <clipPath id={`${id}d`}><rect x={left} y={base} width={Math.max(0, W - left - R)} height={Math.max(0, H - B - base)} /></clipPath>
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".55" /><stop offset="1" stopColor={color} stopOpacity=".05" /></linearGradient>
        </defs>
        {split && [[3, 0.04], [6, 0.05]].map(([v, o]) => <g key={v} fill="#fff" opacity={o}>{hi > v && <rect x={left} y={y(hi)} width={W - left - R} height={y(v) - y(hi)} />}{lo < -v && <rect x={left} y={y(-v)} width={W - left - R} height={y(lo) - y(-v)} />}</g>)}
        {!compact && ticks.map((v) => <g key={v}><line x1={left} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === baseline ? '#71717a' : '#262a3a'} strokeWidth={v === baseline ? 1.5 : 1} /><text x={left - 5} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#8b8fa8">{format(v)}</text></g>)}
        {!compact && labels.map((i) => points[i] && <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10.5" fill="#71717a">{/^\d+\./.test(points[i].label) ? points[i].label.split(' ')[0] : points[i].label.split(' ').slice(0, 2).join(' ')}</text>)}
        <g clipPath={`url(#${id}p)`}>
          {split ? <>
            <path d={area} fill="#eef0f8" fillOpacity=".55" clipPath={`url(#${id}u)`} />
            <path d={area} fill="#7c3aed" fillOpacity=".55" clipPath={`url(#${id}d)`} />
          </> : <path d={area} fill={`url(#${id}g)`} />}
          {compact && split && <line x1={left} x2={W - R} y1={base} y2={base} stroke="#71717a" />}
          <path d={path} fill="none" stroke={split ? '#c4b5fd' : color} strokeWidth={compact ? 2 : 2.2} strokeLinejoin="round" />
          {up && <path d={up} stroke="#34d399" strokeWidth="3" fill="none" />}
          {down && <path d={down} stroke="#fb7185" strokeWidth="3" fill="none" />}
          {second && <path d={smooth(place(second.values))} fill="none" stroke={second.color} strokeWidth="2.2" strokeDasharray="6 4" />}
          {!compact && markers.map((m, k) => m.index >= a && m.index <= b && (m.kind === 'moment'
            ? <line key={k} x1={x(m.index)} x2={x(m.index)} y1={T} y2={H - B} stroke={m.color} strokeWidth="1.5" strokeDasharray="2 5"><title>{m.title}</title></line>
            : <rect key={k} x={x(m.index) - 2} y={H - B - 9} width="4" height="9" rx="1" fill={m.color}><title>{m.title}</title></rect>))}
        </g>
      </>
    );
  }, [points, second, markers, domain, a, b, W, H]);

  const paint = () => {
    const at = hover.current ?? cursor, shown = at !== undefined && at !== null ? points[at] : undefined;
    const line = caret.current;
    if (line) {
      const visible = !!domain && shown !== undefined && at! >= a && at! <= b;
      line.style.visibility = visible ? 'visible' : 'hidden';
      if (visible) line.style.transform = `translate3d(${(x(at!) / W) * 100}%,0,0)`;
    }
    const write = (el: HTMLElement | null, text: string) => { if (el && el.textContent !== text) el.textContent = text; };
    write(readout.current, shown ? shown.label : 'Touche la courbe pour lire une valeur');
    write(figure.current, shown?.note ?? (shown && shown.value !== null ? format(shown.value) : ''));
    const v = second && shown ? second.values[at!] : null;
    write(other.current, second && v !== null && v !== undefined ? ` · ${second.name} : ${format(v)}` : '');
  };
  useLayoutEffect(paint);
  const setHover = (i: number | null) => { if (hover.current !== i) { hover.current = i; paint(); } };
  const overview = useMemo(() => (zoomed && domain ? smooth(points.map((p, i) => (p.value === null ? null : ([(i / last) * 640, 2 + (1 - (Math.max(lo, Math.min(hi, p.value)) - lo) / (hi - lo || 1)) * 30] as [number, number]))).filter((p): p is [number, number] => !!p)) : ''), [zoomed, domain, points]);

  if (!domain) return compact ? null : <Empty>Pas encore assez de données pour ce graphique.</Empty>;

  const down = (e: React.PointerEvent) => {
    if (compact) return;
    svg.current!.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, e.clientX);
    const xs = [...pointers.current.values()];
    if (xs.length === 2) drag.current = { x: (xs[0] + xs[1]) / 2, view: [a, b], moved: true, mode: 'pinch', dist: Math.abs(xs[0] - xs[1]) || 1 };
    else drag.current = { x: e.clientX, view: [a, b], moved: false, mode: selecting || !zoomed || e.shiftKey ? 'select' : 'pan' };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, e.clientX);
    if (!d) { setHover(nearest(e.clientX)); return; }
    const width = svg.current!.getBoundingClientRect().width, span = d.view[1] - d.view[0];
    if (d.mode === 'pinch') {
      const xs = [...pointers.current.values()];
      if (xs.length < 2) return;
      const next = (span * d.dist!) / (Math.abs(xs[0] - xs[1]) || 1), mid = (d.view[0] + d.view[1]) / 2;
      setView(clampView(mid - next / 2, mid + next / 2));
      return;
    }
    if (Math.abs(e.clientX - d.x) > 6) d.moved = true;
    if (!d.moved) return;
    if (d.mode === 'pan') setView(clampView(d.view[0] - ((e.clientX - d.x) / width) * span, d.view[1] - ((e.clientX - d.x) / width) * span));
    else setBox([indexAt(d.x), indexAt(e.clientX)]);
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (pointers.current.size) return;
    drag.current = null;
    if (compact) { onSelect?.(nearest(e.clientX)); return; }
    if (!d) return;
    if (!d.moved) onSelect?.(nearest(e.clientX));
    else if (d.mode === 'select' && box) {
      const [p, q] = [Math.min(...box), Math.max(...box)];
      if (q - p >= 1) setView(clampView(p, q));
      setSelecting(false);
    }
    setBox(null);
  };

  return (
    <div ref={setEl}>
      {!compact && (
        <div className="mb-2 flex flex-wrap items-center gap-1">
          <button className="btn !px-2.5 !py-1 !text-xs" aria-label="Zoom avant" onClick={() => zoom(0.6, cursor ?? (a + b) / 2)}>＋</button>
          <button className="btn !px-2.5 !py-1 !text-xs" aria-label="Zoom arrière" onClick={() => zoom(1.7)}>－</button>
          <button className="btn !px-2.5 !py-1 !text-xs" aria-label="Déplacer vers la gauche" disabled={!zoomed} onClick={() => pan(-(b - a) / 3)}>‹</button>
          <button className="btn !px-2.5 !py-1 !text-xs" aria-label="Déplacer vers la droite" disabled={!zoomed} onClick={() => pan((b - a) / 3)}>›</button>
          <button className="btn !px-2.5 !py-1 !text-xs" aria-pressed={selecting} style={selecting ? { borderColor: '#8b5cf6' } : undefined} onClick={() => setSelecting(!selecting)}>Sélection</button>
          {zones.map((z) => <button key={z.label} className="btn !px-2.5 !py-1 !text-xs" onClick={() => setView(clampView(z.from, z.to))}>{z.label}</button>)}
          {zoomed && <button className="btn btn-primary !px-2.5 !py-1 !text-xs" onClick={() => setView(null)}>Reset zoom</button>}
        </div>
      )}
      <div className="relative overflow-hidden">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className={`block w-full cursor-crosshair select-none ${selecting || zoomed ? 'touch-none' : 'touch-pan-y'}`} role="img" aria-label={name}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; pointers.current.clear(); setBox(null); }} onPointerLeave={() => setHover(null)}
        onClick={compact ? (e) => { if (e.detail === 0) onSelect?.(nearest(e.clientX)); } : undefined}>
        {layer}
        {box && <rect x={x(Math.min(...box))} y={T} width={Math.abs(x(box[1]) - x(box[0]))} height={H - T - B} fill="#8b5cf6" fillOpacity=".22" stroke="#8b5cf6" />}
      </svg>
      <div ref={caret} aria-hidden="true" className="chart-caret pointer-events-none absolute inset-0"><i className="absolute w-0.5 -translate-x-1/2 bg-amber-200" style={{ top: `${(T / H) * 100}%`, bottom: `${(B / H) * 100}%`, left: 0 }} /></div>
      </div>
      {!compact && (
        <div className="flex justify-between gap-2 text-xs text-zinc-400">
          <span ref={readout} />
          <span><b ref={figure} className="text-zinc-100" /><span ref={other} className="font-bold" style={second ? { color: second.color } : undefined} /></span>
        </div>
      )}
      {zoomed && (
        <svg viewBox="0 0 640 34" className="mt-1 w-full cursor-pointer" aria-label="Vue d’ensemble" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(), c = ((e.clientX - r.left) / r.width) * last; setView(clampView(c - (b - a) / 2, c + (b - a) / 2)); }}>
          <path d={overview} fill="none" stroke="#6d6f8c" />
          <rect x={(a / last) * 640} y="0" width={((b - a) / last) * 640} height="34" fill="#8b5cf6" fillOpacity=".25" stroke="#8b5cf6" />
        </svg>
      )}
    </div>
  );
}
