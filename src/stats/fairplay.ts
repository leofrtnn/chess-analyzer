/**
 * Fair Play: statistical deviations in a player's moves, for a private, human review. Never a verdict.
 * Full method and limits: docs/fairplay.md. Simulations: docs/fairplay-simulations.md.
 *
 * In short:
 * - Only analyses made the same way (same engine and version, same depth actually reached, final) are used.
 * - Every game counts, weighted by its number of informative moves (games decided fast are kept: see docs).
 * - Only informative positions count: past the opening, not decided, with a known alternative.
 * - The baseline is the opponents of the same games, rated within ±150 points of the player at that game.
 * - Moves of one game are NOT independent (form of the day, type of position). Every test therefore treats the GAME as
 *   the unit: cluster-robust variance for rates and means, intervals by resampling whole games (bootstrap).
 * - Ten signals are looked at together, so the thresholds are raised: 2.5 (deviation) and 3.5 (marked). Correlated measures
 *   of move quality count as one group, marked only when two of them agree.
 * - Nothing here is calibrated on known cases: no output is a probability.
 */
import type { AnalyzedMove } from '../analysis/analyze';
import type { Spot } from '../explore';
import { comparableGroup } from './comparable';
import type { Analyzed } from './stats';
import { pov } from './style';

export type Level = 'insuffisant' | 'normal' | 'écart' | 'marqué';
export const Z_DEVIATION = 2.5, Z_MARKED = 3.5, RATING_WINDOW = 150, OPENING_PLIES = 16, MIN_GAME_MOVES = 8;
export type Group = 'qualité' | 'résultat' | 'temps' | 'évolution' | 'cadence' | 'niveau';

export interface Rate { k: number; n: number; value: number | null; low: number | null; high: number | null; }
export interface Signal {
  key: string; title: string; group: Group; level: Level; z: number | null;
  observed: string; baseline: string; method: string; minimum: string; alternatives: string[]; uncertainty: string;
  spots: Spot[]; ids: string[];
}
export interface FairPlay {
  status: 'insuffisant' | 'normal' | 'faible' | 'examiner' | 'fort';
  headline: string;
  signals: Signal[];
  data: {
    analyses: number; used: number; method: string | null; dropped: { provisional: number; shallow: number; otherMethod: number };
    informative: number; short: number; baselineGames: number; baselineMoves: number; excludedRating: number;
    /** player rating minus opponent rating, on average over the baseline games */
    ratingGap: number | null;
    /** share of the player's (and the baseline's) moves past the opening that were informative */
    coverage: { player: number | null; baseline: number | null };
    /** how much the moves of a game resemble each other: 1 = independent moves; 2 = a game counts as half as many moves */
    designEffect: number | null;
    period: [number, number] | null;
  };
}

// ---------- statistics ----------

/** Wilson 95 % interval of a proportion (independent observations: used for games, which are the units). */
export function wilson(k: number, n: number): Rate {
  if (!n) return { k, n, value: null, low: null, high: null };
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { k, n, value: p, low: (c - m) / d, high: (c + m) / d };
}
/** Two-proportion z on independent units (here: games). Positive when the first rate is above the second. */
export function zProportions(k1: number, n1: number, k0: number, n0: number) {
  if (!n1 || !n0) return null;
  const p = (k1 + k0) / (n1 + n0), se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n0));
  return se === 0 ? 0 : (k1 / n1 - k0 / n0) / se;
}

/** One game: k = a sum (successes, or centipawns), n = the number of moves it is over. */
export interface Cluster { k: number; n: number }
/**
 * Ratio estimate Σk/Σn with a cluster-robust (sandwich) variance: games are independent, moves of one game are not.
 * Works for a rate (k = successes) and for a mean (k = sum of values).
 */
export function clusterRatio(cs: Cluster[]) {
  const live = cs.filter((c) => c.n > 0), G = live.length, N = live.reduce((s, c) => s + c.n, 0), K = live.reduce((s, c) => s + c.k, 0);
  if (!G || !N) return { value: null as number | null, variance: null as number | null, games: G, n: N, k: K };
  const r = K / N, ss = live.reduce((s, c) => s + (c.k - r * c.n) ** 2, 0);
  return { value: r, variance: G > 1 ? ((G / (G - 1)) * ss) / (N * N) : null, games: G, n: N, k: K };
}
/** z of the difference of two cluster ratios (sign: first minus second). The two groups are treated as independent. */
export function zClusters(a: Cluster[], b: Cluster[]) {
  const x = clusterRatio(a), y = clusterRatio(b);
  if (x.value === null || y.value === null || x.variance === null || y.variance === null) return null;
  const se = Math.sqrt(x.variance + y.variance);
  return se === 0 ? 0 : (x.value - y.value) / se;
}
/** Design effect of a rate: robust variance over the variance it would have if all moves were independent. */
export function designEffect(cs: Cluster[]) {
  const x = clusterRatio(cs);
  if (x.value === null || x.variance === null || x.value <= 0 || x.value >= 1) return null;
  return x.variance / ((x.value * (1 - x.value)) / x.n);
}
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
/** 95 % percentile interval by resampling whole games (deterministic seed, so that the page never flickers). */
export function bootstrap(cs: Cluster[], resamples = 1000, seed = 7): [number, number] | null {
  const live = cs.filter((c) => c.n > 0);
  if (live.length < 2 || resamples <= 0) return null;
  const r = rng(seed), out: number[] = [];
  for (let b = 0; b < resamples; b++) {
    let k = 0, n = 0;
    for (let i = 0; i < live.length; i++) { const c = live[Math.floor(r() * live.length)]; k += c.k; n += c.n; }
    out.push(k / n);
  }
  out.sort((x, y) => x - y);
  return [out[Math.floor(0.025 * (out.length - 1))], out[Math.ceil(0.975 * (out.length - 1))]];
}
/** Inverse of the standard normal distribution (Acklam). */
export function normInv(p: number) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const q = Math.min(Math.max(p, 1e-15), 1 - 1e-15), lo = 0.02425;
  if (q < lo) { const r = Math.sqrt(-2 * Math.log(q)); return (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1); }
  if (q > 1 - lo) { const r = Math.sqrt(-2 * Math.log(1 - q)); return -(((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1); }
  const r = q - 0.5, s = r * r;
  return ((((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r) / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
}
/** P(X ≥ k) for a Poisson variable of mean λ. */
export function poissonTail(k: number, lambda: number) {
  let term = Math.exp(-lambda), cdf = 0;
  for (let i = 0; i < k; i++) { cdf += term; term *= lambda / (i + 1); }
  return Math.max(0, 1 - cdf);
}
export const level = (z: number | null): Level => (z === null ? 'insuffisant' : z >= Z_MARKED ? 'marqué' : z >= Z_DEVIATION ? 'écart' : 'normal');

// ---------- positions ----------

/** Positions that say something about a player: past the opening, not already decided, with a known alternative. */
export const informative = (m: AnalyzedMove) => m.ply > OPENING_PLIES && m.gap !== undefined && pov(m) > 10 && pov(m) < 90;
const top1 = (m: AnalyzedMove) => m.uci === m.bestUci;
const complex = (m: AnalyzedMove) => (m.gap ?? 0) >= 15;
const cap = (m: AnalyzedMove) => Math.min(500, m.cpLoss);
const spot = (a: Analyzed, m: AnalyzedMove, what: string): Spot => ({ gameId: a.game.id, ply: m.ply, label: `${what} · vs ${a.game.opponent}, coup ${Math.ceil(m.ply / 2)}` });
const SPEED: Record<string, number> = { bullet: 0, blitz: 1, rapid: 2, daily: 3 };
const CAD: Record<string, string> = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapide', daily: 'différé' };
const p1 = (x: number) => `${(100 * x).toFixed(1)} %`;

interface G { a: Analyzed; ms: AnalyzedMove[] }
const clusters = (gs: G[], pick: (m: AnalyzedMove) => boolean, hit: (m: AnalyzedMove) => boolean): Cluster[] =>
  gs.map((g) => { const ms = g.ms.filter(pick); return { k: ms.filter(hit).length, n: ms.length }; }).filter((c) => c.n > 0);
const all = () => true;

export function fairPlay(list: Analyzed[], opts: { referencesValidated?: boolean; resamples?: number } = {}): FairPlay {
  const resamples = opts.resamples ?? 1000;
  const group = comparableGroup(list);
  const games = [...group.kept].sort((a, b) => a.game.endTime - b.game.endTime);
  const ownAll = (a: Analyzed) => a.analysis.moves.filter((m) => m.color === a.game.color);
  const oppAll = (a: Analyzed) => a.analysis.moves.filter((m) => m.color !== a.game.color);
  const allMine: G[] = games.map((a) => ({ a, ms: ownAll(a).filter(informative) }));
  // every game with at least one informative move counts, weighted by its number of moves: dropping short games would
  // drop exactly the games decided fast, including those won by a very strong (or assisted) play
  const mine = allMine.filter((x) => x.ms.length > 0), short = allMine.filter((x) => x.ms.length < MIN_GAME_MOVES).length;
  const long = (gs: G[]) => gs.filter((x) => x.ms.length >= MIN_GAME_MOVES);
  const kept = new Set(mine.map((x) => x.a));
  const rating = (a: Analyzed) => a.game.ratingBefore ?? a.game.rating;
  const comparableOpp = (a: Analyzed) => a.game.opponentRating > 0 && Math.abs(a.game.opponentRating - rating(a)) <= RATING_WINDOW;
  const base: G[] = games.filter((a) => kept.has(a) && comparableOpp(a)).map((a) => ({ a, ms: oppAll(a).filter(informative) })).filter((x) => x.ms.length > 0);
  const P = mine.flatMap((x) => x.ms.map((m) => ({ a: x.a, m }))), B = base.flatMap((x) => x.ms.map((m) => ({ a: x.a, m })));
  const signals: Signal[] = [];
  const add = (s: Omit<Signal, 'level'>) => signals.push({ ...s, level: level(s.z) });
  const common = 'Référence : adversaires des mêmes parties, classés à ±150 points du joueur, analysés par le même moteur à la même profondeur. La partie est l’unité statistique : les coups d’une même partie ne sont pas traités comme indépendants.';
  const enough = (cs: Cluster[], moves: number, gs: number) => cs.reduce((s, c) => s + c.n, 0) >= moves && cs.length >= gs;
  const show = (cs: Cluster[], unit = 'positions') => {
    const r = clusterRatio(cs), ci = bootstrap(cs, resamples);
    if (r.value === null) return `— (0 ${unit})`;
    return `${p1(r.value)}${ci ? ` [${p1(ci[0]).replace(' %', '')} ; ${p1(ci[1])}]` : ''} · ${r.n} ${unit}, ${r.games} partie(s)`;
  };
  const ciNote = 'Entre crochets : intervalle à 95 % obtenu en rééchantillonnant des parties entières.';

  // 1. agreement with the engine's first choice
  const mMatch = clusters(mine, all, top1), bMatch = clusters(base, all, top1);
  add({ key: 'match', title: 'Accord avec le premier choix du moteur', group: 'qualité', z: enough(mMatch, 150, 20) && enough(bMatch, 150, 20) ? zClusters(mMatch, bMatch) : null,
    observed: show(mMatch), baseline: show(bMatch), minimum: '150 positions informatives et 20 parties de chaque côté',
    method: `Part des coups identiques au premier choix du moteur, hors ouverture et positions décidées. Test de différence avec variance robuste par partie. ${common}`,
    alternatives: ['Joueur plus fort que ses adversaires du moment (classement en retard sur le niveau réel, compte récent, retour de pause).', 'Positions simples ou forcées que le filtre n’a pas écartées.', 'Préparation ou style qui mène à des positions connues.'],
    uncertainty: `${ciNote} La référence n’est pas calibrée sur des cas connus.`, spots: [], ids: [] });

  // 2. complex positions: only one good move
  const mCx = clusters(mine, complex, top1), bCx = clusters(base, complex, top1);
  add({ key: 'complex', title: 'Coups uniques trouvés dans les positions complexes', group: 'qualité', z: enough(mCx, 40, 15) && enough(bCx, 40, 15) ? zClusters(mCx, bCx) : null,
    observed: show(mCx), baseline: show(bCx), minimum: '40 positions complexes réparties sur 15 parties, de chaque côté',
    method: `Positions où le deuxième choix du moteur perd au moins 15 points de chances de gain ; part des fois où le coup unique est joué. ${common}`,
    alternatives: ['Bon calculateur tactique.', 'Motifs déjà rencontrés (entraînement tactique).', 'Petit nombre de positions : forte variabilité.'],
    uncertainty: `${ciNote} Peu de positions par joueur en général : l’intervalle est large.`, spots: P.filter((x) => complex(x.m) && top1(x.m)).slice(-30).map((x) => spot(x.a, x.m, 'Coup unique trouvé')), ids: [] });

  // 3. centipawn loss (mean per move, games as units)
  const sumCp = (gs: G[]): Cluster[] => gs.map((g) => ({ k: g.ms.reduce((s, m) => s + cap(m), 0), n: g.ms.length })).filter((c) => c.n > 0);
  const mCp = sumCp(mine), bCp = sumCp(base), zc = enough(mCp, 150, 20) && enough(bCp, 150, 20) ? zClusters(bCp, mCp) : null;
  const cpText = (cs: Cluster[]) => { const r = clusterRatio(cs), ci = bootstrap(cs, resamples); return r.value === null ? '—' : `${r.value.toFixed(1)} cp par coup${ci ? ` [${ci[0].toFixed(1)} ; ${ci[1].toFixed(1)}]` : ''}`; };
  add({ key: 'cpl', title: 'Perte moyenne en centipions', group: 'qualité', z: zc,
    observed: cpText(mCp), baseline: cpText(bCp), minimum: '150 positions informatives et 20 parties de chaque côté',
    method: `Moyenne des pertes par coup (plafonnées à 500), variance robuste par partie ; l’écart est compté quand le joueur perd moins que la référence. ${common}`,
    alternatives: ['Niveau réel supérieur au classement.', 'Parties plus calmes que celles des adversaires.'], uncertainty: `${ciNote} Les pertes sont très dispersées : quelques grosses erreurs changent beaucoup la moyenne.`, spots: [], ids: [] });

  // 4. near-perfect games (the game is already the unit)
  const perfect = (ms: AnalyzedMove[]) => ms.length >= 15 && ms.filter(top1).length / ms.length >= 0.9 && ms.reduce((s, m) => s + cap(m), 0) / ms.length <= 10;
  const pg = mine.filter((x) => x.ms.length >= 15), bg = base.filter((x) => x.ms.length >= 15);
  const pp = pg.filter((x) => perfect(x.ms)), bp = bg.filter((x) => perfect(x.ms));
  const w1 = wilson(pp.length, pg.length), w0 = wilson(bp.length, bg.length);
  const wText = (w: Rate) => (w.value === null ? '—' : `${w.k} sur ${w.n} parties [${p1(w.low!).replace(' %', '')} ; ${p1(w.high!)}]`);
  add({ key: 'perfect', title: 'Parties presque parfaites', group: 'qualité', z: pg.length >= 15 && bg.length >= 15 ? zProportions(pp.length, pg.length, bp.length, bg.length) : null,
    observed: wText(w1), baseline: wText(w0), minimum: '15 parties avec au moins 15 positions informatives, de chaque côté',
    method: 'Partie avec au moins 90 % de premiers choix et au plus 10 cp perdus par coup, sur au moins 15 positions informatives. Les parties sont les unités (intervalle de Wilson).', alternatives: ['Adversaire qui s’effondre vite (positions faciles à jouer).', 'Ouverture très bien connue prolongée au-delà du 8e coup.'],
    uncertainty: 'Événement rare des deux côtés : quelques parties suffisent à faire bouger la statistique.', spots: [], ids: pp.map((x) => x.a.game.id) });

  // 5. repeated outliers: games individually far above the baseline, after measuring how much games vary
  const p0 = clusterRatio(bMatch).value;
  const resid = (g: G) => { const n = g.ms.length, k = g.ms.filter(top1).length; return (k - p0! * n) / Math.sqrt(n * p0! * (1 - p0!)); };
  const bigBase = base.filter((x) => x.ms.length >= MIN_GAME_MOVES);
  // overdispersion: how much more games vary than if each move were an independent coin toss (at least 1)
  const phi = p0 !== null && p0 > 0 && p0 < 1 && bigBase.length >= 30 ? Math.max(1, bigBase.reduce((s, g) => s + resid(g) ** 2, 0) / bigBase.length) : null;
  const flagged = phi === null ? [] : long(mine).filter((x) => resid(x) / Math.sqrt(phi) >= 3);
  const lambda = long(mine).length * 0.00135, tail = poissonTail(flagged.length, lambda);
  add({ key: 'repeat', title: 'Parties isolément très au-dessus de la référence', group: 'qualité', z: phi !== null && long(mine).length >= 15 ? (flagged.length === 0 ? 0 : -normInv(tail)) : null,
    observed: `${flagged.length} partie(s) à 3 écarts-types ou plus`, baseline: phi === null ? '—' : `${lambda.toFixed(2)} attendue(s) par hasard sur ${long(mine).length} parties (dispersion entre parties ×${phi.toFixed(2).replace('.', ',')})`, minimum: '15 parties du joueur et 30 parties de référence, d’au moins 8 positions informatives',
    method: 'Pour chaque partie, écart entre son taux de premiers choix et celui de la référence, corrigé de la dispersion observée entre les parties de la référence ; nombre de parties à 3 écarts-types ou plus, comparé au hasard (loi de Poisson).',
    alternatives: ['Parties courtes ou forcées.', 'Adversaires très faibles ce jour-là.'], uncertainty: 'L’approximation normale est grossière pour une seule partie ; ce signal sert à pointer des parties à regarder.', spots: [], ids: flagged.map((x) => x.a.game.id) });

  // 5b. games decided fast: dominant play leaves few informative positions, so it is measured at the level of the game
  const decidedBy = (a: Analyzed, own: boolean) => a.analysis.moves.some((m) => m.ply > OPENING_PLIES && m.ply <= 60 && (own ? m.color === a.game.color : m.color !== a.game.color) && pov(m) >= 90);
  const baseGames = games.filter((a) => comparableOpp(a));
  // the same games on both sides: only games against an opponent of comparable rating
  const dMe = baseGames.filter((a) => decidedBy(a, true)).length, dOpp = baseGames.filter((a) => decidedBy(a, false)).length;
  const wd1 = wilson(dMe, baseGames.length), wd0 = wilson(dOpp, baseGames.length);
  add({ key: 'decided', title: 'Parties rapidement décidées en sa faveur', group: 'résultat', z: baseGames.length >= 30 ? zProportions(dMe, baseGames.length, dOpp, baseGames.length) : null,
    observed: wd1.value === null ? '—' : `${dMe} sur ${baseGames.length} parties [${p1(wd1.low!).replace(' %', '')} ; ${p1(wd1.high!)}]`, baseline: wd0.value === null ? '—' : `${dOpp} sur ${baseGames.length} parties pour les adversaires de niveau comparable [${p1(wd0.low!).replace(' %', '')} ; ${p1(wd0.high!)}]`,
    minimum: '30 parties contre un adversaire de niveau comparable',
    method: 'Part des parties où le joueur atteint 90 % de chances de gain avant le 30e coup, comparée à la même mesure pour ses adversaires de niveau comparable. Les positions décidées sont exclues des autres mesures : celle-ci regarde ce qu’elles cachent.',
    alternatives: ['Joueur plus fort que son classement.', 'Adversaires qui s’effondrent tôt (ouvertures piégeuses, cadences rapides).', 'Style très tactique.'],
    uncertainty: 'Les parties sont les unités (intervalle de Wilson). Mesure proche du score : elle varie avec le niveau réel.', spots: [], ids: baseGames.filter((a) => decidedBy(a, true)).map((a) => a.game.id) });

  // 6. evolution: last third against the rest (the player against themself)
  const third = Math.floor(mine.length / 3), recent = mine.slice(-third), before = mine.slice(0, mine.length - third);
  const mR = clusters(recent, all, top1), mE = clusters(before, all, top1);
  add({ key: 'evolution', title: 'Changement brusque dans le temps', group: 'évolution', z: third >= 10 && enough(mR, 100, 10) && enough(mE, 100, 10) ? zClusters(mR, mE) : null,
    observed: `${show(mR)} (dernier tiers)`, baseline: `${show(mE)} (avant)`, minimum: '30 parties et 100 positions dans chaque période',
    method: 'Accord avec le premier choix du moteur dans le dernier tiers des parties, comparé aux deux premiers tiers, avec variance robuste par partie.',
    alternatives: ['Vraie progression (travail, entraînement, retour après une pause).', 'Changement de cadence ou d’adversaires.'], uncertainty: 'Une progression réelle produit exactement ce signal : il ne vaut qu’avec d’autres.', spots: [], ids: recent.map((x) => x.a.game.id) });

  // 7. cadence: better with less time, compared with the baseline of each cadence (difference of differences)
  const cads = [...new Set(mine.map((x) => x.a.game.timeClass))].filter((c) => c in SPEED).map((c) => {
    const m = clusters(mine.filter((x) => x.a.game.timeClass === c), all, top1), b = clusters(base.filter((x) => x.a.game.timeClass === c), all, top1);
    return { c, m, b, ids: mine.filter((x) => x.a.game.timeClass === c).map((x) => x.a.game.id) };
  }).filter((x) => enough(x.m, 100, 10) && enough(x.b, 100, 10));
  let best: { z: number; fast: (typeof cads)[number]; slow: (typeof cads)[number] } | null = null;
  const edge = (x: (typeof cads)[number]) => { const a = clusterRatio(x.m), b = clusterRatio(x.b); return { d: a.value! - b.value!, v: a.variance! + b.variance! }; };
  for (const f of cads) for (const s of cads) if (SPEED[f.c] < SPEED[s.c]) {
    const ef = edge(f), es = edge(s), se = Math.sqrt(ef.v + es.v), z = se === 0 ? 0 : (ef.d - es.d) / se;
    if (!best || z > best.z) best = { z, fast: f, slow: s };
  }
  const edgeText = (x: (typeof cads)[number]) => { const e = edge(x); return `${e.d >= 0 ? '+' : '−'}${(100 * Math.abs(e.d)).toFixed(1)} points sur la référence en ${CAD[x.c] ?? x.c}`; };
  add({ key: 'cadence', title: 'Meilleur avec moins de temps', group: 'cadence', z: best ? best.z : null,
    observed: best ? edgeText(best.fast) : 'une seule cadence assez fournie', baseline: best ? edgeText(best.slow) : '—', minimum: '100 positions et 10 parties, pour le joueur et sa référence, dans au moins deux cadences',
    method: 'Dans chaque cadence, avance du joueur sur ses adversaires de niveau comparable (accord avec le premier choix du moteur) ; on regarde si cette avance est plus grande quand le temps est plus court, ce qui est inhabituel. Variance robuste par partie.',
    alternatives: ['Ouvertures ou adversaires différents selon la cadence.', 'Fatigue ou conditions différentes en parties longues.', 'Joueur spécialiste des cadences rapides.'], uncertainty: 'Comparer l’avance sur la référence de chaque cadence enlève une partie des différences d’adversaires, pas toutes.', spots: [], ids: best ? best.fast.ids : [] });

  // 8. time: complex positions solved very fast, only when the clocks exist
  const timed = (m: AnalyzedMove) => complex(m) && typeof m.spent === 'number';
  const noBullet = (gs: G[]) => gs.filter((x) => x.a.game.timeClass !== 'bullet');
  const quick = (m: AnalyzedMove) => top1(m) && m.spent! <= 2;
  const mT = clusters(noBullet(mine), timed, quick), bT = clusters(noBullet(base), timed, quick);
  add({ key: 'time', title: 'Coups uniques trouvés en moins de 2 secondes', group: 'temps', z: enough(mT, 30, 15) && enough(bT, 30, 15) ? zClusters(mT, bT) : null,
    observed: show(mT, 'positions complexes avec horloge'), baseline: show(bT, 'positions complexes avec horloge'), minimum: '30 positions complexes avec horloge réparties sur 15 parties, de chaque côté, hors bullet',
    method: 'Dans les positions où un seul coup tenait, part des fois où il est trouvé en 2 secondes ou moins, avec variance robuste par partie. Les humains réfléchissent en général plus longtemps quand la position est difficile.',
    alternatives: ['Coup préparé pendant le temps de l’adversaire (pré-calcul).', 'Motif évident pour ce joueur.', 'Horloge imprécise ou incrément mal lu.'], uncertainty: `${ciNote} Les horloges Chess.com sont à la seconde près, voire au dixième.`, spots: P.filter((x) => x.a.game.timeClass !== 'bullet' && timed(x.m) && quick(x.m)).slice(-30).map((x) => spot(x.a, x.m, 'Coup unique joué très vite')), ids: [] });

  // 9. rating level: needs validated rating-band references
  add({ key: 'level', title: 'Qualité de jeu par rapport au classement', group: 'niveau', z: null,
    observed: '—', baseline: opts.referencesValidated ? '—' : 'Références par tranche Elo pas encore validées', minimum: 'des références par tranche Elo validées',
    method: 'Comparer la qualité de jeu à celle des joueurs du même classement et de la même cadence.', alternatives: [], uncertainty: 'Non calculé tant que les références ne sont pas validées.', spots: [], ids: [] });

  // overall reading: groups, not signals, so that correlated measures of quality count once
  const rank: Record<Level, number> = { insuffisant: 0, normal: 1, écart: 2, marqué: 3 };
  const strongest = (g: Group) => {
    const list = signals.filter((s) => s.group === g), top = list.reduce<Level>((l, s) => (rank[s.level] > rank[l] ? s.level : l), 'insuffisant');
    // one measure of move quality alone, however far, is capped at "deviation": the quality group is marked only when
    // at least two of its measures agree (a single one is too easily explained by an underrated player)
    const agreeing = list.filter((s) => rank[s.level] >= rank.écart).length;
    return g === 'qualité' && top === 'marqué' && agreeing < 2 ? 'écart' : top;
  };
  const groups = (['qualité', 'résultat', 'temps', 'évolution', 'cadence'] as Group[]).map((g) => ({ g, l: strongest(g) }));
  const computed = signals.filter((s) => s.level !== 'insuffisant').length;
  const dev = groups.filter((x) => x.l === 'écart' || x.l === 'marqué').length, quality = groups[0].l;
  const status: FairPlay['status'] = computed < 3 || quality === 'insuffisant' ? 'insuffisant' : !dev ? 'normal' : quality === 'marqué' && dev >= 2 ? 'fort' : dev >= 2 || quality === 'marqué' ? 'examiner' : 'faible';
  const HEAD: Record<FairPlay['status'], string> = {
    insuffisant: 'Données insuffisantes pour une lecture statistique.',
    normal: 'Aucun écart statistique notable par rapport aux adversaires de niveau comparable.',
    faible: 'Un écart statistique isolé : à lui seul, il ne signifie rien de particulier.',
    examiner: 'Comportement inhabituel sur plusieurs mesures : un examen humain des parties est recommandé.',
    fort: 'Écarts statistiques marqués et convergents : un examen humain attentif est nécessaire avant toute conclusion.',
  };
  const ownMoves = games.filter((a) => kept.has(a)).flatMap((a) => ownAll(a).filter((m) => m.ply > OPENING_PLIES)).length;
  const oppMoves = base.flatMap((x) => oppAll(x.a).filter((m) => m.ply > OPENING_PLIES)).length;
  const gaps = base.map((x) => rating(x.a) - x.a.game.opponentRating);
  return {
    status, headline: HEAD[status], signals,
    data: {
      analyses: list.length, used: games.length, method: group.key, dropped: group.dropped, informative: P.length, short, baselineGames: base.length, baselineMoves: B.length,
      excludedRating: mine.length - base.length, ratingGap: gaps.length ? gaps.reduce((s, v) => s + v, 0) / gaps.length : null,
      coverage: { player: ownMoves ? P.length / ownMoves : null, baseline: oppMoves ? B.length / oppMoves : null },
      designEffect: designEffect(mMatch),
      period: games.length ? [games[0].game.endTime, games.at(-1)!.game.endTime] : null,
    },
  };
}
