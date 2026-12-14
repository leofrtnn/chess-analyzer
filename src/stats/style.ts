/** Playing-style dimensions, each computed from measurable data with a minimum sample. */
import { accuracy, mean, playerMoves, type Analyzed } from './stats';
import type { AnalyzedMove } from '../analysis/analyze';

export interface Dimension { key: string; label: string; score: number | null; sample: string; how: string; }
const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));
export const pov = (m: AnalyzedMove, w = m.winBefore) => (m.color === 'w' ? w : 100 - w);
/** A tactical chance: the best move is a capture or a check, and it is clearly better than the next one (10 points of winning chances). Found or missed, the same test. */
export const tacticalChance = (m: AnalyzedMove) => isForcing(m.bestSan) && (m.gap ?? 0) >= 10;
export const stdev = (a: number[]) => { const m = mean(a); return m === null ? null : Math.sqrt(mean(a.map((x) => (x - m) ** 2))!); };

/** A capture or a check, read from the notation: replaying thousands of positions froze the profile for seconds. */
export const isForcing = (san: string) => /[x+#]/.test(san);

export function style(list: Analyzed[]) {
  const all = list.flatMap(playerMoves);
  const forcing = all.filter((m) => isForcing(m.san));
  const chances = all.filter((m) => isForcing(m.bestSan));
  const acc = list.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null);
  const end = all.filter((m) => m.phase === 'endgame');
  const ahead = all.filter((m) => pov(m) >= 70);
  const behind = all.filter((m) => pov(m) <= 30);
  const dim = (key: string, label: string, ok: boolean, value: () => number, sample: string, how: string): Dimension => ({ key, label, score: ok ? clamp(value()) : null, sample, how });
  const dims: Dimension[] = [
    dim('aggression', 'Agressivité', all.length >= 80, () => ((forcing.length / all.length) * 100 - 10) * 3.3, `${all.length} coups`, 'Part de tes coups qui sont des prises ou des échecs (10 % → 0, 40 % → 100).'),
    dim('tactics', 'Précision tactique', chances.length >= 15, () => (100 * chances.filter((m) => m.uci === m.bestUci).length) / chances.length, `${chances.length} occasions`, 'Quand le meilleur coup était une prise ou un échec, à quelle fréquence tu l’as joué.'),
    dim('consistency', 'Régularité', acc.length >= 5, () => 100 - stdev(acc)! * 4, `${acc.length} parties`, 'Plus ta précision varie d’une partie à l’autre (écart-type), plus le score baisse.'),
    dim('endgame', 'Finales', end.length >= 30, () => mean(end.map((m) => m.accuracy))!, `${end.length} coups de finale`, 'Précision moyenne de tes coups en finale.'),
    dim('advantage', 'Gestion de l’avantage', ahead.length >= 30, () => mean(ahead.map((m) => m.accuracy))!, `${ahead.length} coups en position favorable`, 'Précision moyenne quand tes chances de gain dépassent 70 %.'),
    dim('defence', 'Défense', behind.length >= 30, () => mean(behind.map((m) => m.accuracy))!, `${behind.length} coups en position difficile`, 'Précision moyenne quand tes chances de gain sont sous 30 %.'),
  ];
  const get = (k: string) => dims.find((d) => d.key === k)!.score;
  const profiles: { name: string; why: string; strength: number }[] = [];
  const add = (name: string, why: string, v: number | null, threshold: number) => { if (v !== null && v >= threshold) profiles.push({ name, why, strength: v - threshold }); };
  add('Attaquant tactique', 'Tu joues beaucoup de coups forçants et tu trouves les tactiques.', get('aggression') !== null && get('tactics') !== null ? Math.min(get('aggression')!, get('tactics')!) : null, 55);
  add('Joueur agressif', 'Une grande part de tes coups sont des prises ou des échecs.', get('aggression'), 65);
  add('Joueur positionnel', 'Peu de coups forçants, mais une précision élevée.', get('aggression') !== null && get('consistency') !== null && get('aggression')! < 45 && mean(acc)! >= 75 ? mean(acc) : null, 75);
  add('Joueur défensif', 'Tu résistes bien quand la position est difficile.', get('defence'), 75);
  add('Joueur opportuniste', 'Tu saisis bien les occasions tactiques.', get('tactics'), 65);
  add('Joueur régulier', 'Ta précision varie peu d’une partie à l’autre.', get('consistency'), 70);
  add('Joueur stratégique', 'Tu gères bien tes avantages et tes finales.', get('advantage') !== null && get('endgame') !== null ? Math.min(get('advantage')!, get('endgame')!) : null, 80);
  add('Joueur qui prend des risques', 'Beaucoup de coups forçants avec des résultats très variables.', get('aggression') !== null && get('consistency') !== null && get('aggression')! >= 50 && get('consistency')! < 50 ? 100 - get('consistency')! : null, 50);
  profiles.sort((a, b) => b.strength - a.strength);
  return { dims, profiles: profiles.slice(0, 2), known: dims.filter((d) => d.score !== null).length };
}
