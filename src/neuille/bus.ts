/** What the pages tell Neuille about the screen, and what Neuille may ask them to draw or show. */
import type { AnalyzedMove } from '../analysis/analyze';
import type { CachedSearch } from '../analysis/position';
import type { Game } from '../api/chesscom';
import type { Analyzed } from '../stats/stats';

export interface AppView {
  page: string; username: string; games: Game[]; analyzed: Analyzed[];
  search?: (fen: string, signal: AbortSignal) => Promise<CachedSearch>;
}
export interface ReviewView { game: Game; moves: AnalyzedMove[]; ply: number; fen: string; variation?: string[]; drawings: string[]; }
export interface ExerciseView { id: string; theme: string; fen: string; solved: boolean; wrong: number; hints: number; piece: string; solution?: { best: string; line: string[] }; }
export interface Views { app?: AppView; review?: ReviewView; exercise?: ExerciseView; /** A RetroChess puzzle is being solved: no answer from Neuille. */ playing?: boolean; }
export type Command =
  | { kind: 'goto'; ply: number }
  | { kind: 'arrows'; moves: string[] }
  | { kind: 'squares'; squares: string[] }
  /** Goes to the position after `ply` half-moves and draws on it. */
  | { kind: 'show'; ply: number; arrows: string[]; squares?: string[] }
  | { kind: 'variation'; ply: number; sans: string[] };

export const views: Views = {};
const watchers = new Set<() => void>(), handlers = new Set<(c: Command) => void>();
export function publish<K extends keyof Views>(key: K, value: Views[K]) { views[key] = value; for (const w of watchers) w(); }
export const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
export const onCommand = (h: (c: Command) => void) => { handlers.add(h); return () => { handlers.delete(h); }; };
export const send = (c: Command) => { for (const h of handlers) h(c); };
/** Lets any button open the chat, optionally with a question already sent. */
export const ask = (question = '') => window.dispatchEvent(new CustomEvent('neuille:ask', { detail: question }));
