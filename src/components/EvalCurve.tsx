/**
 * The game's advantage curve: the centre of the review. Seen from White, built from the stored evaluations only.
 * Mates sit in their own bands beyond the pawn scale; positions without an evaluation are left empty, never filled in.
 * Following the game or the mouse moves a caret and a readout directly in the page: the curve itself is drawn once.
 */
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AnalyzedMove } from '../analysis/analyze';
import { describePoint as describe, sideOf, type Curve, type Dynamics } from '../analysis/curve';
import { decimate } from '../stats/decimate';
import { niceStep, smooth } from './TimeChart';
import { CAT } from './ui';

export interface CurveMark { ply: number; color: string; shape: 'dot' | 'ring' | 'star'; size: number; title: string; }
export interface CurveZone { label: string; from: number; to: number; }
type Range = [number, number];

const L = 34, R = 10, T = 6, RIBBON = 10;
const WHITE = '#eceaf6', BLACK = '#8b5cf6', EVEN = '#463d70';

export const EvalCurve = memo(function EvalCurve({ curve, moves, labels, marks, dyn, zones, cursor, onSelect, name, engine, height = 250 }: {
  curve: Curve; moves: AnalyzedMove[]; labels: string[]; marks: CurveMark[]; dyn: Dynamics; zones: CurveZone[];
  cursor: number; onSelect: (ply: number) => void; name: string; engine: string; height?: number;
}) {
  const id = useId().replace(/:/g, '');
  const { points, limit, band } = curve;
  const last = Math.max(1, points.length - 1);
  const [view, setView] = useState<Range | null>(null);
  const [width, setWidth] = useState(640);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => { if (el.clientWidth) setWidth(el.clientWidth); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  const W = width, H = height, B = 18 + RIBBON + 4;
  const svg = useRef<SVGSVGElement | null>(null);
  const caret = useRef<HTMLDivElement | null>(null), dot = useRef<HTMLElement | null>(null);
  const readMove = useRef<HTMLSpanElement | null>(null), readEval = useRef<HTMLSpanElement | null>(null);
  const hover = useRef<number | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [box, setBox] = useState<Range | null>(null);
  const pointers = useRef(new Map<number, number>());
  const drag = useRef<{ x: number; view: Range; moved: boolean; mode: 'pan' | 'select' | 'pinch'; dist?: number } | null>(null);

  const [a, b] = view ? [Math.min(view[0], last - 1), Math.min(view[1], last)] : [0, last];
  const zoomed = a > 0 || b < last;
  const clampView = (from: number, to: number): Range | null => {
    const span = Math.max(Math.min(6, last), Math.min(last, to - from));
    if (span >= last) return null;
    const start = Math.max(0, Math.min(last - span, from));
    return [start, start + span];
  };
  const zoom = (factor: number, center = (a + b) / 2) => setView(clampView(center - (center - a) * factor, center + (b - center) * factor));
  const pan = (by: number) => setView(clampView(a + by, b + by));
  useEffect(() => setView(null), [name]);
  useEffect(() => { if (view && (cursor < a || cursor > b)) setView(clampView(cursor - (b - a) / 2, cursor + (b - a) / 2)); }, [cursor]);

  const top = limit + band, bottom = -top;
  const x = (i: number) => L + ((i - a) / (b - a || 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (Math.max(bottom, Math.min(top, v)) - bottom) / (top - bottom)) * (H - T - B);
  function indexAt(clientX: number) {
    const r = svg.current!.getBoundingClientRect();
    return a + ((((clientX - r.left) / r.width) * W - L) / (W - L - R)) * (b - a);
  }
  const nearest = (clientX: number) => Math.max(0, Math.min(points.length - 1, Math.round(indexAt(clientX))));

  useEffect(() => {
    const s = svg.current;
    if (!s) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.25 : 0.8, indexAt(e.clientX));
    };
    s.addEventListener('wheel', wheel, { passive: false });
    return () => s.removeEventListener('wheel', wheel);
  });

  // everything that does not follow the cursor
  const layer = useMemo(() => {
    const from = Math.max(0, Math.floor(a) - 1), to = Math.min(points.length - 1, Math.ceil(b) + 1);
    const zero = y(0), plotW = W - L - R, bottomY = H - B;
    // continuous stretches only: a missing evaluation cuts the curve
    const runs: [number, number][][] = [];
    for (let i = from; i <= to; i++) {
      const v = points[i].value;
      if (v === null) { runs.push([]); continue; }
      if (!runs.length) runs.push([]);
      runs[runs.length - 1].push([x(i), y(v)]);
    }
    const shapes = runs.filter((r) => r.length).map((r, k) => {
      const pts = decimate(r, Math.max(80, Math.round(W / 2)));
      if (pts.length === 1) return <circle key={k} cx={pts[0][0]} cy={pts[0][1]} r="2.5" fill="#d8ccff" />;
      const line = smooth(pts);
      const area = `${line} L${pts[pts.length - 1][0]},${zero} L${pts[0][0]},${zero} Z`;
      return (
        <g key={k}>
          <path d={area} fill={WHITE} fillOpacity=".5" clipPath={`url(#${id}u)`} />
          <path d={area} fill={BLACK} fillOpacity=".55" clipPath={`url(#${id}d)`} />
          <path d={line} fill="none" stroke="#d8ccff" strokeWidth="2.2" strokeLinejoin="round" />
        </g>
      );
    });
    const step = niceStep(2 * limit);
    const ticks: number[] = [];
    for (let v = -Math.floor(limit / step) * step; v <= limit + 1e-9; v += step) ticks.push(+v.toFixed(3));
    const xEvery = Math.max(2, 2 * Math.round((b - a) / Math.max(3, W / 90) / 2));
    const xs: number[] = [];
    for (let i = Math.ceil(a / xEvery) * xEvery; i <= b; i += xEvery) if (i > 0 && x(i) < W - 18) xs.push(i);
    const cell = Math.max(1, plotW / (b - a || 1));
    const gaps = points.slice(from, to + 1).filter((p) => p.kind === 'missing' || p.kind === 'pending');
    const pendingFrom = points.findIndex((p) => p.kind === 'pending');
    return (
      <>
        <defs>
          <clipPath id={`${id}p`}><rect x={L} y="0" width={Math.max(0, plotW)} height={bottomY} /></clipPath>
          <clipPath id={`${id}u`}><rect x={L} y="0" width={Math.max(0, plotW)} height={Math.max(0, zero)} /></clipPath>
          <clipPath id={`${id}d`}><rect x={L} y={zero} width={Math.max(0, plotW)} height={Math.max(0, bottomY - zero)} /></clipPath>
          <pattern id={`${id}h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#5b5288" strokeWidth="2" /></pattern>
        </defs>
        {/* mate bands: beyond the pawn scale, never mistaken for an evaluation */}
        <rect x={L} y={y(top)} width={plotW} height={y(limit) - y(top)} fill={WHITE} opacity=".07" />
        <rect x={L} y={y(-limit)} width={plotW} height={y(bottom) - y(-limit)} fill={BLACK} opacity=".12" />
        <text x={L - 5} y={(y(top) + y(limit)) / 2 + 4} textAnchor="end" fontSize="10.5" fontWeight="700" fill="#c9c5dc">Mat</text>
        <text x={L - 5} y={(y(bottom) + y(-limit)) / 2 + 4} textAnchor="end" fontSize="10.5" fontWeight="700" fill="#b79cff">Mat</text>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#7a7397' : '#2a2448'} strokeWidth={v === 0 ? 1.4 : 1} strokeDasharray={Math.abs(v) === limit ? '3 4' : undefined} />{(Math.abs(v) < limit || y(-limit) - y(-top) > 30) && <text x={L - 5} y={y(v) + 4} textAnchor="end" fontSize="10.5" fill="#8b86a6">{v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0'}</text>}</g>)}
        {xs.map((i) => <text key={i} x={x(i)} y={H - 4} textAnchor="middle" fontSize="10.5" fill="#7d7898">{Math.ceil(i / 2)}</text>)}
        <g clipPath={`url(#${id}p)`}>
          {zones.map((z, k) => k > 0 && z.from >= a && z.from <= b && <g key={z.label}><line x1={x(z.from)} x2={x(z.from)} y1={T} y2={bottomY} stroke="#3d3566" strokeDasharray="1 3" /><text x={x(z.from) + 4} y={T + 11} fontSize="10" fill="#7d7898">{z.label}</text></g>)}
          {gaps.map((p) => <rect key={p.ply} x={x(p.ply) - cell / 2} y={T} width={cell} height={bottomY - T} fill={`url(#${id}h)`} opacity=".6"><title>{p.kind === 'pending' ? 'Pas encore analysé' : 'Position non évaluée'}</title></rect>)}
          {shapes}
          {marks.map((m, k) => {
            const p = points[m.ply];
            if (!p || p.value === null || m.ply < a || m.ply > b) return null;
            const cx = x(m.ply), cy = y(p.value);
            return m.shape === 'ring'
              ? <circle key={k} cx={cx} cy={cy} r={m.size + 3} fill="none" stroke={m.color} strokeWidth="2"><title>{m.title}</title></circle>
              : m.shape === 'star'
                ? <path key={k} d={`M${cx},${cy - m.size - 1} l${m.size},${m.size + 1} l${-m.size},${m.size + 1} l${-m.size},${-m.size - 1}z`} fill={m.color} stroke="#120e26" strokeWidth="1.5"><title>{m.title}</title></path>
                : <circle key={k} cx={cx} cy={cy} r={m.size} fill={m.color} stroke="#120e26" strokeWidth="1.5"><title>{m.title}</title></circle>;
          })}
        </g>
        {pendingFrom > 0 && pendingFrom <= b && <text x={Math.max(x(pendingFrom), L) + 6} y={y(0) - 6} fontSize="11" fill="#b8b2d4">Pas encore analysé</text>}
        {/* who stands better, position by position */}
        <g transform={`translate(0 ${bottomY + 3})`}>
          {points.slice(from, to + 1).map((p) => {
            const s = sideOf(p.win);
            return <rect key={p.ply} x={x(p.ply) - cell / 2} width={cell + 0.5} height={RIBBON} fill={s === null ? `url(#${id}h)` : s === 'w' ? WHITE : s === 'b' ? BLACK : EVEN} />;
          })}
          {dyn.changes.filter((c) => c.ply >= a && c.ply <= b).map((c) => <path key={c.ply} d={`M${x(c.ply) - 4},${-1} l4,-5 l4,5z`} fill="#f9ad5b"><title>{`L’avantage passe aux ${c.to === 'w' ? 'Blancs' : 'Noirs'}`}</title></path>)}
        </g>
      </>
    );
  }, [points, marks, dyn, zones, a, b, W, H, limit, band]);

  const paint = () => {
    const at = hover.current ?? cursor, p = points[at];
    const c = caret.current;
    if (c) {
      const visible = !!p && at >= a && at <= b;
      c.style.visibility = visible ? 'visible' : 'hidden';
      if (visible) c.style.transform = `translate3d(${(x(at) / W) * 100}%,0,0)`;
      if (dot.current) { dot.current.style.display = p && p.value !== null ? '' : 'none'; if (p?.value != null) dot.current.style.top = `${(y(p.value) / H) * 100}%`; }
    }
    const m = at > 0 ? moves[at - 1] : undefined;
    const write = (e: HTMLElement | null, t: string) => { if (e && e.textContent !== t) e.textContent = t; };
    write(readMove.current, at === 0 ? 'Position de départ' : m ? `${labels[at - 1]} · ${CAT[m.category].label}` : `Demi-coup ${at}`);
    write(readEval.current, describe(p));
  };
  useLayoutEffect(paint);
  const setHover = (i: number | null) => { if (hover.current !== i) { hover.current = i; paint(); } };

  if (points.filter((p) => p.value !== null).length < 1) return <p className="py-6 text-center text-sm text-zinc-400">Aucune position évaluée pour l’instant : la courbe apparaîtra avec l’analyse.</p>;

  const down = (e: React.PointerEvent) => {
    svg.current!.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, e.clientX);
    const xs = [...pointers.current.values()];
    if (xs.length === 2) drag.current = { x: (xs[0] + xs[1]) / 2, view: [a, b], moved: true, mode: 'pinch', dist: Math.abs(xs[0] - xs[1]) || 1 };
    else drag.current = { x: e.clientX, view: [a, b], moved: false, mode: selecting || !zoomed || e.shiftKey ? 'select' : 'pan' };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, e.clientX);
    if (!d) { if (e.pointerType === 'mouse') setHover(nearest(e.clientX)); return; }
    const w = svg.current!.getBoundingClientRect().width, span = d.view[1] - d.view[0];
    if (d.mode === 'pinch') {
      const xs = [...pointers.current.values()];
      if (xs.length < 2) return;
      const next = (span * d.dist!) / (Math.abs(xs[0] - xs[1]) || 1), mid = (d.view[0] + d.view[1]) / 2;
      setView(clampView(mid - next / 2, mid + next / 2));
      return;
    }
    if (Math.abs(e.clientX - d.x) > 6) d.moved = true;
    if (!d.moved) return;
    if (d.mode === 'pan') setView(clampView(d.view[0] - ((e.clientX - d.x) / w) * span, d.view[1] - ((e.clientX - d.x) / w) * span));
    else setBox([indexAt(d.x), indexAt(e.clientX)]);
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (pointers.current.size || !d) return;
    drag.current = null;
    if (!d.moved) { setHover(null); onSelect(nearest(e.clientX)); }
    else if (d.mode === 'select' && box) {
      const [p, q] = [Math.min(...box), Math.max(...box)];
      if (q - p >= 1) setView(clampView(p, q));
      setSelecting(false);
    }
    setBox(null);
  };
  const small = '!px-2 !py-0.5 !text-xs';

  return (
    <figure ref={setEl} className="min-w-0" aria-label="Courbe d’avantage">
      <figcaption className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
        <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-sm" style={{ background: WHITE }} />Blancs mieux</span>
        <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-sm" style={{ background: BLACK }} />Noirs mieux</span>
        <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-full" style={{ background: CAT.blunder.color }} />erreurs</span>
        <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-full border-2 border-amber-400" />occasion manquée</span>
        <span className="ml-auto flex gap-1">
          <button className={`btn ${small}`} aria-label="Zoom avant" onClick={() => zoom(0.6, cursor)}>＋</button>
          <button className={`btn ${small}`} aria-label="Zoom arrière" onClick={() => zoom(1.7)}>－</button>
          {zoomed && <button className={`btn ${small}`} aria-label="Déplacer vers la gauche" onClick={() => pan(-(b - a) / 3)}>‹</button>}
          {zoomed && <button className={`btn ${small}`} aria-label="Déplacer vers la droite" onClick={() => pan((b - a) / 3)}>›</button>}
          {zoomed && <button className={`btn btn-primary ${small}`} onClick={() => setView(null)}>Reset zoom</button>}
        </span>
      </figcaption>
      <div className="relative overflow-hidden">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className={`block w-full cursor-crosshair select-none ${selecting || zoomed ? 'touch-none' : 'touch-pan-y'}`} role="img"
          aria-label={`${name}. Échelle ±${limit} pions, mats au-delà. ${curve.analysed}/${curve.total} coups évalués.`}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; pointers.current.clear(); setBox(null); }} onPointerLeave={() => setHover(null)}>
          {layer}
          {box && <rect x={x(Math.min(...box))} y={T} width={Math.abs(x(box[1]) - x(box[0]))} height={H - T - B} fill={BLACK} fillOpacity=".22" stroke={BLACK} />}
        </svg>
        <div ref={caret} aria-hidden="true" className="chart-caret pointer-events-none absolute inset-0">
          <i className="absolute w-0.5 -translate-x-1/2 bg-gold" style={{ top: `${(T / H) * 100}%`, bottom: `${((B - RIBBON - 3) / H) * 100}%`, left: 0 }} />
          <i ref={dot} className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-gold" style={{ left: 0 }} />
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 text-sm" aria-live="polite">
        <span ref={readMove} className="font-semibold" data-testid="curve-move" />
        <span ref={readEval} className="tabular-nums text-zinc-300" data-testid="curve-eval" />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {zones.map((z) => <button key={z.label} className={`btn ${small}`} onClick={() => setView(clampView(z.from, z.to))}>{z.label}</button>)}
        <button className={`btn ${small}`} aria-pressed={selecting} onClick={() => setSelecting(!selecting)}>Sélection</button>
        <span className="ml-auto text-[11px] text-zinc-500">{engine} · vu des Blancs{curve.missing.length ? ` · ${curve.missing.length} position(s) non évaluée(s)` : ''}{curve.analysed < curve.total ? ` · ${curve.total - curve.analysed} coup(s) pas encore analysé(s)` : ''}</span>
      </div>
    </figure>
  );
});
