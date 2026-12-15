/**
 * Suspicion index of ONE game, from 0 to 100 %: how much more engine-like this player's moves were than the games
 * of players of the same level (±200 Elo, widened to ±400 if needed): the opponents met in the analysed games, never
 * the player's own games; the game judged is left out.
 *
 * Three measures, on positions that say something (past the opening, not decided, with a known alternative): share of
 * Stockfish's first choice, average loss, first choice in positions with a single good move. Each is turned into a
 * percentile among the references, the three are averaged, and the average is itself placed among the references.
 * 90 % means: more engine-like than 90 % of the comparable games. It is not a proof: a strong player, a simple game or
 * a weak opponent also give high values.
 */
import type { AnalyzedMove } from '../analysis/analyze';
import { comparableGroup } from './comparable';
import { informative } from './fairplay';
import type { Analyzed } from './stats';

export const MIN_MOVES = 8, MIN_REFERENCES = 20, WINDOW = 200, WIDE_WINDOW = 400;

export interface Side { gameId: string; rating: number; n: number; top1: number; loss: number; hard: number }
export interface GameIndex {
  gameId: string; index: number | null; references: number;
  /** why there is no index */
  missing?: 'courte' | 'référence';
  top1: number; loss: number; n: number;
}
export interface CheatReport { games: GameIndex[]; average: number | null; high: number; judged: number }

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** One side of one game, or null when too few positions say something. */
export function side(gameId: string, rating: number, moves: AnalyzedMove[]): Side | null {
  const ms = moves.filter(informative);
  if (ms.length < MIN_MOVES) return null;
  const top = (m: AnalyzedMove) => m.uci === m.bestUci;
  const hard = ms.filter((m) => (m.gap ?? 0) >= 15);
  return {
    gameId, rating, n: ms.length,
    top1: ms.filter(top).length / ms.length,
    loss: mean(ms.map((m) => Math.min(500, m.cpLoss))),
    // too few positions with a single good move: the plain first-choice share stands for it
    hard: hard.length >= 3 ? hard.filter(top).length / hard.length : ms.filter(top).length / ms.length,
  };
}

/** Share of the values below x (ties count half), in %; `sorted` in increasing order. */
export function percentile(x: number, sorted: number[]) {
  if (!sorted.length) return 50;
  const first = (strict: boolean) => { let lo = 0, hi = sorted.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (strict ? sorted[mid] < x : sorted[mid] <= x) lo = mid + 1; else hi = mid; } return lo; };
  const below = first(true), upTo = first(false);
  return (100 * (below + (upTo - below) / 2)) / sorted.length;
}
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);

/** Index of one side against a pool of sides (both sides of its own game are left out). */
export function indexOf(s: Side, pool: Side[]): { index: number | null; references: number } {
  const others = pool.filter((r) => r.gameId !== s.gameId);
  let refs = others.filter((r) => Math.abs(r.rating - s.rating) <= WINDOW);
  if (refs.length < MIN_REFERENCES) refs = others.filter((r) => Math.abs(r.rating - s.rating) <= WIDE_WINDOW);
  if (refs.length < MIN_REFERENCES) return { index: null, references: refs.length };
  const top1 = sorted(refs.map((r) => r.top1)), loss = sorted(refs.map((r) => -r.loss)), hard = sorted(refs.map((r) => r.hard));
  const combined = (x: Side) => (percentile(x.top1, top1) + percentile(-x.loss, loss) + percentile(x.hard, hard)) / 3;
  // never 100 %: being above every reference is not a certainty
  return { index: Math.min(99, Math.round(percentile(combined(s), sorted(refs.map(combined))))), references: refs.length };
}

/** The opponents' side of every analysed game: the references (never the player's own games, or a player who always
 * plays like an engine would only be compared with himself). */
export function sides(list: Analyzed[]): Side[] {
  return list.flatMap(({ game, analysis }) => ([game.color === 'w' ? 'b' : 'w'] as const).flatMap((color) => {
    const rating = game.opponentRating;
    const s = rating > 0 ? side(game.id, rating, analysis.moves.filter((m) => m.color === color)) : null;
    return s ? [s] : [];
  }));
}

/** The player's games, newest first, each with its index. Only analyses made the same way are compared. */
export function cheatReport(list: Analyzed[]): CheatReport {
  const kept = comparableGroup(list).kept, pool = sides(kept);
  const games = [...kept].sort((a, b) => b.game.endTime - a.game.endTime).map(({ game, analysis }): GameIndex => {
    const s = side(game.id, game.rating, analysis.moves.filter((m) => m.color === game.color));
    if (!s) return { gameId: game.id, index: null, references: 0, missing: 'courte', top1: 0, loss: 0, n: 0 };
    const r = indexOf(s, pool);
    return { gameId: game.id, ...r, ...(r.index === null ? { missing: 'référence' as const } : {}), top1: s.top1, loss: s.loss, n: s.n };
  });
  const judged = games.filter((g) => g.index !== null).map((g) => g.index!);
  return { games, average: judged.length ? Math.round(mean(judged)) : null, high: judged.filter((x) => x >= 90).length, judged: judged.length };
}
