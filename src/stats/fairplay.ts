/**
 * Fair Play: statistical deviations in a player's moves, for a private, human review. Never a verdict.
 *
 * Method, in short:
 * - Only analyses made the same way (same engine, same depth, final) are used.
 * - Short games (fewer than 8 informative moves for the player) are left out: they are mostly forced lines or quick collapses.
 * - Only informative positions count: after the first 8 moves of each side (opening knowledge), not decided
 *   (winning chances between 10 % and 90 %), with a known second-best move.
 * - The baseline is the opponents of the same games, rated within ±150 points of the player at that game: same engine,
 *   same depth, same time controls, comparable level. It is not calibrated on known cases: no output is a probability.
 * - Each signal is a one-sided z statistic ("better than the baseline"). Eight signals are looked at together, so the
 *   thresholds are raised: 2.5 (deviation) and 3.5 (marked), instead of the usual 2.
 * - Signals measuring move quality are correlated: together they count as one group in the overall reading.
 */
import type { AnalyzedMove } from '../analysis/analyze';
import type { Spot } from '../explore';
import { comparableGroup } from './comparable';
import type { Analyzed } from './stats';
import { pov } from './style';

export type Level = 'insuffisant' | 'normal' | 'écart' | 'marqué';
export const Z_DEVIATION = 2.5, Z_MARKED = 3.5, RATING_WINDOW = 150, OPENING_PLIES = 16, MIN_GAME_MOVES = 8;
export type Group = 'qualité' | 'temps' | 'évolution' | 'cadence' | 'niveau';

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
  data: { analyses: number; used: number; method: string | null; dropped: { provisional: number; otherMethod: number }; informative: number; short: number; baselineGames: number; baselineMoves: number; excludedRating: number; period: [number, number] | null };
}

/** Wilson 95 % interval of a proportion. */
export function wilson(k: number, n: number): Rate {
  if (!n) return { k, n, value: null, low: null, high: null };
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { k, n, value: p, low: (c - m) / d, high: (c + m) / d };
}
/** One-sided two-proportion z: positive when the player's rate is above the baseline's. */
export function zProportions(k1: number, n1: number, k0: number, n0: number) {
  if (!n1 || !n0) return null;
  const p = (k1 + k0) / (n1 + n0), se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n0));
  return se === 0 ? 0 : (k1 / n1 - k0 / n0) / se;
}
/** Welch z on means: positive when the player's mean is LOWER (losing fewer centipawns). */
export function zMeansLower(a: number[], b: number[]) {
  if (a.length < 2 || b.length < 2) return null;
  const m = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length, v = (x: number[]) => { const mu = m(x); return x.reduce((s, y) => s + (y - mu) ** 2, 0) / (x.length - 1); };
  const se = Math.sqrt(v(a) / a.length + v(b) / b.length);
  return se === 0 ? 0 : (m(b) - m(a)) / se;
}
/** Inverse of the standard normal distribution (Acklam), to read a p-value as a z. */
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

/** Positions that say something about a player: past the opening, not already decided, with a known alternative. */
export const informative = (m: AnalyzedMove) => m.ply > OPENING_PLIES && m.gap !== undefined && pov(m) > 10 && pov(m) < 90;
const top1 = (m: AnalyzedMove) => m.uci === m.bestUci;
const complex = (m: AnalyzedMove) => (m.gap ?? 0) >= 15;
const pct = (r: Rate) => (r.value === null ? '—' : `${(100 * r.value).toFixed(1)} % [${(100 * r.low!).toFixed(1)} ; ${(100 * r.high!).toFixed(1)}]`);
const spot = (a: Analyzed, m: AnalyzedMove, what: string): Spot => ({ gameId: a.game.id, ply: m.ply, label: `${what} · vs ${a.game.opponent}, coup ${Math.ceil(m.ply / 2)}` });
const SPEED: Record<string, number> = { bullet: 0, blitz: 1, rapid: 2, daily: 3 };
const CAD: Record<string, string> = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapide', daily: 'différé' };

export function fairPlay(list: Analyzed[], opts: { referencesValidated?: boolean } = {}): FairPlay {
  const group = comparableGroup(list);
  const games = [...group.kept].sort((a, b) => a.game.endTime - b.game.endTime);
  // the player's moves, and the baseline: opponents of comparable rating in the same games
  const all = games.map((a) => ({ a, ms: a.analysis.moves.filter((m) => m.color === a.game.color && informative(m)) }));
  const mine = all.filter((x) => x.ms.length >= MIN_GAME_MOVES), short = all.length - mine.length;
  const kept = new Set(mine.map((x) => x.a));
  const comparableOpp = (a: Analyzed) => a.game.opponentRating > 0 && Math.abs(a.game.opponentRating - (a.game.ratingBefore ?? a.game.rating)) <= RATING_WINDOW;
  const base = games.filter((a) => kept.has(a) && comparableOpp(a)).map((a) => ({ a, ms: a.analysis.moves.filter((m) => m.color !== a.game.color && informative(m)) }));
  const P = mine.flatMap((x) => x.ms.map((m) => ({ a: x.a, m }))), B = base.flatMap((x) => x.ms.map((m) => ({ a: x.a, m })));
  const signals: Signal[] = [];
  const add = (s: Omit<Signal, 'level'>) => signals.push({ ...s, level: level(s.z) });
  const common = 'Adversaires des mêmes parties, classés à ±150 points du joueur, analysés par le même moteur à la même profondeur.';

  // 1. agreement with the engine's first choice
  const p1 = wilson(P.filter((x) => top1(x.m)).length, P.length), b1 = wilson(B.filter((x) => top1(x.m)).length, B.length);
  add({ key: 'match', title: 'Accord avec le premier choix du moteur', group: 'qualité', z: P.length >= 150 && B.length >= 150 ? zProportions(p1.k, p1.n, b1.k, b1.n) : null,
    observed: `${pct(p1)} des positions informatives (${P.length})`, baseline: `${pct(b1)} (${B.length} positions)`, minimum: '150 positions informatives de chaque côté',
    method: `Part des coups identiques au premier choix du moteur, hors ouverture et positions décidées. Test unilatéral de deux proportions. Référence : ${common}`,
    alternatives: ['Joueur plus fort que ses adversaires du moment (classement en retard sur le niveau réel, compte récent).', 'Positions simples ou forcées que le filtre n’a pas écartées.', 'Préparation ou style qui mène à des positions connues.'],
    uncertainty: 'Les deux intervalles à 95 % sont donnés ; la référence n’est pas calibrée sur des cas connus.', spots: [], ids: [] });

  // 2. complex positions: only one good move
  const pc = P.filter((x) => complex(x.m)), bc = B.filter((x) => complex(x.m));
  const p2 = wilson(pc.filter((x) => top1(x.m)).length, pc.length), b2 = wilson(bc.filter((x) => top1(x.m)).length, bc.length);
  add({ key: 'complex', title: 'Coups uniques trouvés dans les positions complexes', group: 'qualité', z: pc.length >= 40 && bc.length >= 40 ? zProportions(p2.k, p2.n, b2.k, b2.n) : null,
    observed: `${pct(p2)} (${pc.length} positions où un seul coup tenait)`, baseline: `${pct(b2)} (${bc.length} positions)`, minimum: '40 positions complexes de chaque côté',
    method: `Positions où le deuxième choix du moteur perd au moins 15 points de chances de gain ; part des fois où le coup unique est joué. ${common}`,
    alternatives: ['Bon calculateur tactique.', 'Motifs déjà rencontrés (entraînement tactique).', 'Petit nombre de positions : forte variabilité.'],
    uncertainty: 'Peu de positions par joueur en général : l’intervalle est large.', spots: pc.filter((x) => top1(x.m)).slice(-30).map((x) => spot(x.a, x.m, 'Coup unique trouvé')), ids: [] });

  // 3. centipawn loss
  const cap = (m: AnalyzedMove) => Math.min(500, m.cpLoss);
  const zc = P.length >= 150 && B.length >= 150 ? zMeansLower(P.map((x) => cap(x.m)), B.map((x) => cap(x.m))) : null;
  const mean = (l: number[]) => (l.length ? l.reduce((s, v) => s + v, 0) / l.length : null);
  add({ key: 'cpl', title: 'Perte moyenne en centipions', group: 'qualité', z: zc,
    observed: `${mean(P.map((x) => cap(x.m)))?.toFixed(1) ?? '—'} cp par coup`, baseline: `${mean(B.map((x) => cap(x.m)))?.toFixed(1) ?? '—'} cp par coup`, minimum: '150 positions informatives de chaque côté',
    method: `Moyenne des pertes par coup (plafonnées à 500), test de Welch unilatéral (joueur plus bas que la référence). ${common}`,
    alternatives: ['Niveau réel supérieur au classement.', 'Parties plus calmes que celles des adversaires.'], uncertainty: 'Les pertes sont très dispersées : quelques grosses erreurs changent beaucoup la moyenne.', spots: [], ids: [] });

  // 4. near-perfect games
  const perfect = (ms: AnalyzedMove[]) => ms.length >= 15 && ms.filter(top1).length / ms.length >= 0.9 && ms.reduce((s, m) => s + cap(m), 0) / ms.length <= 10;
  const pg = mine.filter((x) => x.ms.length >= 15), bg = base.filter((x) => x.ms.length >= 15);
  const pp = pg.filter((x) => perfect(x.ms)), bp = bg.filter((x) => perfect(x.ms));
  add({ key: 'perfect', title: 'Parties presque parfaites', group: 'qualité', z: pg.length >= 15 && bg.length >= 15 ? zProportions(pp.length, pg.length, bp.length, bg.length) : null,
    observed: `${pp.length} sur ${pg.length} parties`, baseline: `${bp.length} sur ${bg.length} parties`, minimum: '15 parties avec au moins 15 positions informatives, de chaque côté',
    method: 'Partie avec au moins 90 % de premiers choix et au plus 10 cp perdus par coup, sur au moins 15 positions informatives.', alternatives: ['Adversaire qui s’effondre vite (positions faciles à jouer).', 'Ouverture très bien connue prolongée au-delà du 8e coup.'],
    uncertainty: 'Événement rare des deux côtés : quelques parties suffisent à faire bouger la statistique.', spots: [], ids: pp.map((x) => x.a.game.id) });

  // 5. repeated outliers: games individually far above the baseline, against what chance alone would give
  const p0 = b1.value;
  const flagged = p0 === null ? [] : pg.filter((x) => { const n = x.ms.length, k = x.ms.filter(top1).length; return (k / n - p0) / Math.sqrt((p0 * (1 - p0)) / n) >= 3; });
  const lambda = pg.length * 0.00135, tail = poissonTail(flagged.length, lambda);
  add({ key: 'repeat', title: 'Parties isolément très au-dessus de la référence', group: 'qualité', z: p0 !== null && pg.length >= 15 && B.length >= 150 ? (flagged.length === 0 ? 0 : -normInv(tail)) : null,
    observed: `${flagged.length} partie(s) à 3 écarts-types ou plus`, baseline: `${lambda.toFixed(2)} attendue(s) par hasard sur ${pg.length} parties`, minimum: '15 parties et une référence de 150 positions',
    method: 'Pour chaque partie, écart entre son taux de premiers choix et celui de la référence ; nombre de parties à 3 écarts-types ou plus, comparé à ce que le hasard donne (loi de Poisson).',
    alternatives: ['Parties courtes ou forcées.', 'Adversaires très faibles ce jour-là.'], uncertainty: 'Suppose des positions indépendantes, ce qui n’est qu’approximatif.', spots: [], ids: flagged.map((x) => x.a.game.id) });

  // 6. evolution: last third against the rest
  const third = Math.floor(mine.length / 3), recent = mine.slice(-third), before = mine.slice(0, mine.length - third);
  const r = recent.flatMap((x) => x.ms), e = before.flatMap((x) => x.ms);
  const rr = wilson(r.filter(top1).length, r.length), er = wilson(e.filter(top1).length, e.length);
  add({ key: 'evolution', title: 'Changement brusque dans le temps', group: 'évolution', z: third >= 10 && r.length >= 100 && e.length >= 100 ? zProportions(rr.k, rr.n, er.k, er.n) : null,
    observed: `${pct(rr)} sur les ${recent.length} dernières parties`, baseline: `${pct(er)} sur les ${before.length} précédentes`, minimum: '30 parties et 100 positions dans chaque période',
    method: 'Accord avec le premier choix du moteur dans le dernier tiers des parties, comparé aux deux premiers tiers (le joueur comparé à lui-même).',
    alternatives: ['Vraie progression (travail, entraînement, retour après une pause).', 'Changement de cadence ou d’adversaires.'], uncertainty: 'Une progression réelle produit exactement ce signal : il ne vaut qu’avec d’autres.', spots: [], ids: recent.map((x) => x.a.game.id) });

  // 7. cadence: better with less time is unusual
  const byCad = [...new Set(mine.map((x) => x.a.game.timeClass))].filter((c) => c in SPEED).map((c) => { const ms = mine.filter((x) => x.a.game.timeClass === c).flatMap((x) => x.ms); return { c, ms, r: wilson(ms.filter(top1).length, ms.length), ids: mine.filter((x) => x.a.game.timeClass === c).map((x) => x.a.game.id) }; }).filter((x) => x.ms.length >= 100);
  let best: { z: number; fast: (typeof byCad)[number]; slow: (typeof byCad)[number] } | null = null;
  for (const f of byCad) for (const s of byCad) if (SPEED[f.c] < SPEED[s.c]) { const z = zProportions(f.r.k, f.r.n, s.r.k, s.r.n)!; if (!best || z > best.z) best = { z, fast: f, slow: s }; }
  add({ key: 'cadence', title: 'Meilleur avec moins de temps', group: 'cadence', z: best ? best.z : null,
    observed: best ? `${pct(best.fast.r)} en ${CAD[best.fast.c]}` : 'une seule cadence assez fournie', baseline: best ? `${pct(best.slow.r)} en ${CAD[best.slow.c]}` : '—', minimum: '100 positions informatives dans au moins deux cadences',
    method: 'Accord avec le premier choix du moteur selon la cadence ; on regarde si une cadence plus rapide donne un meilleur accord qu’une plus lente, ce qui est inhabituel.',
    alternatives: ['Cadence rapide jouée surtout contre des adversaires plus faibles.', 'Ouvertures différentes selon la cadence.', 'Fatigue ou conditions différentes en parties longues.'], uncertainty: 'Les adversaires ne sont pas les mêmes d’une cadence à l’autre.', spots: [], ids: best ? best.fast.ids : [] });

  // 8. time: complex positions solved very fast, only when the clocks exist
  const timed = (l: { a: Analyzed; m: AnalyzedMove }[]) => l.filter((x) => complex(x.m) && typeof x.m.spent === 'number' && x.a.game.timeClass !== 'bullet');
  const pt = timed(P), bt = timed(B);
  const quick = (l: typeof pt) => l.filter((x) => top1(x.m) && x.m.spent! <= 2);
  const q1 = wilson(quick(pt).length, pt.length), q0 = wilson(quick(bt).length, bt.length);
  add({ key: 'time', title: 'Coups uniques trouvés en moins de 2 secondes', group: 'temps', z: pt.length >= 30 && bt.length >= 30 ? zProportions(q1.k, q1.n, q0.k, q0.n) : null,
    observed: `${pct(q1)} (${pt.length} positions complexes avec horloge)`, baseline: `${pct(q0)} (${bt.length})`, minimum: '30 positions complexes avec horloge de chaque côté, hors bullet',
    method: 'Dans les positions où un seul coup tenait, part des fois où il est trouvé en 2 secondes ou moins. Les humains réfléchissent en général plus longtemps quand la position est difficile.',
    alternatives: ['Coup préparé pendant le temps de l’adversaire (pré-calcul).', 'Motif évident pour ce joueur.', 'Horloge imprécise ou incrément mal lu.'], uncertainty: 'Les horloges Chess.com sont à la seconde près, voire au dixième.', spots: quick(pt).slice(-30).map((x) => spot(x.a, x.m, 'Coup unique joué très vite')), ids: [] });

  // 9. rating level: needs validated rating-band references
  add({ key: 'level', title: 'Qualité de jeu par rapport au classement', group: 'niveau', z: null,
    observed: '—', baseline: opts.referencesValidated ? '—' : 'Références par tranche Elo pas encore validées', minimum: 'des références par tranche Elo validées',
    method: 'Comparer la qualité de jeu à celle des joueurs du même classement et de la même cadence.', alternatives: [], uncertainty: 'Non calculé tant que les références ne sont pas validées.', spots: [], ids: [] });

  // overall reading: groups, not signals, so that correlated measures of quality count once
  const strongest = (g: Group) => signals.filter((s) => s.group === g).reduce<Level>((l, s) => (s.level === 'marqué' || l === 'marqué' ? 'marqué' : s.level === 'écart' || l === 'écart' ? 'écart' : s.level === 'normal' || l === 'normal' ? 'normal' : l), 'insuffisant');
  const groups = (['qualité', 'temps', 'évolution', 'cadence'] as Group[]).map((g) => ({ g, l: strongest(g) }));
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
  return {
    status, headline: HEAD[status], signals,
    data: { analyses: list.length, used: games.length, method: group.key, dropped: group.dropped, informative: P.length, baselineGames: base.length, baselineMoves: B.length, excludedRating: mine.length - base.length, short,
      period: games.length ? [games[0].game.endTime, games.at(-1)!.game.endTime] : null },
  };
}
