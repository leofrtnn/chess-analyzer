import { legalMoves, parseFen, squareName } from '../chess/chess';
import type { SearchResult } from '../engine/stockfish';

/**
 * Identifies a position for caching. Board, side to move and castling rights always count; the en passant square only
 * when a capture is really possible. The move number is ignored, and the fifty-move counter only matters near the limit.
 */
export function positionKey(fen: string): string {
  const [board, turn, castling, ep, half] = fen.split(' ');
  const canEp = ep && ep !== '-' && legalMoves(parseFen(fen)).some((m) => m.flag === 'ep' && squareName(m.to) === ep);
  return `${board} ${turn} ${castling} ${canEp ? ep : '-'}${Number(half) >= 80 ? ` ${half}` : ''}`;
}

export interface CachedSearch extends SearchResult { depth: number; engine: string; }
export interface PositionCache {
  get(key: string): Promise<CachedSearch | undefined>;
  put(key: string, value: CachedSearch): Promise<void>;
}
export function memoryCache(): PositionCache {
  const map = new Map<string, CachedSearch>();
  return { get: async (k) => map.get(k), put: async (k, v) => { map.set(k, v); } };
}
