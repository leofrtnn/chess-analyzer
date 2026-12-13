/** Time series for the charts. Each game is reduced to a few numbers once, then only those are combined. */
import type { Game } from '../api/chesscom';
import { clampCp } from '../analysis/analyze';
import { accuracy, mean, playerMoves, rate, type Analyzed } from './stats';
import { stdev } from './style';

export interface Fact { accuracy: number | null; blunders: number; mistakes: number; cpLoss: number | null; opening: number | null; middlegame: number | null; endgame: number | null;
  tactics: [number, number]; winning: boolean; difficult: boolean; won: boolean; saved: boolean; advantage: number[]; }
const cache = new WeakMap<object, Fact>();

export function factOf(a: Analyzed): Fact {
  let f = cache.get(a.analysis);
  if (f) return f;
  const moves = playerMoves(a), sign = a.game.color === 'w' ? 1 : -1;
  const chance = (w: number) => (sign > 0 ? w : 100 - w);
  const forcing = moves.filter((m) => /[x+#]/.test(m.bestSan));
  f = {
    accuracy: accuracy(moves), blunders: moves.filter((m) => m.category === 'blunder').length, mistakes: moves.filter((m) => m.category === 'mistake').length,
    cpLoss: mean(moves.map((m) => m.cpLoss)),
    opening: accuracy(moves.filter((m) => m.phase === 'opening')), middlegame: accuracy(moves.filter((m) => m.phase === 'middlegame')), endgame: accuracy(moves.filter((m) => m.phase === 'endgame')),
    tactics: [forcing.filter((m) => m.uci === m.bestUci).length, forcing.length],
    winning: moves.some((m) => chance(m.winBefore) >= 80), difficult: moves.some((m) => chance(m.winBefore) <= 20),
    won: a.game.result === 'win', saved: a.game.result !== 'loss',
    advantage: a.analysis.moves.filter((_, i) => i % 2 === 1).map((m) => (clampCp(m.after) * sign) / 100),
  };
  cache.set(a.analysis, f);
  return f;
}

type Row = { game: Game; fact?: Fact };
export interface Metric { key: string; label: string; unit: string; engine: boolean; min?: number; max?: number; how: string; value: (rows: Row[]) => number | null; }
const facts = (rows: Row[]) => rows.map((r) => r.fact).filter((f): f is Fact => !!f);
const avg = (pick: (f: Fact) => number | null) => (rows: Row[]) => mean(facts(rows).map(pick).filter((x): x is number => x !== null));
const share = (test: (f: Fact) => boolean, won: (f: Fact) => boolean) => (rows: Row[]) => { const l = facts(rows).filter(test); return rate(l.filter(won).length, l.length); };
const winRate = (rows: Row[]) => { const g = rows.filter((r) => !r.game.unfinished); return rate(g.filter((r) => r.game.result === 'win').length, g.length); };
const pct = { unit: ' %', min: 0, max: 100 };

export const METRICS: Metric[] = [
  { key: 'rating', label: 'Rating', unit: '', engine: false, how: 'Dernier classement Chess.com de chaque période (une seule cadence).', value: (r) => r.filter((x) => x.game.rated).at(-1)?.game.rating ?? null },
  { key: 'accuracy', label: 'Précision', ...pct, engine: true, how: 'Précision NeuilleChess moyenne (pas celle de Chess.com).', value: avg((f) => f.accuracy) },
  { key: 'blunders', label: 'Gaffes par partie', unit: '', min: 0, engine: true, how: 'Nombre moyen de gaffes.', value: avg((f) => f.blunders) },
  { key: 'mistakes', label: 'Erreurs par partie', unit: '', min: 0, engine: true, how: 'Nombre moyen d’erreurs.', value: avg((f) => f.mistakes) },
  { key: 'cpLoss', label: 'Qualité des coups (perte en cp)', unit: ' cp', min: 0, engine: true, how: 'Perte moyenne en centipions par coup : plus bas = mieux.', value: avg((f) => f.cpLoss) },
  { key: 'winRate', label: 'Taux de victoire', ...pct, engine: false, how: 'Part de victoires.', value: winRate },
  { key: 'games', label: 'Nombre de parties', unit: '', min: 0, engine: false, how: 'Parties jouées par période.', value: (r) => r.length },
  { key: 'opening', label: 'Précision dans l’ouverture', ...pct, engine: true, how: 'Coups d’ouverture seulement.', value: avg((f) => f.opening) },
  { key: 'middlegame', label: 'Précision en milieu de jeu', ...pct, engine: true, how: 'Coups de milieu de jeu seulement.', value: avg((f) => f.middlegame) },
  { key: 'endgame', label: 'Précision en finale', ...pct, engine: true, how: 'Coups de finale seulement.', value: avg((f) => f.endgame) },
  { key: 'tactics', label: 'Précision tactique', ...pct, engine: true, how: 'Meilleur coup trouvé quand c’était une prise ou un échec.', value: (r) => { const l = facts(r); return rate(l.reduce((s, f) => s + f.tactics[0], 0), l.reduce((s, f) => s + f.tactics[1], 0)); } },
  { key: 'conversion', label: 'Positions gagnantes converties', ...pct, engine: true, how: 'Parties gagnées après avoir atteint 80 % de chances de gain.', value: share((f) => f.winning, (f) => f.won) },
  { key: 'defence', label: 'Positions difficiles sauvées', ...pct, engine: true, how: 'Nulles ou victoires après être tombé à 20 % de chances.', value: share((f) => f.difficult, (f) => f.saved) },
  { key: 'regularity', label: 'Régularité (écart-type)', unit: ' pt', min: 0, engine: true, how: 'Écart-type de la précision : plus bas = plus régulier. 3 parties minimum par période.', value: (r) => { const a = facts(r).map((f) => f.accuracy).filter((x): x is number => x !== null); return a.length >= 3 ? stdev(a) : null; } },
];

export type Bucket = 'day' | 'week' | 'month';
export function bucketFor(times: number[]): Bucket {
  const span = times.length ? (Math.max(...times) - Math.min(...times)) / 86400 : 0;
  return span <= 45 ? 'day' : span <= 420 ? 'week' : 'month';
}
export function startOf(time: number, b: Bucket): number {
  const d = new Date(time * 1000);
  d.setHours(0, 0, 0, 0);
  if (b === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (b === 'month') d.setDate(1);
  return d.getTime() / 1000;
}
const labelOf = (t: number, b: Bucket) => new Date(t * 1000).toLocaleDateString('fr-FR', b === 'month' ? { month: 'short', year: '2-digit' } : { day: '2-digit', month: 'short' });

/** Groups games (and their analysis when there is one) by day, week or month, oldest first. */
export function buckets(games: Game[], analyzed: Analyzed[], size?: Bucket) {
  const byId = new Map(analyzed.map((a) => [a.game.id, factOf(a)]));
  const b = size ?? bucketFor(games.map((g) => g.endTime));
  const map = new Map<number, Row[]>();
  for (const game of [...games].sort((x, y) => x.endTime - y.endTime)) {
    const key = startOf(game.endTime, b);
    const row = { game, fact: byId.get(game.id) };
    const list = map.get(key);
    if (list) list.push(row); else map.set(key, [row]);
  }
  return { size: b, list: [...map].map(([time, rows]) => ({ time, label: labelOf(time, b), rows })) };
}

/** Average advantage from the player's point of view after each move number. Only move numbers reached by 3 games. */
export function averageAdvantage(analyzed: Analyzed[]) {
  const all = analyzed.map((a) => factOf(a).advantage);
  const out: { move: number; value: number; n: number }[] = [];
  for (let i = 0; i < 100; i++) {
    const v = all.filter((x) => x.length > i).map((x) => x[i]);
    if (v.length < 3) break;
    out.push({ move: i + 1, value: mean(v)!, n: v.length });
  }
  return out;
}
