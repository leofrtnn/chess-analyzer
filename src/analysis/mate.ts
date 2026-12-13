/** Says exactly what kind of mate is on the board. Forced mates and distances come from the engine's evaluation. */
import { inCheck, legalMoves, makeMove, parseFen, toSan } from '../chess/chess';
import type { AnalyzedMove, Score } from './analyze';
import { frSan } from './explain';

export type MateKind = 'delivered' | 'missed' | 'allowed' | 'forced' | 'suffering' | 'threat';
export interface MateNote { kind: MateKind; title: string; detail: string; line?: { fen: string; sans: string[]; label: string }; }

const side = (c: 'w' | 'b') => (c === 'w' ? 'les Blancs' : 'les Noirs');
const other = (c: 'w' | 'b'): 'w' | 'b' => (c === 'w' ? 'b' : 'w');
/** Moves to mate for `c`, when the engine sees a forced one. */
export const mateIn = (s: Score, c: 'w' | 'b') => (s.mate !== undefined && s.mate * (c === 'w' ? 1 : -1) > 0 ? Math.abs(s.mate) : null);

/** A move that would mate at once if the opponent did nothing: a threat, not a forced mate. */
export function mateThreat(fen: string): string | null {
  const pos = parseFen(fen);
  if (inCheck(pos)) return null;
  const passed = { ...pos, turn: other(pos.turn), ep: -1 };
  const mate = legalMoves(passed).find((m) => { const next = makeMove(passed, m); return inCheck(next) && !legalMoves(next).length; });
  return mate ? toSan(passed, mate) : null;
}

export function mateNote(move: AnalyzedMove): MateNote | null {
  const me = move.color, them = other(me);
  if (move.after.winner === me) return { kind: 'delivered', title: 'Échec et mat', detail: `${side(me)[0].toUpperCase()}${side(me).slice(1)} ont maté : la partie est finie sur l’échiquier.` };
  const had = mateIn(move.before, me), has = mateIn(move.after, me);
  if (had && !has) return { kind: 'missed', title: `Mat en ${had} manqué`, detail: `${frSan(move.bestSan)} lançait un mat forcé en ${had} pour ${side(me)}.`, line: { fen: move.fenBefore, sans: move.pv, label: 'Voir le mat manqué' } };
  const threatened = mateIn(move.after, them);
  if (threatened) {
    const already = mateIn(move.before, them) !== null;
    return already
      ? { kind: 'suffering', title: `Mat forcé en ${threatened} contre ${side(me)}`, detail: `Le mat était déjà inévitable avant ce coup, d’après le moteur.` }
      : { kind: 'allowed', title: `Mat en ${threatened} autorisé`, detail: `Ce coup permet ${`à ${side(them)}`.replace('à les ', 'aux ')} de mater en ${threatened}. Pour l’éviter, le moteur jouait ${frSan(move.bestSan)}.`, line: { fen: move.fenBefore, sans: [move.san, ...(move.replyPv ?? [])], label: 'Voir le mat' } };
  }
  if (has) return { kind: 'forced', title: `Mat forcé en ${has} pour ${side(me)}`, detail: 'Quelle que soit la défense, le moteur trouve le mat.', line: { fen: move.fenBefore, sans: [move.san, ...(move.replyPv ?? [])], label: 'Voir la suite' } };
  const threat = mateThreat(move.fenAfter);
  return threat ? { kind: 'threat', title: 'Menace de mat (pas encore forcé)', detail: `${side(me)[0].toUpperCase()}${side(me).slice(1)} menacent ${threat}. ${side(them)[0].toUpperCase()}${side(them).slice(1)} peuvent encore se défendre.` } : null;
}

const PIECE = { p: 'Pion', n: 'Cavalier', b: 'Fou', r: 'Tour', q: 'Dame', k: 'Roi' } as const;
/** "Cavalier g1 → f3", with castling, capture and promotion spelled out. */
export function describeMove(move: AnalyzedMove): string {
  const piece = PIECE[parseFen(move.fenBefore).board[move.from].toLowerCase() as keyof typeof PIECE];
  const from = move.uci.slice(0, 2), to = move.uci.slice(2, 4);
  if (move.san.startsWith('O-O')) return `${move.san.startsWith('O-O-O') ? 'Grand' : 'Petit'} roque : roi ${from} → ${to}`;
  const promo = move.uci[4] ? `, promu en ${PIECE[move.uci[4] as keyof typeof PIECE].toLowerCase()}` : '';
  return `${piece} ${from} → ${to}${move.san.includes('x') ? ' (prise)' : ''}${promo}`;
}
