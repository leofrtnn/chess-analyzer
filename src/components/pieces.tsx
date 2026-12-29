/**
 * Piece sets, on a 100 x 100 square. The drawings come from open piece sets (credits and licences in
 * public/pieces/CREDITS.md); each piece is its own SVG file, drawn as an image so that sets never clash.
 */
import type { PieceType } from '../chess/chess';
import type { PieceSet } from '../prefs';

export const PIECE_SETS: Record<PieceSet, { name: string; by: string; license: string }> = {
  cburnett: { name: 'Classique', by: 'Colin M.L. Burnett', license: 'GPL 2.0+' },
  merida: { name: 'Merida', by: 'Armando Hernandez Marroquin', license: 'GPL 2.0+' },
  celtic: { name: 'Relief', by: 'Maurizio Monge', license: 'MIT' },
  spatial: { name: 'Spatial', by: 'Maurizio Monge', license: 'MIT' },
  fantasy: { name: 'Fantaisie', by: 'Maurizio Monge', license: 'MIT' },
  mpchess: { name: 'Moderne', by: 'Maxime Chupin', license: 'GPL 3.0+' },
  chessnut: { name: 'Chessnut', by: 'Alexis Luengas', license: 'Apache 2.0' },
  rhosgfx: { name: 'Bonbon', by: 'RhosGFX', license: 'CC0' },
};
export const DEFAULT_SET: PieceSet = 'cburnett';

const LETTER: Record<PieceType, string> = { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', p: 'P' };
export const pieceUrl = (set: PieceSet, color: 'w' | 'b', type: PieceType) => `pieces/${set}/${color}${LETTER[type]}.svg`;

export function PieceShape({ type, color, set = DEFAULT_SET }: { type: PieceType; color: 'w' | 'b'; set?: PieceSet }) {
  return <image href={pieceUrl(set, color, type)} width={100} height={100} data-piece={`${color}${type}`} />;
}

/** Loads the twelve drawings of a set ahead, so that no piece appears late on the board. */
const loaded = new Set<PieceSet>();
export function preloadPieces(set: PieceSet) {
  if (loaded.has(set) || typeof Image === 'undefined') return;
  loaded.add(set);
  for (const c of ['w', 'b'] as const) for (const t of Object.keys(LETTER) as PieceType[]) { const img = new Image(); img.src = pieceUrl(set, c, t); }
}
