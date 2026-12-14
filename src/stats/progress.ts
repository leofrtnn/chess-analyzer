/**
 * The progress dashboard, computed only from loaded games and stored analyses.
 * Nothing is filled in: a period, a curve or a comparison without enough data says so.
 */
import type { AnalyzedMove } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import type { Spot } from '../explore';
import { factOf } from './series';
import { accuracy, isError, mean, playerMoves, rate, record, type Analyzed } from './stats';
import { isForcing, pov, stdev, tacticalChance } from './style';
import { comparableGroup } from './comparable';

export type Period = 'all' | '7' | '30' | '90' | '180' | '365';
export type ColorFilter = 'all' | 'w' | 'b';
export const PERIOD_FR: Record<Period, string> = { '7': '7 jours', '30': '30 jours', '90': '3 mois', '180': '6 mois', '365': '1 an', all: 'Tout' };
const DAY = 86400;

export interface Filter { period: Period; cadence: string; color: ColorFilter; now?: number; }
export interface Selection {
  games: Game[]; analyzed: Analyzed[];
  /** The same filters over the period of equal length just before (empty for 'all'). */
  prevGames: Game[]; prevAnalyzed: Analyzed[];
  from: number | null; to: number;
  /** The period starts before the oldest loaded game: part of it is simply not loaded. */
  incomplete: boolean; loadedFrom: number | null;
}

export function select(allGames: Game[], allAnalyzed: Analyzed[], f: Filter): Selection {
  const now = f.now ?? Date.now() / 1000;
  const keep = (g: Game) => (f.cadence === 'all' || g.timeClass === f.cadence) && (f.color === 'all' || g.color === f.color);
  const days = f.period === 'all' ? null : Number(f.period);
  const inRange = (t: number, a: number, b: number) => t > now - a * DAY && t <= now - b * DAY;
  const pick = <T,>(l: T[], time: (x: T) => number, a: number | null, b = 0) => (a === null ? l : l.filter((x) => inRange(time(x), a, b)));
  const games = pick(allGames.filter(keep), (g) => g.endTime, days).sort((a, b) => a.endTime - b.endTime);
  const pool = allAnalyzed.filter((a) => keep(a.game));
  const analyzed = pick(pool, (a) => a.game.endTime, days).sort((a, b) => a.game.endTime - b.game.endTime);
  const prevGames = days === null ? [] : pick(allGames.filter(keep), (g) => g.endTime, 2 * days, days);
  const prevAnalyzed = days === null ? [] : pick(pool, (a) => a.game.endTime, 2 * days, days);
  const loadedFrom = allGames.length ? Math.min(...allGames.map((g) => g.endTime)) : null;
  const from = days === null ? loadedFrom : now - days * DAY;
  return { games, analyzed, prevGames, prevAnalyzed, from, to: now, loadedFrom, incomplete: days !== null && loadedFrom !== null && loadedFrom > now - days * DAY + 3 * DAY };
}

/* ---------- rating ---------- */

export interface RatingPoint { time: number; rating: number; before?: number; id: string; opponent: string; opponentRating: number; result: Game['result']; }
export interface RatingHistory {
  cadence: string; points: RatingPoint[];
  /** Pairs of indexes between which no game was played for more than GAP_DAYS: the line is cut there. */
  gaps: [number, number][];
  change: number | null; first: number | null; last: number | null; best: RatingPoint | null; worst: RatingPoint | null;
}
export const GAP_DAYS = 14;

/** Rated games of one cadence: each point is the rating Chess.com gave after that game. */
export function ratingHistory(games: Game[], cadence: string): RatingHistory {
  const points = games.filter((g) => g.rated && g.timeClass === cadence && g.rating > 0 && !g.unfinished)
    .sort((a, b) => a.endTime - b.endTime)
    .map((g) => ({ time: g.endTime, rating: g.rating, before: g.ratingBefore, id: g.id, opponent: g.opponent, opponentRating: g.opponentRating, result: g.result }));
  const gaps: [number, number][] = [];
  for (let i = 1; i < points.length; i++) if (points[i].time - points[i - 1].time > GAP_DAYS * DAY) gaps.push([i - 1, i]);
  const start = points[0] ? points[0].before ?? points[0].rating : null;
  const last = points.at(-1)?.rating ?? null;
  const by = (cmp: (a: number, b: number) => boolean) => points.reduce<RatingPoint | null>((m, p) => (!m || cmp(p.rating, m.rating) ? p : m), null);
  return { cadence, points, gaps, first: start, last, change: start !== null && last !== null && (points.length > 1 || points[0].before !== undefined) ? last - start : null, best: by((a, b) => a > b), worst: by((a, b) => a < b) };
}

/** Cadences with at least one rated game, most played first. */
export const ratedCadences = (games: Game[]) => [...games.filter((g) => g.rated && g.rating > 0).reduce((m, g) => m.set(g.timeClass, (m.get(g.timeClass) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ cadence: k, n }));

/* ---------- performance ---------- */

export interface Perf { games: number; analyzed: number; accuracy: number | null; errors: number | null; blunders: number | null; cpLoss: number | null; winRate: number | null; drawRate: number | null; lossRate: number | null; regularity: number | null; quality: number | null; }
export function performance(games: Game[], analyzed: Analyzed[]): Perf {
  const facts = analyzed.map(factOf);
  const r = record(games);
  const acc = facts.map((f) => f.accuracy).filter((x): x is number => x !== null);
  const moves = analyzed.flatMap(playerMoves);
  return {
    games: r.total, analyzed: analyzed.length,
    accuracy: mean(acc), errors: mean(facts.map((f) => f.blunders + f.mistakes)), blunders: mean(facts.map((f) => f.blunders)),
    cpLoss: mean(facts.map((f) => f.cpLoss).filter((x): x is number => x !== null)),
    winRate: r.winRate, drawRate: rate(r.draw, r.total), lossRate: rate(r.loss, r.total),
    regularity: acc.length >= 3 ? stdev(acc) : null,
    quality: rate(moves.filter((m) => m.category === 'best' || m.category === 'excellent' || m.category === 'great' || m.category === 'brilliant').length, moves.length),
  };
}

export type PerfKey = 'accuracy' | 'errors' | 'blunders' | 'cpLoss' | 'winRate' | 'regularity' | 'quality';
/** Direction of "better", and the smallest change that is not called stable. */
export const PERF: Record<PerfKey, { label: string; unit: string; higher: boolean; step: number; min: number }> = {
  accuracy: { label: 'Précision moyenne', unit: ' %', higher: true, step: 1.5, min: 5 },
  errors: { label: 'Erreurs et gaffes par partie', unit: '', higher: false, step: 0.3, min: 5 },
  blunders: { label: 'Gaffes par partie', unit: '', higher: false, step: 0.2, min: 5 },
  cpLoss: { label: 'Perte moyenne par coup', unit: ' cp', higher: false, step: 5, min: 5 },
  winRate: { label: 'Taux de victoire', unit: ' %', higher: true, step: 5, min: 10 },
  regularity: { label: 'Régularité (écart-type)', unit: ' pt', higher: false, step: 1.5, min: 6 },
  quality: { label: 'Coups excellents ou meilleurs', unit: ' %', higher: true, step: 2, min: 5 },
};
export type Direction = 'better' | 'worse' | 'stable';
export interface Trend { key: PerfKey; now: number | null; before: number | null; dir: Direction | null; basis: string; }

/** Compares a period with the one before, or for 'all' the older half with the newer one. Null direction: not enough games. */
export function trends(sel: Selection, period: Period): Trend[] {
  // only analyses made the same way are compared over time
  const group = comparableGroup([...sel.analyzed, ...sel.prevAnalyzed]);
  sel = { ...sel, analyzed: group.keep(sel.analyzed), prevAnalyzed: group.keep(sel.prevAnalyzed) };
  let now: Perf, before: Perf, basis: string, nA: number, nB: number;
  if (period === 'all') {
    const half = Math.floor(sel.analyzed.length / 2), gHalf = Math.floor(sel.games.length / 2);
    before = performance(sel.games.slice(0, gHalf), sel.analyzed.slice(0, half));
    now = performance(sel.games.slice(gHalf), sel.analyzed.slice(half));
    basis = 'moitié récente contre moitié ancienne';
    nA = sel.analyzed.length - half; nB = half;
  } else {
    now = performance(sel.games, sel.analyzed); before = performance(sel.prevGames, sel.prevAnalyzed);
    basis = `${PERIOD_FR[period]} contre les ${PERIOD_FR[period]} d’avant`;
    nA = sel.analyzed.length; nB = sel.prevAnalyzed.length;
  }
  return (Object.keys(PERF) as PerfKey[]).map((key) => {
    const p = PERF[key], a = now[key], b = before[key];
    const enough = key === 'winRate' ? now.games >= p.min && before.games >= p.min : nA >= p.min && nB >= p.min;
    const dir: Direction | null = !enough || a === null || b === null ? null : Math.abs(a - b) < p.step ? 'stable' : (a > b) === p.higher ? 'better' : 'worse';
    return { key, now: a, before: b, dir, basis };
  });
}

export interface Verdict { kind: 'up' | 'down' | 'stable' | 'unknown'; rating: number | null; better: PerfKey[]; worse: PerfKey[]; }
/** Up or down only when the rating and the measured play agree, or one of them moves while the other holds. */
export function verdict(history: RatingHistory | null, list: Trend[]): Verdict {
  const rating = history && history.points.length >= 3 ? history.change : null;
  const better = list.filter((t) => t.dir === 'better').map((t) => t.key), worse = list.filter((t) => t.dir === 'worse').map((t) => t.key);
  const known = list.filter((t) => t.dir !== null).length;
  if (rating === null && !known) return { kind: 'unknown', rating, better, worse };
  const r = rating === null ? 0 : rating >= 15 ? 1 : rating <= -15 ? -1 : 0;
  const q = Math.sign(better.length - worse.length);
  const score = r + q;
  return { kind: r * q < 0 ? 'stable' : score > 0 ? 'up' : score < 0 ? 'down' : 'stable', rating, better, worse };
}

/* ---------- buckets for the small charts ---------- */

export interface BucketPoint { time: number; label: string; ids: string[]; n: number; value: number | null; }
export type Bucket = 'day' | 'week' | 'month';
export const bucketFor = (from: number, to: number): Bucket => ((to - from) / DAY <= 45 ? 'day' : (to - from) / DAY <= 400 ? 'week' : 'month');
export function startOf(t: number, b: Bucket) {
  const d = new Date(t * 1000);
  d.setHours(0, 0, 0, 0);
  if (b === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (b === 'month') d.setDate(1);
  return d.getTime() / 1000;
}
const labelOf = (t: number, b: Bucket) => new Date(t * 1000).toLocaleDateString('fr-FR', b === 'month' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' });

/** One value per day, week or month that has games; periods without games are not invented. */
export function series<T extends Game | Analyzed>(items: T[], b: Bucket, value: (l: T[]) => number | null): BucketPoint[] {
  const game = (x: T) => ('analysis' in x ? x.game : x) as Game;
  const map = new Map<number, T[]>();
  for (const x of items) { const k = startOf(game(x).endTime, b); const l = map.get(k); if (l) l.push(x); else map.set(k, [x]); }
  return [...map].sort((a, b2) => a[0] - b2[0]).map(([time, l]) => ({ time, label: labelOf(time, b), ids: l.map((x) => game(x).id), n: l.length, value: value(l) }));
}

/* ---------- me against the others ---------- */

export interface Side { accuracy: number | null; errors: number | null; blunders: number | null; cpLoss: number | null; phases: (number | null)[]; regularity: number | null; }
export interface Opponents {
  games: number; me: Side; them: Side;
  rating: { me: number | null; them: number | null; low: number; high: number };
  /** Points scored against points expected from the ratings (Elo formula), over finished rated games. */
  score: { actual: number; expected: number; n: number } | null;
  cadences: { cadence: string; n: number; me: number | null; them: number | null }[];
}
export const MIN_COMPARE = 5;
const sideOf = (list: Analyzed[], mine: boolean): Side => {
  const moves = (a: Analyzed) => a.analysis.moves.filter((m) => (m.color === a.game.color) === mine);
  const per = list.map((a) => moves(a));
  const acc = per.map(accuracy).filter((x): x is number => x !== null);
  return {
    accuracy: mean(acc), errors: mean(per.map((l) => l.filter(isError).length)), blunders: mean(per.map((l) => l.filter((m) => m.category === 'blunder').length)),
    cpLoss: mean(per.flat().map((m) => m.cpLoss)),
    phases: (['opening', 'middlegame', 'endgame'] as const).map((p) => { const ms = per.flat().filter((m) => m.phase === p); return ms.length >= 20 ? accuracy(ms) : null; }),
    regularity: acc.length >= 3 ? stdev(acc) : null,
  };
};
/** The opponents of the same analysed games: same engine, same depth, same time controls, comparable ratings. */
export function vsOpponents(analyzed: Analyzed[]): Opponents | null {
  if (analyzed.length < MIN_COMPARE) return null;
  const rated = analyzed.filter((a) => a.game.rated && a.game.opponentRating > 0 && a.game.rating > 0 && !a.game.unfinished);
  const mine = rated.map((a) => a.game.ratingBefore ?? a.game.rating);
  const score = rated.length >= MIN_COMPARE ? {
    actual: rated.reduce((s, a) => s + (a.game.result === 'win' ? 1 : a.game.result === 'draw' ? 0.5 : 0), 0),
    expected: rated.reduce((s, a, i) => s + 1 / (1 + 10 ** ((a.game.opponentRating - mine[i]) / 400)), 0), n: rated.length,
  } : null;
  const opp = analyzed.map((a) => a.game.opponentRating).filter((r) => r > 0);
  const byCadence = [...new Set(analyzed.map((a) => a.game.timeClass))].map((cadence) => {
    const l = analyzed.filter((a) => a.game.timeClass === cadence);
    return { cadence, n: l.length, me: l.length >= MIN_COMPARE ? sideOf(l, true).accuracy : null, them: l.length >= MIN_COMPARE ? sideOf(l, false).accuracy : null };
  }).sort((a, b) => b.n - a.n);
  return {
    games: analyzed.length, me: sideOf(analyzed, true), them: sideOf(analyzed, false),
    rating: { me: mean(analyzed.map((a) => a.game.rating).filter((r) => r > 0)), them: mean(opp), low: opp.length ? Math.min(...opp) : 0, high: opp.length ? Math.max(...opp) : 0 },
    score, cadences: byCadence,
  };
}

/** Rating bands used to compare with other players, as in the plan. */
export const BANDS = [0, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400];
export const bandOf = (r: number) => { const i = BANDS.filter((b) => r >= b).length - 1; const lo = BANDS[i], hi = BANDS[i + 1]; return { lo, hi, label: lo === 0 ? `moins de ${hi}` : hi ? `${lo}–${hi - 1}` : `${lo} et plus` }; };

/* ---------- profile ---------- */

export interface Criterion { key: string; label: string; value: number | null; display: string; scale: number; definition: string; sample: string; enough: boolean; games: number; spots: Spot[]; ids: string[]; }
const spot = (a: Analyzed, m: AnalyzedMove, what: string): Spot => ({ gameId: a.game.id, ply: m.ply, label: `${what} · vs ${a.game.opponent}, coup ${Math.ceil(m.ply / 2)}` });

export function profile(analyzed: Analyzed[]): Criterion[] {
  const pairs = analyzed.flatMap((a) => playerMoves(a).map((m) => ({ a, m })));
  const games = (l: { a: Analyzed }[]) => new Set(l.map((x) => x.a.game.id)).size;
  const avg = (l: { m: AnalyzedMove }[]) => mean(l.map((x) => x.m.accuracy));
  const sharp = pairs.filter((x) => (x.m.gap ?? 0) >= 15);
  const calm = pairs.filter((x) => x.m.gap !== undefined && x.m.gap < 5 && !isForcing(x.m.bestSan));
  const chances = pairs.filter((x) => tacticalChance(x.m));
  const taken = chances.filter((x) => x.m.uci === x.m.bestUci);
  const forcing = pairs.filter((x) => isForcing(x.m.san));
  const end = pairs.filter((x) => x.m.phase === 'endgame');
  const reached = (test: (w: number) => boolean) => analyzed.filter((a) => playerMoves(a).some((m) => test(pov(m))));
  const winning = reached((w) => w >= 80), difficult = reached((w) => w <= 20);
  const acc = analyzed.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null);
  const sd = acc.length >= 5 ? stdev(acc) : null;
  const c = (key: string, label: string, value: number | null, enough: boolean, display: string, definition: string, sample: string, g: number, spots: Spot[] = [], ids: string[] = []): Criterion =>
    ({ key, label, value: enough ? value : null, display: enough && value !== null ? display : '—', scale: 100, definition, sample, enough: enough && value !== null, games: g, spots, ids });
  return [
    c('tactical', 'Jeu tactique', avg(sharp), sharp.length >= 20, `${Math.round(avg(sharp) ?? 0)} / 100`, 'Précision moyenne quand un seul coup tenait (le 2e choix du moteur perdait 15 points de chances ou plus).', `${sharp.length} coups`, games(sharp),
      sharp.filter((x) => x.m.uci !== x.m.bestUci).slice(-30).map((x) => spot(x.a, x.m, 'Coup unique manqué'))),
    c('positional', 'Jeu positionnel', avg(calm), calm.length >= 40, `${Math.round(avg(calm) ?? 0)} / 100`, 'Précision moyenne dans les positions calmes : plusieurs coups se valent et le meilleur n’est ni une prise ni un échec.', `${calm.length} coups`, games(calm),
      calm.filter((x) => isError(x.m) || x.m.category === 'inaccuracy').slice(-30).map((x) => spot(x.a, x.m, 'Imprécision en position calme'))),
    c('aggression', 'Coups forçants', rate(forcing.length, pairs.length), pairs.length >= 80, `${Math.round(rate(forcing.length, pairs.length) ?? 0)} %`, 'Part de tes coups qui sont des prises ou des échecs. Ce n’est ni bien ni mal : c’est une mesure.', `${pairs.length} coups`, analyzed.length),
    c('chances', 'Occasions tactiques saisies', rate(taken.length, chances.length), chances.length >= 10, `${Math.round(rate(taken.length, chances.length) ?? 0)} %`, 'Quand une prise ou un échec gagnant existait, part des fois où tu l’as joué.', `${chances.length} occasions`, games(chances),
      chances.filter((x) => x.m.uci !== x.m.bestUci).slice(-30).map((x) => spot(x.a, x.m, `Occasion manquée (${x.m.bestSan})`))),
    c('defence', 'Défense', rate(difficult.filter((a) => a.game.result !== 'loss').length, difficult.length), difficult.length >= 3, `${Math.round(rate(difficult.filter((a) => a.game.result !== 'loss').length, difficult.length) ?? 0)} %`, 'Parties sauvées (nulle ou victoire) parmi celles où tes chances sont tombées à 20 % ou moins.', `${difficult.length} parties`, difficult.length, [], difficult.map((a) => a.game.id)),
    c('endgame', 'Finales', avg(end), end.length >= 30, `${Math.round(avg(end) ?? 0)} / 100`, 'Précision moyenne de tes coups en finale (26 points de matériel ou moins, hors pions).', `${end.length} coups`, games(end),
      end.filter((x) => isError(x.m)).slice(-30).map((x) => spot(x.a, x.m, 'Erreur en finale'))),
    c('conversion', 'Conversion', rate(winning.filter((a) => a.game.result === 'win').length, winning.length), winning.length >= 3, `${Math.round(rate(winning.filter((a) => a.game.result === 'win').length, winning.length) ?? 0)} %`, 'Parties gagnées parmi celles où tu as atteint 80 % de chances de gain.', `${winning.length} parties`, winning.length, [], winning.filter((a) => a.game.result !== 'win').map((a) => a.game.id)),
    c('regularity', 'Régularité', sd === null ? null : Math.max(0, 100 - 4 * sd), sd !== null, `écart-type ${sd?.toFixed(1)} pt`, 'Écart-type de ta précision d’une partie à l’autre. Barre pleine : très régulier (100 − 4 × écart-type).', `${acc.length} parties`, acc.length),
  ];
}

/* ---------- strengths and weaknesses ---------- */

export interface Finding { key: string; kind: 'strength' | 'weakness'; title: string; evidence: string; spots?: Spot[]; ids?: string[]; }
export const MIN_FINDINGS = 5;
const score = (gs: Game[]) => { const f = gs.filter((g) => !g.unfinished); return rate(f.reduce((s, g) => s + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0), f.length); };
const CADENCE: Record<string, string> = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapide', daily: 'différé' };

export function findings(games: Game[], analyzed: Analyzed[]): Finding[] | null {
  if (analyzed.length < MIN_FINDINGS) return null;
  const out: Finding[] = [];
  const all = analyzed.flatMap((a) => a.analysis.moves.map((m) => ({ a, m, mine: m.color === a.game.color })));
  const mineM = all.filter((x) => x.mine), theirs = all.filter((x) => !x.mine);
  const missRate = (l: typeof all) => rate(l.filter((x) => x.m.missedTactic).length, l.length);
  const myMiss = missRate(mineM), oppMiss = missRate(theirs), misses = mineM.filter((x) => x.m.missedTactic);
  if (myMiss !== null && oppMiss !== null && mineM.length >= 100) {
    if (misses.length >= 4 && myMiss >= 1.3 * oppMiss) out.push({ key: 'tactics', kind: 'weakness', title: 'Tu rates plus de tactiques que tes adversaires', evidence: `${myMiss.toFixed(1)} occasions manquées pour 100 coups, contre ${oppMiss.toFixed(1)} pour eux, dans les mêmes ${analyzed.length} parties.`, spots: misses.slice(-30).map((x) => spot(x.a, x.m, 'Tactique manquée')) });
    else if (myMiss <= 0.7 * oppMiss && theirs.filter((x) => x.m.missedTactic).length >= 4) out.push({ key: 'tactics', kind: 'strength', title: 'Tu vois mieux les tactiques que tes adversaires', evidence: `${myMiss.toFixed(1)} occasions manquées pour 100 coups, contre ${oppMiss.toFixed(1)} pour eux, dans les mêmes ${analyzed.length} parties.` });
  }
  const crit = Object.fromEntries(profile(analyzed).map((c) => [c.key, c]));
  const conv = crit.conversion, def = crit.defence;
  if (conv.enough && conv.games >= 4 && conv.value! < 70) out.push({ key: 'conversion', kind: 'weakness', title: 'Tu laisses échapper des positions gagnantes', evidence: `${Math.round(conv.value!)} % de victoires après avoir atteint 80 % de chances (${conv.games} parties).`, ids: conv.ids });
  if (conv.enough && conv.games >= 4 && conv.value! >= 90) out.push({ key: 'conversion', kind: 'strength', title: 'Tu convertis tes positions gagnantes', evidence: `${Math.round(conv.value!)} % de victoires après avoir atteint 80 % de chances (${conv.games} parties).` });
  if (def.enough && def.games >= 4 && def.value! >= 35) out.push({ key: 'defence', kind: 'strength', title: 'Tu défends bien les positions difficiles', evidence: `${Math.round(def.value!)} % de parties sauvées après être tombé à 20 % de chances (${def.games} parties).`, ids: def.ids });
  const phaseErr = (p: string) => { const l = mineM.filter((x) => x.m.phase === p); return { n: l.length, r: rate(l.filter((x) => isError(x.m)).length, l.length), l }; };
  const endP = phaseErr('endgame'), midP = phaseErr('middlegame');
  if (endP.n >= 30 && midP.n >= 30 && endP.r !== null && midP.r !== null && endP.r >= 1.5 * midP.r && endP.l.filter((x) => isError(x.m)).length >= 3)
    out.push({ key: 'endgame', kind: 'weakness', title: 'Tu commets davantage d’erreurs en finale', evidence: `${endP.r.toFixed(1)} % de coups en erreur en finale, contre ${midP.r.toFixed(1)} % en milieu de jeu.`, spots: endP.l.filter((x) => isError(x.m)).slice(-30).map((x) => spot(x.a, x.m, 'Erreur en finale')) });
  const w = games.filter((g) => g.color === 'w'), b = games.filter((g) => g.color === 'b'), sw = score(w), sb = score(b);
  if (w.length >= 8 && b.length >= 8 && sw !== null && sb !== null && Math.abs(sw - sb) >= 15) {
    const better = sw > sb ? 'Blancs' : 'Noirs';
    out.push({ key: 'colors', kind: 'strength', title: `Tu réussis mieux avec les ${better}`, evidence: `Score de ${Math.round(Math.max(sw, sb))} % avec les ${better} contre ${Math.round(Math.min(sw, sb))} % avec les ${better === 'Blancs' ? 'Noirs' : 'Blancs'} (${w.length} et ${b.length} parties).`, ids: (sw > sb ? w : b).map((g) => g.id) });
  }
  const cad = [...new Set(games.map((g) => g.timeClass))].map((k) => ({ k, l: games.filter((g) => g.timeClass === k) })).filter((x) => x.l.length >= 8).map((x) => ({ ...x, s: score(x.l)! })).sort((p, q) => q.s - p.s);
  if (cad.length >= 2 && cad[0].s - cad[cad.length - 1].s >= 15)
    out.push({ key: 'cadence', kind: 'strength', title: `Tu es plus performant en ${CADENCE[cad[0].k] ?? cad[0].k} qu’en ${CADENCE[cad[cad.length - 1].k] ?? cad[cad.length - 1].k}`, evidence: `Score de ${Math.round(cad[0].s)} % (${cad[0].l.length} parties) contre ${Math.round(cad[cad.length - 1].s)} % (${cad[cad.length - 1].l.length} parties).`, ids: cad[0].l.map((g) => g.id) });
  const opp = vsOpponents(analyzed);
  if (opp && opp.me.accuracy !== null && opp.them.accuracy !== null && analyzed.length >= 10) {
    const d = opp.me.accuracy - opp.them.accuracy;
    if (d >= 3) out.push({ key: 'accuracy', kind: 'strength', title: 'Tu joues plus précisément que tes adversaires', evidence: `${opp.me.accuracy.toFixed(1)} % de précision contre ${opp.them.accuracy.toFixed(1)} % pour eux, sur ${analyzed.length} parties.` });
    if (d <= -3) out.push({ key: 'accuracy', kind: 'weakness', title: 'Tes adversaires jouent plus précisément que toi', evidence: `${opp.me.accuracy.toFixed(1)} % de précision contre ${opp.them.accuracy.toFixed(1)} % pour eux, sur ${analyzed.length} parties.`, ids: analyzed.map((a) => a.game.id) });
  }
  return out;
}

/* ---------- activity ---------- */

export interface Activity {
  days: { time: number; n: number; ids: string[] }[];
  weeks: { time: number; n: number }[];
  cadences: { cadence: string; n: number }[]; colors: { w: number; b: number };
  activeDays: number; spanDays: number; longestStreak: number; longestBreak: { days: number; from: number; to: number } | null; perWeek: number | null;
}
/** Every calendar day between `from` and `to`, with the games of each. Days off stay at zero. */
export function activity(games: Game[], from: number, to: number): Activity {
  const start = startOf(from, 'day'), end = startOf(to, 'day');
  const byDay = new Map<number, string[]>();
  for (const g of games) { const k = startOf(g.endTime, 'day'); byDay.set(k, [...(byDay.get(k) ?? []), g.id]); }
  const days: Activity['days'] = [];
  for (let t = start; t <= end; t = startOf(t + 36 * 3600, 'day')) days.push({ time: t, n: byDay.get(t)?.length ?? 0, ids: byDay.get(t) ?? [] });
  const weeks = [...days.reduce((m, d) => { const k = startOf(d.time, 'week'); return m.set(k, (m.get(k) ?? 0) + d.n); }, new Map<number, number>())].map(([time, n]) => ({ time, n }));
  let streak = 0, best = 0, gap = 0, worst: Activity['longestBreak'] = null;
  days.forEach((d, i) => {
    if (d.n) { streak++; best = Math.max(best, streak); gap = 0; }
    else { streak = 0; gap++; if (!worst || gap > worst.days) worst = { days: gap, from: days[i - gap + 1].time, to: d.time }; }
  });
  const cad = [...games.reduce((m, g) => m.set(g.timeClass, (m.get(g.timeClass) ?? 0) + 1), new Map<string, number>())].map(([cadence, n]) => ({ cadence, n })).sort((a, b) => b.n - a.n);
  return {
    days, weeks, cadences: cad, colors: { w: games.filter((g) => g.color === 'w').length, b: games.filter((g) => g.color === 'b').length },
    activeDays: days.filter((d) => d.n).length, spanDays: days.length, longestStreak: best, longestBreak: worst,
    perWeek: days.length >= 7 ? (7 * games.length) / days.length : null,
  };
}
