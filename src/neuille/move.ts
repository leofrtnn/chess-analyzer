/** Finds the move a player is talking about ("Cf3", "e2e4", "cavalier en f3") and checks that it is legal. */
import { fromSan, legalMoves, parseFen, squareName, typeOf, type Move, type Position } from '../chess/chess';
import { plain } from './brain';

const FR: Record<string, string> = { R: 'K', D: 'Q', T: 'R', F: 'B', C: 'N' };
const WORDS: Record<string, string> = { pion: 'p', cavalier: 'n', fou: 'b', tour: 'r', dame: 'q', reine: 'q', roi: 'k' };

export function findMove(text: string, fen: string): { move: Move; pos: Position } | null {
  const pos = parseFen(fen), legal = legalMoves(pos);
  const found = (move?: Move) => (move ? { move, pos } : null);
  if (/\b(o-o-o|0-0-0|grand roque)\b/i.test(text)) return found(legal.find((m) => m.flag === 'castle' && m.to < m.from));
  if (/\b(o-o|0-0|petit roque)\b/i.test(text)) return found(legal.find((m) => m.flag === 'castle' && m.to > m.from));
  const uci = text.match(/\b([a-h][1-8])\s?-?\s?([a-h][1-8])\b/i);
  if (uci) { const m = legal.find((x) => squareName(x.from) === uci[1].toLowerCase() && squareName(x.to) === uci[2].toLowerCase()); if (m) return found(m); }
  // "le cavalier en c3" names the piece in words: then "c3" alone is not a pawn move
  const written = !/\b(pion|cavalier|fou|tour|dame|reine|roi)\b/.test(plain(text));
  const q = plain(text), piece = q.match(/\b(pion|cavalier|fou|tour|dame|reine|roi)\b/)?.[1], square = [...q.matchAll(/\b[a-h][1-8]\b/g)].pop()?.[0];
  if (square && !written) {
    const fits = legal.filter((m) => squareName(m.to) === square && (!piece || typeOf(m.piece) === WORDS[piece]));
    if (fits.length === 1 || (fits.length && !piece)) return found(fits.find((m) => typeOf(m.piece) === 'p') ?? fits[0]);
  }
  // written notation, French letters first since the interface is in French
  if (written) for (const token of text.match(/\b[RDTFCKQBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[DTFCQRBN])?/g) ?? []) {
    const french = token.replace(/^[RDTFC]/, (c) => FR[c]).replace(/=([DTFC])/, (_, c) => `=${FR[c]}`);
    const m = fromSan(pos, french) ?? fromSan(pos, token);
    if (m) return found(m);
  }
  return null;
}
