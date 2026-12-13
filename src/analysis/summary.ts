/** A game in a few facts, all computed from the engine's evaluations. */
import type { AnalyzedMove } from './analyze';
import { frSan } from './explain';
import { keyMoments } from './moments';

type C = 'w' | 'b';
export interface Fact { ply: number; text: string; }
export interface Summary {
  decisive?: Fact; worst: Record<C, Fact | undefined>; best?: Fact; missed: Fact[];
  /** Positions where a side was clearly better (70 % or more) and how many of its moves kept it there. */
  held: Record<C, { kept: number; had: number }>;
  exploited: C | null; comment: string;
}

const pov = (m: AnalyzedMove, w: number) => (m.color === 'w' ? w : 100 - w);
export const lossOf = (m: AnalyzedMove) => Math.max(0, pov(m, m.winBefore) - pov(m, m.winAfter));
export const moveLabel = (m: AnalyzedMove) => `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${frSan(m.san)}`;
const COLOR = { w: 'les Blancs', b: 'les Noirs' };

export function summarizeGame(moves: AnalyzedMove[], me: C, won: boolean): Summary {
  const fact = (m: AnalyzedMove | undefined, text: (m: AnalyzedMove) => string): Fact | undefined => m && { ply: m.ply, text: text(m) };
  const top = (list: AnalyzedMove[], score: (m: AnalyzedMove) => number) => [...list].sort((a, b) => score(b) - score(a))[0];
  const turn = keyMoments(moves, me, won).find((x) => x.kind === 'turn');
  const big = (c: C) => top(moves.filter((m) => m.color === c && lossOf(m) > 5), lossOf);
  const worstText = (m: AnalyzedMove) => `${moveLabel(m)} : −${lossOf(m).toFixed(0)} points de chances${m.bestUci !== m.uci ? `, ${frSan(m.bestSan)} était meilleur` : ''}`;
  const strong = moves.filter((m) => m.category === 'brilliant' || m.category === 'great');
  const best = top(strong, (m) => (m.category === 'brilliant' ? 200 : 0) + (m.gap ?? 0));
  const held = { w: { kept: 0, had: 0 }, b: { kept: 0, had: 0 } };
  for (const m of moves) if (pov(m, m.winBefore) >= 70) { held[m.color].had++; if (pov(m, m.winAfter) >= 70) held[m.color].kept++; }
  const ratio = (c: C) => (held[c].had >= 3 ? held[c].kept / held[c].had : null);
  const w = ratio('w'), b = ratio('b');
  const exploited: C | null = w === null ? (b === null ? null : 'b') : b === null ? 'w' : w === b ? null : w > b ? 'w' : 'b';
  const decisive = turn && fact(moves[turn.ply - 1], (m) => `${moveLabel(m)} fait basculer la partie (−${lossOf(m).toFixed(0)} points pour ${COLOR[m.color]})`);
  const mine = big(me), blunders = moves.filter((m) => m.color === me && m.category === 'blunder').length;
  const comment = decisive ? `Tout se joue au coup ${Math.ceil(decisive.ply / 2)}. ${blunders ? `Tu as ${blunders} gaffe${blunders > 1 ? 's' : ''} à revoir en priorité.` : 'Tu n’as fait aucune gaffe.'}`
    : mine && lossOf(mine) > 10 ? `Pas de bascule nette, mais ${moveLabel(mine)} mérite d’être revu.`
      : 'Partie solide de ta part : aucune erreur importante détectée.';
  return {
    decisive, worst: { w: fact(big('w'), worstText), b: fact(big('b'), worstText) },
    best: fact(best, (m) => `${moveLabel(m)} (${m.category === 'brilliant' ? 'sacrifice correct' : 'seul très bon coup'}, ${COLOR[m.color]})`),
    missed: moves.filter((m) => m.missedMate || m.missedTactic).map((m) => ({ ply: m.ply, text: `${moveLabel(m)} : ${m.missedMate ? 'mat manqué' : 'tactique manquée'}, ${frSan(m.bestSan)} (${COLOR[m.color]})` })),
    held, exploited, comment,
  };
}
