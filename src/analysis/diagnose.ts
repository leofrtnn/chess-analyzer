/** Says what kind of mistake a move is and why it got its label. Everything comes from measured values. */
import { parseFen } from '../chess/chess';
import { hanging } from './explain';
import type { AnalyzedMove } from './analyze';

export type Kind = 'mate' | 'hanging' | 'tactic' | 'conversion' | 'defence' | 'endgame' | 'positional';
export const KIND_FR: Record<Kind, string> = { mate: 'Mat manqué', hanging: 'Pièce laissée en prise', tactic: 'Occasion tactique manquée', conversion: 'Mauvaise conversion', defence: 'Défense imprécise', endgame: 'Erreur de finale', positional: 'Erreur positionnelle' };
const BAD = ['inaccuracy', 'mistake', 'blunder'];
const mine = (m: AnalyzedMove, w: number) => (m.color === 'w' ? w : 100 - w);

export function kinds(m: AnalyzedMove): Kind[] {
  const out: Kind[] = [];
  if (m.missedMate) out.push('mate');
  if (!BAD.includes(m.category)) return out;
  const h = hanging(parseFen(m.fenAfter));
  if (h && h.type !== 'p' && h.loss >= 2) out.push('hanging');
  if (m.missedTactic) out.push('tactic');
  const before = mine(m, m.winBefore);
  if (before >= 75) out.push('conversion');
  if (before <= 30) out.push('defence');
  if (m.phase === 'endgame') out.push('endgame');
  if (!out.some((k) => k === 'mate' || k === 'hanging' || k === 'tactic')) out.push('positional');
  return out;
}

export function difficulty(m: AnalyzedMove): string | null {
  if (m.gap === undefined) return null;
  return m.gap >= 15 ? 'Position critique : un seul coup tenait vraiment.' : m.gap <= 3 ? 'Position souple : au moins deux coups se valaient.' : null;
}

/** The rule that produced the label, with the figures it used. */
export function why(m: AnalyzedMove): string {
  const before = mine(m, m.winBefore), after = mine(m, m.winAfter), loss = Math.max(0, before - after);
  const figures = `Tes chances de gain passent de ${before.toFixed(0)} % à ${after.toFixed(0)} % (−${loss.toFixed(0)} points).`;
  const rule = {
    brilliant: 'Sacrifice correct qui garde une bonne position.', great: 'Seul coup qui maintenait le résultat.', best: 'C’est le premier choix du moteur.',
    excellent: 'Perte de 2 points au plus.', good: 'Perte de 2 à 5 points.', inaccuracy: 'Perte de 5 à 10 points.', mistake: 'Perte de 10 à 20 points.', blunder: 'Perte de plus de 20 points.',
  }[m.category];
  const context = m.cpLoss >= 50 && loss < 5 ? ' La perte en centipions est nette, mais la position était déjà tranchée : elle pèse peu sur le résultat.' : '';
  return `${figures} ${rule}${context}`;
}
