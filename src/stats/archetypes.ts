/**
 * Player archetypes from measured indicators only. A player may have several, or none.
 * Each one says what was measured, on how many games, against which threshold, and points to the real moves.
 * The thresholds are NeuilleChess choices, not yet calibrated against rating-band references (see references/):
 * the page says so.
 */
import type { AnalyzedMove } from '../analysis/analyze';
import type { Spot } from '../explore';
import { accuracy, isError, mean, playerMoves, rate, type Analyzed } from './stats';
import { isForcing, pov, stdev } from './style';

export type Confidence = 'élevée' | 'modérée' | 'faible';
export interface Indicator { label: string; value: number | null; threshold: number; op: '≥' | '≤'; unit: string; ok: boolean | null; sample: string; }
export interface Archetype {
  key: string; title: string; idea: string;
  status: 'oui' | 'non' | 'insuffisant';
  confidence: Confidence | null;
  indicators: Indicator[];
  /** The sample the decision rests on, and the minimum it needs. */
  games: number; minimum: string;
  why: string;
  spots: Spot[]; ids: string[];
}

const GOOD = new Set(['best', 'excellent', 'great', 'brilliant']);
const spot = (a: Analyzed, m: AnalyzedMove, what: string): Spot => ({ gameId: a.game.id, ply: m.ply, label: `${what} · vs ${a.game.opponent}, coup ${Math.ceil(m.ply / 2)}` });
const r1 = (v: number | null) => (v === null ? '—' : String(Math.round(v * 10) / 10).replace('.', ','));

/**
 * Confidence from the sample and the margin: twice the minimum sample and a clear margin (10 % of the threshold) is
 * "élevée"; a value within 3 % of a threshold is "faible"; anything else "modérée".
 */
export function confidence(indicators: Indicator[], sampleRatio: number): Confidence {
  const margins = indicators.map((i) => (i.value === null ? 0 : Math.abs(i.value - i.threshold) / Math.max(1, Math.abs(i.threshold))));
  const tight = Math.min(...margins);
  if (tight < 0.03) return 'faible';
  return sampleRatio >= 2 && tight >= 0.1 ? 'élevée' : 'modérée';
}

function decide(key: string, title: string, idea: string, enough: boolean, ratio: number, games: number, minimum: string, indicators: Indicator[], explain: (ok: boolean) => string, spots: Spot[] = [], ids: string[] = []): Archetype {
  if (!enough) return { key, title, idea, status: 'insuffisant', confidence: null, indicators: indicators.map((i) => ({ ...i, ok: null })), games, minimum, why: `Données insuffisantes : il faut ${minimum}.`, spots: [], ids: [] };
  const ok = indicators.every((i) => i.ok);
  return { key, title, idea, status: ok ? 'oui' : 'non', confidence: confidence(indicators, ratio), indicators, games, minimum, why: explain(ok), spots: ok ? spots : [], ids: ok ? ids : [] };
}
const ind = (label: string, value: number | null, op: '≥' | '≤', threshold: number, unit: string, sample: string): Indicator =>
  ({ label, value, op, threshold, unit, sample, ok: value === null ? null : op === '≥' ? value >= threshold : value <= threshold });

export function archetypes(list: Analyzed[]): Archetype[] {
  const n = list.length;
  const own = list.flatMap((a) => playerMoves(a).map((m) => ({ a, m })));
  const perGame = list.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null);
  const sd = perGame.length >= 2 ? stdev(perGame) : null;
  const overall = accuracy(own.map((x) => x.m));
  const out: Archetype[] = [];

  // L'Attaquant
  const forcing = own.filter((x) => isForcing(x.m.san));
  const sacrifices = own.filter((x) => x.m.category === 'brilliant');
  const forcingShare = rate(forcing.length, own.length), forcingAcc = mean(forcing.map((x) => x.m.accuracy));
  out.push(decide('attacker', 'L’Attaquant', 'Joue beaucoup de coups forçants, et les joue bien.', n >= 15 && own.length >= 300, Math.min(n / 15, own.length / 300), n, '15 parties analysées et 300 coups',
    [ind('Coups forçants (prises, échecs)', forcingShare, '≥', 35, ' %', `${own.length} coups`), ind('Précision de ces coups', forcingAcc, '≥', 80, ' /100', `${forcing.length} coups forçants`)],
    (ok) => `${r1(forcingShare)} % de tes coups sont des prises ou des échecs, joués avec une précision de ${r1(forcingAcc)}. ${sacrifices.length} sacrifice(s) correct(s) repéré(s).${ok ? '' : ' Il faut au moins 35 % et 80.'}`,
    [...sacrifices, ...forcing.filter((x) => x.m.category === 'great')].slice(-30).map((x) => spot(x.a, x.m, x.m.category === 'brilliant' ? 'Sacrifice correct' : 'Coup forçant très bon'))));

  // Le Défenseur
  const difficult = list.filter((a) => playerMoves(a).some((m) => pov(m) <= 20));
  const saved = difficult.filter((a) => a.game.result !== 'loss' && !a.game.unfinished);
  const saveRate = rate(saved.length, difficult.length);
  out.push(decide('defender', 'Le Défenseur', 'Sauve des parties qui semblaient perdues.', difficult.length >= 6, difficult.length / 6, difficult.length, '6 parties où tes chances sont tombées à 20 % ou moins',
    [ind('Parties sauvées (nulle ou victoire)', saveRate, '≥', 35, ' %', `${difficult.length} parties difficiles`)],
    (ok) => `Sur ${difficult.length} parties où tes chances sont tombées à 20 % ou moins, tu en as sauvé ${saved.length} (${r1(saveRate)} %).${ok ? '' : ' Il en faut 35 %.'}`, [], saved.map((a) => a.game.id)));

  // Le Tacticien
  const sharp = own.filter((x) => (x.m.gap ?? 0) >= 15);
  const chances = own.filter((x) => isForcing(x.m.bestSan) && ((x.m.missedTactic || x.m.missedMate) || (x.m.uci === x.m.bestUci && (x.m.gap ?? 0) >= 10)));
  const sharpAcc = mean(sharp.map((x) => x.m.accuracy)), seized = rate(chances.filter((x) => x.m.uci === x.m.bestUci).length, chances.length);
  out.push(decide('tactician', 'Le Tacticien', 'Trouve le coup quand un seul coup tient.', sharp.length >= 40 && chances.length >= 15, Math.min(sharp.length / 40, chances.length / 15), new Set(sharp.map((x) => x.a.game.id)).size, '40 positions à coup unique et 15 occasions tactiques',
    [ind('Précision quand un seul coup tenait', sharpAcc, '≥', 75, ' /100', `${sharp.length} positions`), ind('Occasions tactiques saisies', seized, '≥', 55, ' %', `${chances.length} occasions`)],
    (ok) => `Précision de ${r1(sharpAcc)} quand un seul coup tenait (${sharp.length} positions), ${r1(seized)} % des occasions tactiques saisies.${ok ? '' : ' Il faut 75 et 55 %.'}`,
    sharp.filter((x) => x.m.uci === x.m.bestUci).slice(-30).map((x) => spot(x.a, x.m, 'Coup unique trouvé'))));

  // Le Stratège
  const calm = own.filter((x) => x.m.gap !== undefined && x.m.gap < 5 && !isForcing(x.m.bestSan));
  const calmAcc = mean(calm.map((x) => x.m.accuracy));
  out.push(decide('strategist', 'Le Stratège', 'Précis dans les positions calmes, et constant.', calm.length >= 60 && perGame.length >= 10, Math.min(calm.length / 60, perGame.length / 10), perGame.length, '60 coups en position calme et 10 parties',
    [ind('Précision en position calme', calmAcc, '≥', 88, ' /100', `${calm.length} coups`), ind('Écart-type de la précision par partie', sd, '≤', 10, ' pt', `${perGame.length} parties`)],
    (ok) => `Précision de ${r1(calmAcc)} quand plusieurs coups se valent, et une précision qui varie de ${r1(sd)} points d’une partie à l’autre.${ok ? '' : ' Il faut 88 et 10 au plus.'}`,
    [], [...list].filter((a) => (accuracy(playerMoves(a)) ?? 0) >= 88).map((a) => a.game.id)));

  // Le Spécialiste des finales
  const end = own.filter((x) => x.m.phase === 'endgame'), endGames = new Set(end.map((x) => x.a.game.id)).size;
  const endAcc = accuracy(end.map((x) => x.m));
  out.push(decide('endgame', 'Le Spécialiste des finales', 'Joue mieux en finale que dans le reste de la partie.', end.length >= 40 && endGames >= 5, Math.min(end.length / 40, endGames / 5), endGames, '40 coups de finale dans 5 parties',
    [ind('Précision en finale', endAcc, '≥', 80, ' /100', `${end.length} coups`), ind('Écart avec ta précision globale', endAcc === null || overall === null ? null : endAcc - overall, '≥', 3, ' pt', `${own.length} coups au total`)],
    (ok) => `Précision de ${r1(endAcc)} en finale contre ${r1(overall)} en moyenne.${ok ? '' : ' Il faut 80 et au moins 3 points de plus que ta moyenne.'}`,
    end.filter((x) => GOOD.has(x.m.category)).slice(-30).map((x) => spot(x.a, x.m, 'Bon coup en finale'))));

  // Le Prudent
  const blunders = mean(list.map((a) => playerMoves(a).filter((m) => m.category === 'blunder').length)), mistakes = mean(list.map((a) => playerMoves(a).filter((m) => m.category === 'mistake').length));
  const clean = list.filter((a) => !playerMoves(a).some(isError));
  out.push(decide('careful', 'Le Prudent', 'Fait rarement de grosses erreurs.', n >= 15, n / 15, n, '15 parties analysées',
    [ind('Gaffes par partie', blunders, '≤', 0.4, '', `${n} parties`), ind('Erreurs par partie', mistakes, '≤', 0.8, '', `${n} parties`)],
    (ok) => `${r1(blunders)} gaffe et ${r1(mistakes)} erreur par partie en moyenne ; ${clean.length} partie(s) sans aucune erreur.${ok ? '' : ' Il faut 0,4 et 0,8 au plus.'}`, [], clean.map((a) => a.game.id)));

  // L'Opportuniste
  const punish: { a: Analyzed; m: AnalyzedMove }[] = [], chancesGiven: number[] = [0];
  for (const a of list) {
    const ms = a.analysis.moves;
    for (let i = 0; i + 1 < ms.length; i++) if (ms[i].color !== a.game.color && isError(ms[i]) && ms[i + 1].color === a.game.color) { chancesGiven[0]++; if (GOOD.has(ms[i + 1].category)) punish.push({ a, m: ms[i + 1] }); }
  }
  const punishRate = rate(punish.length, chancesGiven[0]);
  out.push(decide('opportunist', 'L’Opportuniste', 'Punit tout de suite les erreurs adverses.', chancesGiven[0] >= 20, chancesGiven[0] / 20, new Set(punish.map((x) => x.a.game.id)).size, '20 erreurs ou gaffes adverses',
    [ind('Erreurs adverses punies au coup suivant', punishRate, '≥', 60, ' %', `${chancesGiven[0]} erreurs adverses`)],
    (ok) => `Après ${chancesGiven[0]} erreurs ou gaffes adverses, tu as joué un coup excellent ou meilleur ${punish.length} fois (${r1(punishRate)} %).${ok ? '' : ' Il en faut 60 %.'}`,
    punish.slice(-30).map((x) => spot(x.a, x.m, 'Erreur adverse punie'))));

  // Le Régulier
  out.push(decide('regular', 'Le Régulier', 'Garde le même niveau d’une partie à l’autre.', perGame.length >= 15, perGame.length / 15, perGame.length, '15 parties analysées',
    [ind('Écart-type de la précision par partie', sd, '≤', 8, ' pt', `${perGame.length} parties`)],
    (ok) => `Ta précision varie de ${r1(sd)} points d’une partie à l’autre (écart-type).${ok ? '' : ' Il faut 8 au plus.'}`));

  // Le Finisseur
  const winning = list.filter((a) => playerMoves(a).some((m) => pov(m) >= 80) && !a.game.unfinished);
  const converted = winning.filter((a) => a.game.result === 'win'), conv = rate(converted.length, winning.length);
  out.push(decide('finisher', 'Le Finisseur', 'Gagne les positions gagnantes.', winning.length >= 6, winning.length / 6, winning.length, '6 parties où tu as atteint 80 % de chances',
    [ind('Positions gagnantes converties', conv, '≥', 85, ' %', `${winning.length} parties`)],
    (ok) => `${converted.length} victoires sur ${winning.length} parties où tu as atteint 80 % de chances (${r1(conv)} %).${ok ? '' : ' Il en faut 85 %.'}`, [], converted.map((a) => a.game.id)));

  // Le Combattant
  const behind = list.filter((a) => playerMoves(a).some((m) => pov(m) <= 35) && !a.game.unfinished);
  const points = behind.reduce((s, a) => s + (a.game.result === 'win' ? 1 : a.game.result === 'draw' ? 0.5 : 0), 0), score = rate(points, behind.length);
  const behindMoves = own.filter((x) => pov(x.m) <= 35), behindAcc = mean(behindMoves.map((x) => x.m.accuracy));
  out.push(decide('fighter', 'Le Combattant', 'Marque des points en position défavorable.', behind.length >= 8, behind.length / 8, behind.length, '8 parties où tes chances sont tombées à 35 % ou moins',
    [ind('Points marqués dans ces parties', score, '≥', 35, ' %', `${behind.length} parties`), ind('Précision en position défavorable', behindAcc, '≥', 70, ' /100', `${behindMoves.length} coups`)],
    (ok) => `${points} point(s) sur ${behind.length} parties mal engagées (${r1(score)} %), avec une précision de ${r1(behindAcc)} dans ces positions.${ok ? '' : ' Il faut 35 % et 70.'}`,
    [], behind.filter((a) => a.game.result !== 'loss').map((a) => a.game.id)));

  return out;
}
