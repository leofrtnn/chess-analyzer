/** The progress dashboard: rating, quality of play, comparison, profile, strengths, activity. Every figure links to its games. */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Game, Stats } from '../api/chesscom';
import { explore } from '../explore';
import { globalStats, type GlobalStats } from '../library/server';
import {
  activity, bandOf, bucketFor, findings, MIN_COMPARE, MIN_FINDINGS, PERF, PERIOD_FR, performance, profile, ratedCadences, ratingHistory, series, trends, verdict, vsOpponents,
  type BucketPoint, type Criterion, type Period, type PerfKey, type RatingHistory, type Selection, type Trend,
} from '../stats/progress';
import { factOf } from '../stats/series';
import { mean, rate, record, type Analyzed } from '../stats/stats';
import { stdev } from '../stats/style';
import { CADENCE_FR, PHASE_FR } from '../components/ui';
import { cellFor, comparable, sideFacts, type MetricKey, type ReferenceFile, type Spread } from '../references/model';

const DAY = 86400;
const VIOLET = '#9554fb', GOLD = '#f9ad5b', MINT = '#3ddc97', ROSE = '#f43f5e';
const day = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const short = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const f1 = (v: number | null, u = '', d = 1) => (v === null ? '—' : `${v.toFixed(d)}${u}`);
const signed = (v: number, d = 0) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(d)}`;
const RESULT = { win: 'victoire', loss: 'défaite', draw: 'nulle' } as const;

function useWidth<T extends HTMLElement>(initial = 600) {
  const [el, setEl] = useState<T | null>(null), [w, setW] = useState(initial);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(() => el.clientWidth && setW(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [setEl, w] as const;
}
const nice = (lo: number, hi: number, count = 4) => {
  const raw = (hi - lo) / count || 1, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
};

export function Chips<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex max-w-full overflow-x-auto rounded-lg border border-edge bg-ink p-0.5">
      {options.map(([v, l]) => <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)}
        className={`cursor-pointer whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${value === v ? 'bg-raised text-white ring-1 ring-violet' : 'text-zinc-400 hover:text-white'}`}>{l}</button>)}
    </div>
  );
}

const Section = ({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) => (
  <section aria-labelledby={id} className="border-t border-edge pt-6">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><h2 id={id} className="text-2xl">{title}</h2>{aside && <span className="text-xs text-zinc-500">{aside}</span>}</div>
    {children}
  </section>
);

/* ---------- rating ---------- */

function RatingChart({ h, from, to, onPoint, analysed }: { h: RatingHistory; from: number; to: number; onPoint: (id: string) => void; analysed: Set<string> }) {
  const [ref, W] = useWidth<HTMLDivElement>(), H = 280, L = 44, R = 12, T = 12, B = 26;
  const tip = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  // on a touch screen the first tap shows the game, the second opens it
  const shown = useRef<number | null>(null);
  const pts = h.points;
  const lo0 = Math.min(...pts.map((p) => Math.min(p.rating, p.before ?? p.rating))), hi0 = Math.max(...pts.map((p) => p.rating));
  const pad = Math.max(15, (hi0 - lo0) * 0.12), lo = Math.floor((lo0 - pad) / 10) * 10, hi = Math.ceil((hi0 + pad) / 10) * 10;
  const start = Math.min(from, pts[0].time), end = Math.max(to, pts.at(-1)!.time);
  const x = (t: number) => L + ((t - start) / (end - start || 1)) * (W - L - R), y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  // a step line: the rating only changes when a game is played; cut where nothing was played for two weeks
  const cuts = new Set(h.gaps.map(([, b]) => b));
  let d = '';
  pts.forEach((p, i) => { d += i === 0 || cuts.has(i) ? `M${x(p.time)},${y(p.before ?? p.rating)} V${y(p.rating)}` : ` H${x(p.time)} V${y(p.rating)}`; });
  const ticks = nice(lo, hi), xt = nice(start, end, Math.max(2, Math.floor(W / 140)));
  const near = (cx: number) => pts.reduce((b, p, i) => (Math.abs(x(p.time) - cx) < Math.abs(x(pts[b].time) - cx) ? i : b), 0);
  const p = hover === null ? null : pts[hover];
  return (
    <div ref={ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full cursor-crosshair select-none touch-pan-y" role="img" aria-label={`Classement ${CADENCE_FR[h.cadence] ?? h.cadence} : ${pts.length} parties, de ${h.first} à ${h.last}`}
        onPointerMove={(e) => { if (e.pointerType !== 'mouse') return; const r = e.currentTarget.getBoundingClientRect(); setHover(near(((e.clientX - r.left) / r.width) * W)); }}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        onPointerUp={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = near(((e.clientX - r.left) / r.width) * W); if (e.pointerType === 'mouse' || shown.current === i) onPoint(pts[i].id); else { shown.current = i; setHover(i); } }}>
        <defs><pattern id="rgap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#3b2f6b" strokeWidth="2" /></pattern>
          <linearGradient id="rfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={VIOLET} stopOpacity=".28" /><stop offset="1" stopColor={VIOLET} stopOpacity="0" /></linearGradient></defs>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#2a2448" /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#8b86a6">{Math.round(v)}</text></g>)}
        {xt.map((t) => <text key={t} x={x(t)} y={H - 7} textAnchor="middle" fontSize="11" fill="#7d7898">{short(t)}</text>)}
        {pts[0].time - start > 3 * DAY && <g><rect x={L} y={T} width={x(pts[0].time) - L} height={H - T - B} fill="url(#rgap)" opacity=".7" /><text x={(L + x(pts[0].time)) / 2} y={T + 16} textAnchor="middle" fontSize="11" fill="#a49fba">aucune partie chargée</text></g>}
        {h.gaps.map(([a, b]) => <g key={b}><rect x={x(pts[a].time)} y={T} width={x(pts[b].time) - x(pts[a].time)} height={H - T - B} fill="url(#rgap)" opacity=".6" /><text x={(x(pts[a].time) + x(pts[b].time)) / 2} y={T + 16} textAnchor="middle" fontSize="10.5" fill="#a49fba">{Math.round((pts[b].time - pts[a].time) / DAY)} j sans partie</text></g>)}
        {h.best && <line x1={L} x2={W - R} y1={y(h.best.rating)} y2={y(h.best.rating)} stroke={GOLD} strokeDasharray="2 5" opacity=".7" />}
        <path d={d} fill="none" stroke="#d8ccff" strokeWidth="2.2" strokeLinejoin="round" />
        {pts.length <= 400 && pts.map((q, i) => <circle key={q.id} cx={x(q.time)} cy={y(q.rating)} r={i === hover ? 5 : 2.4} fill={q.result === 'win' ? MINT : q.result === 'loss' ? ROSE : '#94a3b8'} stroke="#120e26" strokeWidth="1" />)}
        {p && <line x1={x(p.time)} x2={x(p.time)} y1={T} y2={H - B} stroke={GOLD} strokeWidth="1" />}
      </svg>
      {p && (
        <div ref={tip} role="status" className="pointer-events-none absolute top-2 z-10 w-56 rounded-lg border border-edge bg-raised p-2 text-xs shadow-xl" style={{ left: Math.max(0, Math.min(W - 228, x(p.time) - 112)) }}>
          <b className="block text-sm">{p.rating}{p.before !== undefined && <span className={p.rating >= p.before ? 'text-mint' : 'text-rose-300'}> ({signed(p.rating - p.before)})</span>}</b>
          <span className="block text-zinc-300">{day(p.time)} · {RESULT[p.result]}</span>
          <span className="block text-zinc-400">contre {p.opponent} ({p.opponentRating})</span>
          <span className="block text-electric">{analysed.has(p.id) ? 'Touchez ou cliquez pour ouvrir le bilan' : 'Pas encore analysée : touchez pour la retrouver'}</span>
        </div>
      )}
    </div>
  );
}

/* ---------- small charts ---------- */

function Mini({ points, unit, min, max, higher, onPick, name, gap }: { points: BucketPoint[]; unit: string; min?: number; max?: number; higher: boolean; onPick: (p: BucketPoint) => void; name: string; gap: number }) {
  const [ref, W] = useWidth<HTMLDivElement>(320), H = 120, L = 34, R = 6, T = 8, B = 18;
  const [hover, setHover] = useState<number | null>(null);
  const shown = useRef<number | null>(null);
  const vals = points.map((p) => p.value).filter((v): v is number => v !== null);
  if (vals.length < 2) return <p className="py-8 text-center text-xs text-zinc-500">Il faut au moins deux périodes avec des parties.</p>;
  let lo = min ?? Math.min(...vals), hi = max ?? Math.max(...vals);
  if (min === undefined || max === undefined) { const pad = (hi - lo) * 0.15 || 1; if (min === undefined) lo -= pad; if (max === undefined) hi += pad; }
  const x = (i: number) => L + (points.length > 1 ? (i / (points.length - 1)) * (W - L - R) : (W - L - R) / 2), y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  // only neighbouring periods are joined: a day, week or month without games, or without a value, cuts the line
  let d = '';
  points.forEach((p, i) => { if (p.value === null) return; const join = i > 0 && points[i - 1].value !== null && p.time - points[i - 1].time <= gap; d += `${join ? 'L' : 'M'}${x(i)},${y(p.value)}`; });
  const ticks = nice(lo, hi, 2);
  const p = hover === null ? null : points[hover];
  const pick = (cx: number) => Math.max(0, Math.min(points.length - 1, Math.round(((cx - L) / (W - L - R)) * (points.length - 1))));
  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full cursor-pointer select-none touch-pan-y" role="img" aria-label={name}
        onPointerMove={(e) => { if (e.pointerType !== 'mouse') return; const r = e.currentTarget.getBoundingClientRect(); setHover(pick(((e.clientX - r.left) / r.width) * W)); }} onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        onPointerUp={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = pick(((e.clientX - r.left) / r.width) * W); if (e.pointerType === 'mouse' || shown.current === i) onPick(points[i]); else { shown.current = i; setHover(i); } }}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#2a2448" /><text x={L - 4} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill="#7d7898">{+v.toFixed(1)}</text></g>)}
        <text x={L} y={H - 4} fontSize="10" fill="#7d7898">{points[0].label}</text>
        <text x={W - R} y={H - 4} fontSize="10" fill="#7d7898" textAnchor="end">{points.at(-1)!.label}</text>
        <path d={d} fill="none" stroke={higher ? '#c4b5fd' : '#fda4af'} strokeWidth="2" strokeLinejoin="round" />
        {points.map((q, i) => q.value !== null && <circle key={q.time} cx={x(i)} cy={y(q.value)} r={i === hover ? 4.5 : q.n >= 3 ? 2.6 : 1.8} fill={q.n >= 3 ? '#e9e3ff' : 'none'} stroke="#e9e3ff" strokeWidth="1.2" />)}
        {p && p.value !== null && <line x1={x(hover!)} x2={x(hover!)} y1={T} y2={H - B} stroke={GOLD} />}
      </svg>
      <p className="min-h-4 text-[11px] text-zinc-400">{p ? `${p.label} : ${p.value === null ? 'pas de donnée' : `${+p.value.toFixed(1)}${unit}`} · ${p.n} partie(s) · touchez pour les voir` : ''}</p>
    </div>
  );
}

function Delta({ t }: { t?: Trend }) {
  if (!t || t.dir === null) return null;
  const p = PERF[t.key], d = t.now! - t.before!;
  const color = t.dir === 'better' ? 'text-mint' : t.dir === 'worse' ? 'text-rose-300' : 'text-zinc-400';
  return <span className={`text-xs ${color}`} title={t.basis}>{t.dir === 'stable' ? 'stable' : t.dir === 'better' ? '▲ mieux' : '▼ moins bien'} ({signed(d, 1)}{p.unit})</span>;
}

function Results({ points, onPick }: { points: { label: string; ids: string[]; w: number; d: number; l: number }[]; onPick: (ids: string[], label: string) => void }) {
  if (points.length < 2) return <p className="py-8 text-center text-xs text-zinc-500">Il faut au moins deux périodes avec des parties.</p>;
  return (
    <div>
      <div className="flex h-[102px] items-end gap-px" role="img" aria-label="Victoires, nulles et défaites par période">
        {points.slice(-60).map((p) => {
          const n = p.w + p.d + p.l || 1;
          return <button key={p.label + p.ids[0]} type="button" title={`${p.label} : ${p.w} V · ${p.d} N · ${p.l} D`} onClick={() => onPick(p.ids, p.label)} className="flex h-full min-w-0 flex-1 cursor-pointer flex-col-reverse overflow-hidden rounded-sm hover:opacity-80">
            <i style={{ height: `${(100 * p.w) / n}%`, background: MINT }} /><i style={{ height: `${(100 * p.d) / n}%`, background: '#64748b' }} /><i style={{ height: `${(100 * p.l) / n}%`, background: ROSE }} />
          </button>;
        })}
      </div>
      <p className="mt-1 flex justify-between text-[10px] text-zinc-500"><span>{points.at(-60)?.label ?? points[0].label}</span><span>{points.at(-1)!.label}</span></p>
      <p className="h-4 text-[11px] text-zinc-400"><i className="mr-1 inline-block size-2 rounded-sm" style={{ background: MINT }} />victoires <i className="mx-1 inline-block size-2 rounded-sm bg-slate-500" />nulles <i className="mx-1 inline-block size-2 rounded-sm" style={{ background: ROSE }} />défaites</p>
    </div>
  );
}

/* ---------- comparisons ---------- */

function Versus({ label, me, other, unit, higher, n, note, scale }: { label: string; me: number | null; other: number | null; unit: string; higher: boolean; n: string; note?: string; scale: number }) {
  const pos = (v: number) => `${Math.max(0, Math.min(100, (100 * v) / scale))}%`;
  const better = me !== null && other !== null && Math.abs(me - other) >= scale * 0.01 ? ((me > other) === higher ? 'mint' : 'rose') : 'zinc';
  return (
    <li className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-x-3 gap-y-0.5 py-2 max-sm:grid-cols-[1fr_auto]">
      <span className="text-sm text-zinc-300">{label}</span>
      <span className="relative h-2 rounded-full bg-edge max-sm:col-span-2 max-sm:row-start-2">
        {other !== null && <i className="absolute -top-1 h-4 w-1 -translate-x-1/2 rounded bg-zinc-400" style={{ left: pos(other) }} title={`Référence : ${f1(other, unit)}`} />}
        {me !== null && <i className="absolute -top-1.5 size-5 -translate-x-1/2 rounded-full border-2 border-ink" style={{ left: pos(me), background: better === 'mint' ? MINT : better === 'rose' ? ROSE : VIOLET }} title={`Toi : ${f1(me, unit)}`} />}
      </span>
      <span className="text-right text-sm tabular-nums"><b>{f1(me, unit)}</b> <span className="text-zinc-500">/ {f1(other, unit)}</span></span>
      <span className="col-span-3 text-[11px] text-zinc-500 max-sm:col-span-2">{n}{note ? ` · ${note}` : ''}</span>
    </li>
  );
}

/* ---------- rating-band references ---------- */

let referenceFile: Promise<ReferenceFile | null> | null = null;
const loadReference = () => (referenceFile ??= fetch('references/elo-bands.json').then((r) => (r.ok ? r.json() : null), () => null).catch(() => null));
const REF_ROWS: [MetricKey, string, string, boolean, number][] = [
  ['accuracy', 'Précision', ' %', true, 100], ['errors', 'Erreurs et gaffes / partie', '', false, 4], ['blunders', 'Gaffes / partie', '', false, 2],
  ['cpLoss', 'Perte moyenne par coup', ' cp', false, 200], ['quality', 'Coups excellents ou meilleurs', ' %', true, 100],
  ['opening', 'Précision en ouverture', ' %', true, 100], ['middlegame', 'Précision en milieu de jeu', ' %', true, 100], ['endgame', 'Précision en finale', ' %', true, 100],
];

function RefRow({ label, me, s, unit, higher, scale }: { label: string; me: number | null; s?: Spread; unit: string; higher: boolean; scale: number }) {
  const pos = (v: number) => `${Math.max(0, Math.min(100, (100 * v) / scale))}%`;
  const inside = me !== null && s && me >= s.q1 && me <= s.q3;
  const tone = me === null || !s ? VIOLET : inside ? '#c4b5fd' : (me > s.median) === higher ? MINT : ROSE;
  return (
    <li className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-x-3 gap-y-0.5 py-2 max-sm:grid-cols-[1fr_auto]">
      <span className="text-sm text-zinc-300">{label}</span>
      <span className="relative h-2 rounded-full bg-edge max-sm:col-span-2 max-sm:row-start-2">
        {s && <i className="absolute inset-y-0 rounded-full bg-zinc-500/60" style={{ left: pos(s.q1), width: `calc(${pos(s.q3)} - ${pos(s.q1)})` }} title={`La moitié des joueurs de la tranche : ${f1(s.q1, unit)} à ${f1(s.q3, unit)}`} />}
        {s && <i className="absolute -top-1 h-4 w-1 -translate-x-1/2 rounded bg-zinc-200" style={{ left: pos(s.median) }} title={`Médiane : ${f1(s.median, unit)}`} />}
        {me !== null && <i className="absolute -top-1.5 size-5 -translate-x-1/2 rounded-full border-2 border-ink" style={{ left: pos(me), background: tone }} />}
      </span>
      <span className="text-right text-sm tabular-nums"><b>{f1(me, unit)}</b> <span className="text-zinc-500">/ {s ? f1(s.median, unit) : 'données insuffisantes'}</span></span>
    </li>
  );
}

/** Me against validated rating-band references, on my analyses made with the same engine and depth only. */
export function Reference({ analyzed, rating, cadence, color = 'all' }: { analyzed: Analyzed[]; rating: number | null; cadence: string; color?: 'all' | 'w' | 'b' }) {
  const [file, setFile] = useState<ReferenceFile | null | undefined>(undefined);
  useEffect(() => { let live = true; void loadReference().then((f) => live && setFile(f)); return () => { live = false; }; }, []);
  const found = file === undefined ? null : cellFor(file, rating, cadence, color);
  const mine = useMemo(() => (file ? analyzed.filter((a) => a.game.timeClass === cadence && (color === 'all' || a.game.color === color) && !comparable(a.analysis, file.method)) : []), [file, analyzed, cadence, color]);
  const me = useMemo(() => {
    const facts = mine.map((a) => sideFacts(a.analysis, a.game.color, { fp: a.game.id, player: 'me', rating: a.game.rating, opponentRating: a.game.opponentRating, cadence: cadence as 'blitz', date: a.game.endTime, depth: 0, result: a.game.result }));
    const avg = (pick: (f: (typeof facts)[number]) => number | null) => mean(facts.map(pick).filter((x): x is number => x !== null));
    return { accuracy: avg((f) => f.accuracy), errors: avg((f) => f.errors), blunders: avg((f) => f.blunders), cpLoss: avg((f) => f.cpLoss), quality: avg((f) => f.quality), opening: avg((f) => f.phases[0]), middlegame: avg((f) => f.phases[1]), endgame: avg((f) => f.phases[2]) } as Record<MetricKey, number | null>;
  }, [mine]);
  if (file === undefined) return null;
  if (!found || 'missing' in found) return <p className="rounded-lg border border-edge p-3 text-sm text-zinc-400" data-testid="reference-status"><b className="text-zinc-200">Références par tranche Elo : données insuffisantes.</b> {found && 'missing' in found ? found.missing : ''}</p>;
  const c = found.cell;
  return (
    <div data-testid="reference-status">
      <h3 className="mb-1 font-display text-lg">Moi face aux joueurs Chess.com {c.bandLabel} en {(CADENCE_FR[cadence] ?? cadence).toLowerCase()}{color === 'w' ? ', avec les Blancs' : color === 'b' ? ', avec les Noirs' : ''}</h3>
      <p className="mb-2 text-xs text-zinc-500">{c.players} joueurs · {c.games} parties · du {day(c.from)} au {day(c.to)} · {file!.source} · {file!.method.engine}, profondeur {file!.method.depth} · chaque joueur pèse autant (médiane des moyennes par joueur). {file!.method.note}</p>
      {mine.length < MIN_COMPARE ? <p className="text-sm text-zinc-400">Il faut {MIN_COMPARE} de vos parties en {(CADENCE_FR[cadence] ?? cadence).toLowerCase()} analysées avec {file!.method.engine} en profondeur Standard ({mine.length} pour l’instant). Les autres analyses ne sont pas comparables.</p> : (
        <ul className="divide-y divide-edge/60" aria-label="Moi face à la référence de ma tranche">
          {REF_ROWS.map(([k, label, unit, higher, scale]) => <RefRow key={k} label={label} me={me[k]} s={c.metrics[k]} unit={unit} higher={higher} scale={k === 'cpLoss' ? Math.max(scale, (c.metrics.cpLoss?.q3 ?? 0) * 1.5) : scale} />)}
        </ul>
      )}
      <p className="mt-1 text-xs text-zinc-500">Trait blanc : médiane de la tranche. Zone grise : la moitié centrale des joueurs. Votre point est calculé sur {mine.length} partie(s) analysée(s) avec le même moteur et la même profondeur.</p>
    </div>
  );
}

export function Others({ analyzed, rating, cadence }: { analyzed: Analyzed[]; rating: number | null; cadence: string }) {
  const opp = useMemo(() => vsOpponents(analyzed), [analyzed]);
  const [base, setBase] = useState<GlobalStats | null | undefined>(undefined);
  useEffect(() => { let live = true; void globalStats().then((g) => live && setBase(g), () => live && setBase(null)); return () => { live = false; }; }, []);
  const band = rating ? bandOf(rating) : null;
  const shared = base && band ? base.bands.find((b) => b.band === band.label && b.games >= 200) : undefined;
  const span = analyzed.length ? `${short(analyzed[0].game.endTime)} → ${short(analyzed.at(-1)!.game.endTime)}` : '';
  return (
    <div className="space-y-6">
      <div className="grid gap-4 text-sm sm:grid-cols-3">
        <div className="border-l-2 border-violet pl-3"><b className="block">Mes adversaires</b><span className="text-xs text-zinc-400">{opp ? `Mêmes parties, même moteur, même profondeur · ${opp.games} parties · ${span} · adversaires de ${opp.rating.low} à ${opp.rating.high}` : `Disponible à partir de ${MIN_COMPARE} parties analysées.`}</span></div>
        <div className="border-l-2 border-edge pl-3"><b className="block">Utilisateurs NeuilleChess{band ? ` (${band.label})` : ''}</b><span className="text-xs text-zinc-400">{shared ? `Base commune · ${shared.games} parties-joueur · toutes cadences` : base === undefined ? 'Vérification…' : 'Pas encore disponible : la base commune n’est pas activée ou compte moins de 200 parties dans cette tranche.'}</span></div>
        <div className="border-l-2 border-edge pl-3"><b className="block">Références par tranche Elo</b><span className="text-xs text-zinc-400">Échantillon de parties publiques Chess.com analysées par NeuilleChess. Ce n’est pas une moyenne mondiale.</span></div>
      </div>
      <p className="text-xs text-zinc-500"><b className="text-zinc-400">Moyenne mondiale</b> : non disponible, aucune source publique ne donne ces mesures avec ce moteur et cette méthode.</p>
      <h3 className="font-display text-lg">Moi face à mes adversaires</h3>
      {!opp ? <p className="text-sm text-zinc-500">Analysez au moins {MIN_COMPARE} parties pour comparer votre jeu à celui de vos adversaires.</p> : (
        <ul className="-mt-4 divide-y divide-edge/60" aria-label="Moi face à mes adversaires">
          <Versus label="Précision" me={opp.me.accuracy} other={opp.them.accuracy} unit=" %" higher scale={100} n={`${opp.games} parties`} />
          {shared && <Versus label="Précision (base de ma tranche)" me={opp.me.accuracy} other={shared.accuracy} unit=" %" higher scale={100} n={`base commune, ${shared.games} parties-joueur`} />}
          <Versus label="Erreurs et gaffes / partie" me={opp.me.errors} other={opp.them.errors} unit="" higher={false} scale={Math.max(4, (opp.me.errors ?? 0) * 1.4, (opp.them.errors ?? 0) * 1.4)} n={`${opp.games} parties`} />
          <Versus label="Gaffes / partie" me={opp.me.blunders} other={opp.them.blunders} unit="" higher={false} scale={Math.max(2, (opp.me.blunders ?? 0) * 1.4, (opp.them.blunders ?? 0) * 1.4)} n={`${opp.games} parties`} />
          <Versus label="Classement" me={opp.rating.me} other={opp.rating.them} unit="" higher scale={Math.max(opp.rating.me ?? 0, opp.rating.them ?? 0) * 1.15 || 1} n="classements Chess.com au moment des parties" />
          {opp.score && <Versus label="Score réel / attendu" me={(100 * opp.score.actual) / opp.score.n} other={(100 * opp.score.expected) / opp.score.n} unit=" %" higher scale={100} n={`${opp.score.n} parties classées`} note="attendu d’après l’écart de classement (formule Elo)" />}
          {([0, 1, 2] as const).map((i) => <Versus key={i} label={`Précision ${PHASE_FR[(['opening', 'middlegame', 'endgame'] as const)[i]].toLowerCase()}`} me={opp.me.phases[i]} other={opp.them.phases[i]} unit=" %" higher scale={100} n={opp.me.phases[i] === null ? 'moins de 20 coups : non calculé' : 'coups de cette phase'} />)}
          <Versus label="Régularité (écart-type)" me={opp.me.regularity} other={opp.them.regularity} unit=" pt" higher={false} scale={Math.max(20, (opp.me.regularity ?? 0) * 1.4, (opp.them.regularity ?? 0) * 1.4)} n="plus bas = plus régulier" />
          {opp.cadences.map((c) => <Versus key={c.cadence} label={`Précision en ${(CADENCE_FR[c.cadence] ?? c.cadence).toLowerCase()}`} me={c.me} other={c.them} unit=" %" higher scale={100} n={c.me === null ? `${c.n} parties : il en faut ${MIN_COMPARE}` : `${c.n} parties`} />)}
        </ul>
      )}
      <p className="text-xs text-zinc-500">Point : toi. Trait gris : la moyenne de tes adversaires. Vert : mieux que la référence, rouge : moins bien. Les adversaires ne sont pas « la moyenne mondiale » : ce sont les joueurs que Chess.com t’a opposés, de niveau proche.</p>
      <Reference analyzed={analyzed} rating={rating} cadence={cadence} />
    </div>
  );
}

/* ---------- profile ---------- */

function CriterionRow({ c }: { c: Criterion }) {
  const link = c.spots.length ? () => explore({ title: `${c.label} : coups concernés`, spots: c.spots }) : c.ids.length ? () => explore({ title: `${c.label} : parties concernées`, ids: c.ids }) : null;
  return (
    <li className={`grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-x-3 gap-y-0.5 py-2 max-sm:grid-cols-[1fr_auto] ${c.enough ? '' : 'opacity-55'}`}>
      <b className="font-medium">{c.label}</b>
      <span className="relative h-2.5 rounded-full bg-edge max-sm:col-span-2 max-sm:row-start-2" role="img" aria-label={`${c.label} : ${c.display}`}>
        {c.value !== null && <i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, c.value)}%`, background: `linear-gradient(90deg, ${VIOLET}, #c4b5fd)` }} />}
      </span>
      <span className="text-right text-sm tabular-nums">{c.display}{link && c.enough && <button type="button" className="ml-2 cursor-pointer text-xs text-electric underline underline-offset-2" onClick={link}>voir</button>}</span>
      <span className="col-span-3 text-[11px] text-zinc-500 max-sm:col-span-2">{c.definition} Base : {c.sample}{c.enough ? `, ${c.games} partie(s)` : ' (insuffisant)'}.</span>
    </li>
  );
}

/* ---------- activity ---------- */

function Calendar({ days, onDay }: { days: { time: number; n: number; ids: string[] }[]; onDay: (d: { time: number; ids: string[] }) => void }) {
  const shown = days.slice(-371);
  const first = shown[0], lead = first ? (new Date(first.time * 1000).getDay() + 6) % 7 : 0;
  const cells = [...Array(lead).fill(null), ...shown] as ({ time: number; n: number; ids: string[] } | null)[];
  const max = Math.max(1, ...shown.map((d) => d.n));
  const tone = (n: number) => (n ? `color-mix(in oklab, ${VIOLET} ${25 + (75 * n) / max}%, #1b1636)` : '#1f1a3d');
  const cols = Math.ceil(cells.length / 7);
  return (
    <div className="overflow-x-auto pb-1">
      <div className="grid w-max grid-flow-col grid-rows-7 gap-[3px]" style={{ gridTemplateColumns: `repeat(${cols}, 13px)` }} role="grid" aria-label="Parties par jour">
        {cells.map((d, i) => d ? <button key={d.time} type="button" disabled={!d.n} title={`${day(d.time)} : ${d.n} partie(s)`} aria-label={`${day(d.time)} : ${d.n} partie(s)`} onClick={() => onDay(d)}
          className="size-[13px] rounded-[3px] enabled:cursor-pointer enabled:hover:ring-1 enabled:hover:ring-gold" style={{ background: tone(d.n) }} /> : <i key={`e${i}`} />)}
      </div>
      {days.length > shown.length && <p className="mt-1 text-[11px] text-zinc-500">Calendrier limité aux 53 dernières semaines de la période.</p>}
    </div>
  );
}

const Split = ({ parts }: { parts: { label: string; n: number; color: string; onClick?: () => void }[] }) => {
  const total = parts.reduce((s, p) => s + p.n, 0) || 1;
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full">{parts.map((p) => <button key={p.label} type="button" title={`${p.label} : ${p.n}`} onClick={p.onClick} disabled={!p.onClick} className="enabled:cursor-pointer" style={{ width: `${(100 * p.n) / total}%`, background: p.color }} />)}</div>
      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-zinc-400">{parts.map((p) => <span key={p.label}><i className="mr-1 inline-block size-2 rounded-sm" style={{ background: p.color }} />{p.label} {p.n} ({Math.round((100 * p.n) / total)} %)</span>)}</p>
    </div>
  );
};

/* ---------- the page ---------- */

export const ProgressDashboard = memo(function ProgressDashboard({ sel, period, cadence, stats, allGames, onOpen, onNeed, loading }: {
  sel: Selection; period: Period; cadence: string; stats: Stats; allGames: Game[]; loading: boolean;
  onOpen: (id: string, ply?: number) => void; onNeed: (days: number | null) => void;
}) {
  const cadences = useMemo(() => ratedCadences(sel.games), [sel.games]);
  const [picked, setPicked] = useState('');
  const rc = cadence !== 'all' ? cadence : cadences.find((c) => c.cadence === picked)?.cadence ?? cadences[0]?.cadence ?? '';
  const history = useMemo(() => (rc ? ratingHistory(sel.games, rc) : null), [sel.games, rc]);
  const tr = useMemo(() => trends(sel, period), [sel, period]);
  const v = useMemo(() => verdict(history, tr), [history, tr]);
  const perf = useMemo(() => performance(sel.games, sel.analyzed), [sel]);
  const from = sel.from ?? sel.to, b = bucketFor(Math.min(from, sel.analyzed[0]?.game.endTime ?? from), sel.to);
  const charts = useMemo(() => {
    const avg = (pick: (a: Analyzed) => number | null) => (l: Analyzed[]) => mean(l.map(pick).filter((x): x is number => x !== null));
    const acc = (a: Analyzed) => factOf(a).accuracy;
    const byId = new Map(sel.games.map((g) => [g.id, g]));
    return {
      accuracy: series(sel.analyzed, b, avg(acc)),
      errors: series(sel.analyzed, b, avg((a) => factOf(a).blunders + factOf(a).mistakes)),
      cpLoss: series(sel.analyzed, b, avg((a) => factOf(a).cpLoss)),
      regularity: series(sel.analyzed, b, (l) => { const x = l.map(acc).filter((y): y is number => y !== null); return x.length >= 3 ? stdev(x) : null; }),
      quality: series(sel.analyzed, b, (l) => { const ms = l.flatMap((a) => a.analysis.moves.filter((m) => m.color === a.game.color)); return rate(ms.filter((m) => ['best', 'excellent', 'great', 'brilliant'].includes(m.category)).length, ms.length); }),
      results: series(sel.games, b, () => 0).map((p) => { const gs = p.ids.map((id) => byId.get(id)!), r = record(gs); return { label: p.label, ids: p.ids, w: r.win, d: r.draw, l: r.loss }; }),
    };
  }, [sel, b]);
  const gapOf = (b === 'day' ? 1.5 : b === 'week' ? 8 : 32) * DAY;
  const crit = useMemo(() => profile(sel.analyzed), [sel.analyzed]);
  const found = useMemo(() => findings(sel.games, sel.analyzed), [sel]);
  // days before the oldest loaded game are unknown, not days off
  const actFrom = Math.max(from, sel.loadedFrom ?? from);
  const act = useMemo(() => activity(sel.games, actFrom, sel.to), [sel.games, actFrom, sel.to]);
  const trendOf = (k: PerfKey) => tr.find((t) => t.key === k);
  const pick = (title: string) => (p: BucketPoint) => explore({ title: `${title} · ${p.label}`, ids: p.ids });
  const chess = stats[`chess_${rc}`];
  // an analysed game opens its review; another one is shown alone in the games list, ready to be analysed
  const analysedIds = useMemo(() => new Set(sel.analyzed.map((a) => a.game.id)), [sel.analyzed]);
  const openGame = (id: string) => (analysedIds.has(id) ? onOpen(id) : explore({ title: `Partie du ${day(sel.games.find((g) => g.id === id)?.endTime ?? 0)}`, ids: [id] }));
  const groups = (key: 'color' | 'timeClass') => [...new Set(sel.games.map((g) => g[key]))].map((k) => {
    const gs = sel.games.filter((g) => g[key] === k), an = sel.analyzed.filter((a) => a.game[key] === k), p = performance(gs, an);
    return { k, label: key === 'color' ? (k === 'w' ? 'Blancs' : 'Noirs') : CADENCE_FR[k] ?? k, gs, p };
  }).sort((x, y) => y.gs.length - x.gs.length);
  const VERDICT = { up: ['En progression', MINT], down: ['En recul', ROSE], stable: ['Stable', '#c4b5fd'], unknown: ['Pas encore assez de données', '#a49fba'] } as const;
  const range = `${sel.from ? day(sel.from) : '—'} → ${day(sel.to)}`;

  return (
    <div className="space-y-8" aria-label="Tableau de bord de progression">
      {/* the answer first */}
      <header className="grid items-end gap-4 md:grid-cols-[1fr_auto]">
        <div>
          <p className="text-xs uppercase tracking-widest text-zinc-500">{PERIOD_FR[period] === 'Tout' ? 'Tout l’historique chargé' : `Sur ${PERIOD_FR[period]}`} · {range}</p>
          <p className="font-display text-4xl leading-tight sm:text-5xl" style={{ color: VERDICT[v.kind][1] }}>{VERDICT[v.kind][0]}</p>
          <p className="mt-1 text-sm text-zinc-300">
            {v.rating !== null && <>Classement {CADENCE_FR[rc]?.toLowerCase()} <b className={v.rating >= 0 ? 'text-mint' : 'text-rose-300'}>{signed(v.rating)}</b>. </>}
            {v.better.length > 0 && <>Mieux : {v.better.map((k) => PERF[k].label.toLowerCase()).join(', ')}. </>}
            {v.worse.length > 0 && <>Moins bien : {v.worse.map((k) => PERF[k].label.toLowerCase()).join(', ')}. </>}
            {v.kind === 'unknown' && 'Il faut au moins 3 parties classées ou 5 parties analysées par période pour conclure.'}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-4 text-right">
          <div><dt className="text-xs text-zinc-500">Parties</dt><dd className="font-display text-3xl tabular-nums">{sel.games.length}</dd></div>
          <div><dt className="text-xs text-zinc-500">Analysées</dt><dd className="font-display text-3xl tabular-nums text-mint">{sel.analyzed.length}</dd></div>
          <div><dt className="text-xs text-zinc-500">Précision</dt><dd className="font-display text-3xl tabular-nums" style={{ color: '#c4b5fd' }}>{f1(perf.accuracy, '', 1)}</dd></div>
        </dl>
      </header>
      {sel.incomplete && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-sm text-amber-100">Historique incomplet : les parties ne sont chargées que depuis le {day(sel.loadedFrom!)}. {loading ? 'Chargement en cours…' : <button className="cursor-pointer underline" onClick={() => onNeed(Number(period))}>Charger la période entière</button>}</p>}

      <Section id="p-elo" title="Classement" aside={history ? `Source : Chess.com, classement après chaque partie · ${history.points.length} parties classées` : undefined}>
        {cadences.length > 1 && cadence === 'all' && <div className="mb-3"><Chips label="Cadence du classement" value={rc} onChange={setPicked} options={cadences.map((c) => [c.cadence, `${CADENCE_FR[c.cadence] ?? c.cadence} · ${c.n}`])} /></div>}
        {!history || !history.points.length ? <p className="text-sm text-zinc-500">Aucune partie classée dans cette sélection.</p> : (
          <div className="grid gap-6 lg:grid-cols-[12rem_1fr]">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 self-start lg:grid-cols-1">
              <div><dt className="text-xs text-zinc-500">Après la dernière partie chargée</dt><dd className="font-display text-4xl tabular-nums">{history.last}</dd></div>
              <div><dt className="text-xs text-zinc-500">Sur la période</dt><dd className={`font-display text-2xl tabular-nums ${history.change === null ? '' : history.change >= 0 ? 'text-mint' : 'text-rose-300'}`}>{history.change === null ? '—' : signed(history.change)}</dd></div>
              <div><dt className="text-xs text-zinc-500">Meilleur de la période</dt><dd className="tabular-nums"><button className="cursor-pointer underline decoration-edge underline-offset-4" onClick={() => openGame(history.best!.id)}>{history.best!.rating}</button> <span className="text-xs text-zinc-500">{short(history.best!.time)}</span></dd></div>
              <div><dt className="text-xs text-zinc-500">Record Chess.com</dt><dd className="tabular-nums">{chess?.best?.rating ?? '—'} <span className="text-xs text-zinc-500">actuel : {chess?.last?.rating ?? '—'}</span></dd></div>
            </dl>
            <div className="min-w-0">
              {history.points.length < 2 ? <p className="text-sm text-zinc-500">Une seule partie classée : pas de courbe.</p> : <RatingChart h={history} from={sel.from ?? history.points[0].time} to={sel.to} onPoint={openGame} analysed={analysedIds} />}
              <p className="mt-1 text-xs text-zinc-500">Escalier : le classement ne change qu’à chaque partie. Points verts, gris, rouges : victoire, nulle, défaite. Pointillés dorés : meilleur classement de la période. Zones hachurées : aucune partie jouée ou chargée.</p>
            </div>
          </div>
        )}
      </Section>

      <Section id="p-perf" title="Qualité de jeu" aside={`${sel.analyzed.length} parties analysées · un point par ${b === 'day' ? 'jour' : b === 'week' ? 'semaine' : 'mois'} · ${tr.some((t) => t.dir !== null) ? `évolution : ${tr[0].basis}` : 'pas assez de parties pour comparer à la période précédente'}`}>
        {!sel.analyzed.length ? <p className="text-sm text-zinc-500">Aucune partie analysée dans cette sélection. Lancez une analyse depuis Parties : ces courbes se rempliront avec vos vrais résultats.</p> : (
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-3">
            {([['accuracy', charts.accuracy, 0, 100], ['errors', charts.errors, 0, undefined], ['cpLoss', charts.cpLoss, 0, undefined], ['quality', charts.quality, 0, 100], ['regularity', charts.regularity, 0, undefined]] as const).map(([k, pts, mn, mx]) => (
              <figure key={k} className="min-w-0">
                <figcaption className="mb-1 flex items-baseline justify-between gap-2"><span className="text-sm text-zinc-300">{PERF[k].label}</span><span><b className="mr-2 font-display text-xl tabular-nums">{f1(perf[k], PERF[k].unit)}</b><Delta t={trendOf(k)} /></span></figcaption>
                <Mini gap={gapOf} name={PERF[k].label} points={pts} unit={PERF[k].unit} min={mn} max={mx} higher={PERF[k].higher} onPick={pick(PERF[k].label)} />
              </figure>
            ))}
            <figure className="min-w-0">
              <figcaption className="mb-1 flex items-baseline justify-between gap-2"><span className="text-sm text-zinc-300">Résultats</span><span><b className="mr-2 font-display text-xl tabular-nums">{f1(perf.winRate, ' %', 0)}</b><Delta t={trendOf('winRate')} /></span></figcaption>
              <Results points={charts.results} onPick={(ids, label) => explore({ title: `Résultats · ${label}`, ids })} />
            </figure>
          </div>
        )}
        {sel.analyzed.length > 0 && <p className="mt-3 text-xs text-zinc-500">Point plein : 3 parties ou plus dans la période. Ligne coupée : aucune partie entre deux points, rien n’est inventé. Touchez un point pour voir ses parties.</p>}
        <div className="mt-8 grid gap-8 md:grid-cols-2">
          {(['color', 'timeClass'] as const).map((key) => (
            <div key={key}>
              <h3 className="mb-2 font-display text-lg">{key === 'color' ? 'Avec les Blancs et les Noirs' : 'Selon la cadence'}</h3>
              <table className="w-full text-sm tabular-nums">
                <thead><tr className="text-left text-xs text-zinc-500"><th className="font-normal" /><th className="font-normal">Parties</th><th className="font-normal">Victoires</th><th className="font-normal">Précision</th><th className="font-normal">Erreurs/partie</th></tr></thead>
                <tbody>{groups(key).map((g) => (
                  <tr key={g.k} className="border-t border-edge/60">
                    <td className="py-1.5"><button className="cursor-pointer font-semibold underline decoration-edge underline-offset-4 hover:decoration-gold" onClick={() => explore({ title: g.label, ids: g.gs.map((x) => x.id) })}>{g.label}</button></td>
                    <td>{g.gs.length}</td>
                    <td><span className="inline-flex items-center gap-1.5"><i className="h-1.5 rounded-full" style={{ width: `${(g.p.winRate ?? 0) / 2.5}px`, background: MINT }} />{f1(g.p.winRate, ' %', 0)}</span></td>
                    <td>{g.p.analyzed ? f1(g.p.accuracy, ' %') : <span className="text-zinc-500">non analysé</span>}</td>
                    <td>{g.p.analyzed ? f1(g.p.errors, '') : '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ))}
        </div>
      </Section>

      <Section id="p-others" title="Moi face aux autres joueurs" aside={`Période : ${range}`}>
        <Others analyzed={sel.analyzed} rating={history?.last ?? null} cadence={rc} />
      </Section>

      <Section id="p-forces" title="Forces et faiblesses" aside="Chaque constat repose sur un seuil mesuré ; aucun constat sans assez de parties.">
        {!found ? <p className="text-sm text-zinc-500">Il faut au moins {MIN_FINDINGS} parties analysées dans la sélection ({sel.analyzed.length} pour l’instant).</p> : !found.length ? <p className="text-sm text-zinc-500">Aucun écart assez net pour en tirer une conclusion sur cette sélection.</p> : (
          <div className="grid gap-6 md:grid-cols-2">
            {(['strength', 'weakness'] as const).map((kind) => (
              <div key={kind}>
                <h3 className="mb-2 font-display text-lg" style={{ color: kind === 'strength' ? MINT : ROSE }}>{kind === 'strength' ? 'Ce qui marche' : 'À travailler'}</h3>
                <ul className="space-y-3">
                  {found.filter((f) => f.kind === kind).map((f) => (
                    <li key={f.key} className="border-l-2 pl-3" style={{ borderColor: kind === 'strength' ? MINT : ROSE }}>
                      <b className="block">{f.title}</b>
                      <span className="block text-sm text-zinc-400">{f.evidence}</span>
                      {(f.spots?.length || f.ids?.length) ? <button className="mt-0.5 cursor-pointer text-xs text-electric underline underline-offset-2" onClick={() => explore(f.spots?.length ? { title: f.title, spots: f.spots } : { title: f.title, ids: f.ids })}>{f.spots?.length ? `Voir les ${f.spots.length} coups` : `Voir les ${f.ids!.length} parties`}</button> : null}
                    </li>
                  ))}
                  {!found.some((f) => f.kind === kind) && <li className="text-sm text-zinc-500">Rien de net sur cette sélection.</li>}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section id="p-profile" title="Mon profil de jeu" aside="Mesures, pas une personnalité : chaque barre a sa définition et son échantillon.">
        <ul className="divide-y divide-edge/60">{crit.map((c) => <CriterionRow key={c.key} c={c} />)}</ul>
      </Section>

      <Section id="p-activity" title="Activité" aside={`${act.activeDays} jour(s) actif(s) sur ${act.spanDays}, du ${day(actFrom)} au ${day(sel.to)}`}>
        <div className="grid gap-6 lg:grid-cols-[auto_1fr]">
          <Calendar days={act.days} onDay={(d) => explore({ title: `Parties du ${day(d.time)}`, ids: d.ids })} />
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 self-start text-sm sm:grid-cols-4 lg:grid-cols-2">
            <div><dt className="text-xs text-zinc-500">Parties par semaine</dt><dd className="font-display text-2xl tabular-nums">{f1(act.perWeek, '', 1)}</dd></div>
            <div><dt className="text-xs text-zinc-500">Plus longue série</dt><dd className="font-display text-2xl tabular-nums">{act.longestStreak} j</dd></div>
            <div><dt className="text-xs text-zinc-500">Plus longue pause</dt><dd className="font-display text-2xl tabular-nums">{act.longestBreak ? `${act.longestBreak.days} j` : '—'}</dd>{act.longestBreak && <dd className="text-xs text-zinc-500">{short(act.longestBreak.from)} → {short(act.longestBreak.to)}</dd>}</div>
            <div><dt className="text-xs text-zinc-500">Jours actifs</dt><dd className="font-display text-2xl tabular-nums">{act.spanDays ? Math.round((100 * act.activeDays) / act.spanDays) : 0} %</dd></div>
          </dl>
        </div>
        {sel.games.length > 0 && <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div><h3 className="mb-2 text-sm text-zinc-300">Par cadence</h3><Split parts={act.cadences.map((c, i) => ({ label: CADENCE_FR[c.cadence] ?? c.cadence, n: c.n, color: ['#9554fb', '#69acfc', '#3ddc97', '#f9ad5b'][i % 4], onClick: () => explore({ title: CADENCE_FR[c.cadence] ?? c.cadence, ids: sel.games.filter((g) => g.timeClass === c.cadence).map((g) => g.id) }) }))} /></div>
          <div><h3 className="mb-2 text-sm text-zinc-300">Blancs et Noirs</h3><Split parts={[{ label: 'Blancs', n: act.colors.w, color: '#eceaf6', onClick: () => explore({ title: 'Parties avec les Blancs', ids: sel.games.filter((g) => g.color === 'w').map((g) => g.id) }) }, { label: 'Noirs', n: act.colors.b, color: VIOLET, onClick: () => explore({ title: 'Parties avec les Noirs', ids: sel.games.filter((g) => g.color === 'b').map((g) => g.id) }) }]} /></div>
        </div>}
        <p className="mt-3 text-xs text-zinc-500">Parties chargées depuis Chess.com ou importées{allGames.length !== sel.games.length ? ` (${sel.games.length} dans la sélection sur ${allGames.length})` : ''}. Touchez un jour pour voir ses parties.</p>
      </Section>
    </div>
  );
});
