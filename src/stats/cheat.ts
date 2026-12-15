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
export interface CheatReport {
  games: GameIndex[]; average: number | null; high: number; judged: number; level: Level | null;
  /** games at 90 % or more an honest player would have, and the chance of having as many by luck */
  expectedHigh: number; chance: number | null;
}

/**
 * Five levels, from the clearest to the most suspicious. An honest player averages about 50 %. The top level needs at
 * least 10 games (an honest average stays below 85 % over 10 games, more than 4 standard deviations away); a single
 * game can at most reach « potentiel cheater », since about 1 honest game in 20 reaches 95 %.
 */
export const LEVELS = ['clean', 'normal', 'suspect', 'potentiel', 'cheater'] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_NAME: Record<Level, string> = { clean: 'Clean', normal: 'Normal', suspect: 'Suspect', potentiel: 'Potentiel cheater', cheater: 'Cheater probable' };
export function playerLevel(average: number, games: number): Level {
  if (average >= 85 && games >= 10) return 'cheater';
  if (average >= 75 && games >= 3) return 'potentiel';
  if (average >= 65) return 'suspect';
  return average >= 40 ? 'normal' : 'clean';
}
/** Chance that an honest player has at least k games out of n at 90 % or more (each has a 10 % chance). */
export function excessTail(k: number, n: number, p = 0.1) {
  let sum = 0, term = (1 - p) ** n;
  for (let i = 0; i <= n; i++) { if (i >= k) sum += term; term *= ((n - i) / (i + 1)) * (p / (1 - p)); }
  return Math.min(1, sum);
}
/**
 * Too many near-perfect games: a player who uses an engine in some games only keeps an ordinary average, but has far
 * more games at 90 % or more than the 1 in 10 an honest player gets by chance.
 */
export function excessLevel(high: number, n: number): Level | null {
  if (n < 10) return null;
  const t = excessTail(high, n);
  return t < 0.001 && n >= 20 ? 'cheater' : t < 0.01 ? 'potentiel' : t < 0.05 ? 'suspect' : null;
}
const worse = (a: Level, b: Level | null) => (b && LEVELS.indexOf(b) > LEVELS.indexOf(a) ? b : a);

export function gameLevel(index: number): Level {
  return index >= 95 ? 'potentiel' : index >= 80 ? 'suspect' : index >= 40 ? 'normal' : 'clean';
}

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
  const average = judged.length ? Math.round(mean(judged)) : null, high = judged.filter((x) => x >= 90).length;
  return { games, average, high, judged: judged.length, expectedHigh: Math.round(judged.length / 10), chance: judged.length >= 10 ? excessTail(high, judged.length) : null,
    level: average === null ? null : worse(playerLevel(average, judged.length), excessLevel(high, judged.length)) };
}
