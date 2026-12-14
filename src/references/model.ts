/**
 * Rating-band references: what one side of one game contributes, how cells are aggregated, and when a cell may be shown.
 * Shared by the collection pipeline (scripts/references) and the site, so that both use exactly the same definitions.
 */
import type { Analysis, AnalyzedMove, Category } from '../analysis/analyze';
import { accuracy, isError, mean } from '../stats/stats';

export const METHOD_VERSION = 1;
/** The analysis depth used for references: the site's "standard" depth, reached at every position (no time cap). */
export const REF_DEPTH_KEY = 'standard' as const;
export const CADENCES = ['bullet', 'blitz', 'rapid'] as const;
export type Cadence = (typeof CADENCES)[number];
/** 200-point bands, as in the plan: fine enough to compare neighbours, wide enough to fill. */
export const BAND_EDGES = [0, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400];
export function band(rating: number) {
  const i = BAND_EDGES.filter((b) => rating >= b).length - 1, lo = BAND_EDGES[Math.max(0, i)], hi = BAND_EDGES[i + 1];
  return { key: String(lo), lo, hi: hi ?? null, label: lo === 0 ? `moins de ${hi}` : hi ? `${lo}–${hi - 1}` : `${lo} et plus` };
}

/** A cell is shown only above these sizes. Colour cells are halves of a cadence cell, hence smaller thresholds. */
export const THRESHOLDS = { players: 30, games: 200, colorPlayers: 20, colorGames: 100, maxGamesPerPlayer: 10, minPlies: 10 };

/** One side of one analysed game: the only thing stored per game once it is analysed. */
export interface SideFacts {
  fp: string; player: string; color: 'w' | 'b'; rating: number; opponentRating: number; cadence: Cadence; date: number;
  result: 'win' | 'draw' | 'loss'; moves: number; accuracy: number | null; errors: number; blunders: number; inaccuracies: number;
  cpLoss: number | null; quality: number | null; phases: [number | null, number | null, number | null];
  engine: string; depth: number; method: number;
}

const GOOD: Category[] = ['best', 'excellent', 'great', 'brilliant'];
/** Same formulas as the personal statistics (stats/stats.ts): per-game accuracy, counts, cp loss, phases. */
export function sideFacts(a: Analysis, color: 'w' | 'b', meta: Omit<SideFacts, 'color' | 'moves' | 'accuracy' | 'errors' | 'blunders' | 'inaccuracies' | 'cpLoss' | 'quality' | 'phases' | 'engine' | 'method'>): SideFacts {
  const ms = a.moves.filter((m) => m.color === color);
  const phase = (p: AnalyzedMove['phase']) => { const l = ms.filter((m) => m.phase === p); return l.length >= 4 ? accuracy(l) : null; };
  return {
    ...meta, color, moves: ms.length, accuracy: accuracy(ms), errors: ms.filter(isError).length, blunders: ms.filter((m) => m.category === 'blunder').length,
    inaccuracies: ms.filter((m) => m.category === 'inaccuracy').length, cpLoss: mean(ms.map((m) => m.cpLoss)),
    quality: ms.length ? (100 * ms.filter((m) => GOOD.includes(m.category)).length) / ms.length : null,
    phases: [phase('opening'), phase('middlegame'), phase('endgame')], engine: a.engine, method: METHOD_VERSION,
  };
}

export interface Spread { median: number; q1: number; q3: number; n: number; }
export const METRICS = ['accuracy', 'errors', 'blunders', 'cpLoss', 'quality', 'opening', 'middlegame', 'endgame', 'regularity'] as const;
export type MetricKey = (typeof METRICS)[number];
export interface Cell {
  band: string; bandLabel: string; cadence: Cadence; color: 'all' | 'w' | 'b';
  players: number; games: number; from: number; to: number;
  reliable: boolean; reasons: string[];
  metrics: Partial<Record<MetricKey, Spread>>;
  results: { win: number; draw: number; loss: number };
}
export interface ReferenceFile {
  version: number; generatedAt: number; dataset: string;
  /** Set only by a person, after looking at the numbers (references/validated.json). The site ignores unvalidated files. */
  validated: boolean;
  source: string; sampling: string;
  method: { engine: string; depth: number; depthKey: string; methodVersion: number; note: string };
  totals: { games: number; sides: number; players: number; excluded: Record<string, number> };
  cells: Cell[];
}

export function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
const spread = (values: number[]): Spread | undefined => {
  if (!values.length) return undefined;
  const s = [...values].sort((x, y) => x - y);
  return { median: quantile(s, 0.5), q1: quantile(s, 0.25), q3: quantile(s, 0.75), n: s.length };
};
const sd = (a: number[]) => { const m = mean(a)!; return Math.sqrt(mean(a.map((x) => (x - m) ** 2))!); };

/** Rows that would distort a reference: too short, impossible values, another engine or method. */
export function anomaly(f: SideFacts, engine: string, depth: number): string | null {
  if (f.method !== METHOD_VERSION) return 'autre méthode';
  if (f.engine !== engine || f.depth !== depth) return 'autre moteur ou profondeur';
  if (f.moves * 2 < THRESHOLDS.minPlies) return 'partie trop courte';
  if (f.accuracy === null || f.accuracy < 0 || f.accuracy > 100 || !Number.isFinite(f.accuracy)) return 'précision invalide';
  // 100 is Chess.com's floor: a real rating, not an anomaly
  if (!(f.rating >= 100 && f.rating < 3500) || !(f.opponentRating >= 100 && f.opponentRating < 3500)) return 'classement anormal';
  if (f.cpLoss !== null && (f.cpLoss < 0 || f.cpLoss > 2000)) return 'perte anormale';
  return null;
}

/**
 * Each player counts once: their own average per metric, then the median and quartiles across players.
 * No player brings more than THRESHOLDS.maxGamesPerPlayer games to a cell (the most recent ones are kept).
 */
export function aggregate(all: SideFacts[], engine: string, depth: number) {
  const excluded: Record<string, number> = {};
  const seen = new Set<string>();
  const kept = all.filter((f) => {
    const why = anomaly(f, engine, depth) ?? (seen.has(`${f.fp}|${f.color}`) ? 'doublon' : null);
    seen.add(`${f.fp}|${f.color}`);
    if (why) excluded[why] = (excluded[why] ?? 0) + 1;
    return !why;
  });
  const cells: Cell[] = [];
  for (const cadence of CADENCES) for (const b of BAND_EDGES) for (const color of ['all', 'w', 'b'] as const) {
    const bd = band(b);
    const rows = kept.filter((f) => f.cadence === cadence && band(f.rating).key === bd.key && (color === 'all' || f.color === color));
    if (!rows.length) continue;
    const byPlayer = new Map<string, SideFacts[]>();
    for (const f of [...rows].sort((x, y) => y.date - x.date)) {
      const l = byPlayer.get(f.player) ?? [];
      if (l.length < THRESHOLDS.maxGamesPerPlayer) { l.push(f); byPlayer.set(f.player, l); } else if (color === 'all') excluded['joueur surreprésenté'] = (excluded['joueur surreprésenté'] ?? 0) + 1;
    }
    const used = [...byPlayer.values()].flat();
    const per = (pick: (f: SideFacts) => number | null) => [...byPlayer.values()].map((l) => mean(l.map(pick).filter((x): x is number => x !== null))).filter((x): x is number => x !== null);
    const regularity = [...byPlayer.values()].filter((l) => l.length >= 3).map((l) => sd(l.map((f) => f.accuracy!)));
    const metrics: Cell['metrics'] = {};
    const put = (k: MetricKey, v: number[]) => { const s = spread(v); if (s) metrics[k] = s; };
    put('accuracy', per((f) => f.accuracy)); put('errors', per((f) => f.errors)); put('blunders', per((f) => f.blunders));
    put('cpLoss', per((f) => f.cpLoss)); put('quality', per((f) => f.quality));
    put('opening', per((f) => f.phases[0])); put('middlegame', per((f) => f.phases[1])); put('endgame', per((f) => f.phases[2]));
    if (regularity.length >= 10) put('regularity', regularity);
    const [minP, minG] = color === 'all' ? [THRESHOLDS.players, THRESHOLDS.games] : [THRESHOLDS.colorPlayers, THRESHOLDS.colorGames];
    const reasons = [...(byPlayer.size < minP ? [`${byPlayer.size} joueurs sur ${minP} requis`] : []), ...(used.length < minG ? [`${used.length} parties sur ${minG} requises`] : [])];
    const n = used.length || 1;
    cells.push({
      band: bd.key, bandLabel: bd.label, cadence, color, players: byPlayer.size, games: used.length,
      from: Math.min(...used.map((f) => f.date)), to: Math.max(...used.map((f) => f.date)), reliable: !reasons.length, reasons, metrics,
      results: { win: (100 * used.filter((f) => f.result === 'win').length) / n, draw: (100 * used.filter((f) => f.result === 'draw').length) / n, loss: (100 * used.filter((f) => f.result === 'loss').length) / n },
    });
  }
  return { cells, excluded, kept };
}

/** Personal analyses comparable to the references: same engine build, same depth setting, finished. */
export function comparable(a: Analysis, ref: ReferenceFile['method']) {
  if (a.engine !== ref.engine) return `moteur différent (${a.engine})`;
  if (a.depth !== ref.depthKey) return `profondeur différente (${a.depth})`;
  if (a.stage && a.stage !== 'final') return 'analyse provisoire';
  return null;
}

/** The cell to compare a player with, or why there is none. Unvalidated files and unreliable cells never come out. */
export function cellFor(file: ReferenceFile | null, rating: number | null, cadence: string, color: 'all' | 'w' | 'b' = 'all'): { cell: Cell } | { missing: string } {
  if (!file) return { missing: 'Référence en cours de constitution : aucune donnée publiée.' };
  if (!file.validated) return { missing: 'Référence en cours de constitution : pas encore validée.' };
  if (rating === null) return { missing: 'Aucun classement pour choisir la tranche.' };
  const b = band(rating), c = file.cells.find((x) => x.band === b.key && x.cadence === cadence && x.color === color);
  if (!c || !c.reliable) return { missing: `Données insuffisantes pour ${b.label} en ${cadence}${c ? ` (${c.reasons.join(', ')})` : ''}.` };
  return { cell: c };
}
