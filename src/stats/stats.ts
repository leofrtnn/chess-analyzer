import type { Analysis, AnalyzedMove, Category, Phase } from '../analysis/analyze';
import { CATEGORIES } from '../analysis/analyze';
import { ecoCode, openingFamily, type Game } from '../api/chesscom';
import { squareIndex } from '../chess/chess';

export interface Analyzed { game: Game; analysis: Analysis; }
export const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];
export const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const rate = (n: number, d: number) => (d ? (100 * n) / d : null);
export const fmt = (v: number | null | undefined, suffix = '', digits = 1) => (v === null || v === undefined ? '—' : v.toFixed(digits) + suffix);

/** Game accuracy: average of the arithmetic and harmonic means, so that blunders weigh more. */
export function accuracy(moves: AnalyzedMove[]): number | null {
  if (!moves.length) return null;
  const a = moves.map((m) => m.accuracy);
  const harmonic = a.length / a.reduce((s, x) => s + 1 / Math.max(x, 1), 0);
  return (mean(a)! + harmonic) / 2;
}

export const playerMoves = (a: Analyzed) => a.analysis.moves.filter((m) => m.color === a.game.color);
export const isError = (m: AnalyzedMove) => m.category === 'mistake' || m.category === 'blunder';
export const isOptimal = (m: AnalyzedMove) => m.category === 'best' || m.category === 'great' || m.category === 'brilliant';

export function summarize(moves: AnalyzedMove[]) {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const m of moves) counts[m.category]++;
  return {
    n: moves.length, counts, accuracy: accuracy(moves), acpl: mean(moves.map((m) => m.cpLoss)),
    errors: moves.filter(isError).length, optimalRate: rate(moves.filter(isOptimal).length, moves.length),
    errorRate: rate(moves.filter(isError).length, moves.length),
  };
}

export function aggregate(list: Analyzed[]) {
  const all = list.flatMap(playerMoves);
  const povWin = (m: AnalyzedMove, w: number) => (m.color === 'w' ? w : 100 - w);
  const reached = (a: Analyzed, test: (w: number) => boolean) => playerMoves(a).some((m) => test(povWin(m, m.winBefore)));
  const winning = list.filter((a) => reached(a, (w) => w >= 80));
  const difficult = list.filter((a) => reached(a, (w) => w <= 20));
  const endgames = list.filter((a) => a.analysis.moves.some((m) => m.phase === 'endgame'));
  const inPosition = (test: (w: number) => boolean) => {
    const ms = all.filter((m) => test(povWin(m, m.winBefore)));
    return { n: ms.length, errors: ms.filter(isError).length, rate: rate(ms.filter(isError).length, ms.length) };
  };
  const heat = new Array(64).fill(0) as number[];
  for (const m of all) if (isError(m)) heat[squareIndex(m.uci.slice(2, 4))]++;
  const timed = all.filter((m) => m.spent !== undefined);
  return {
    games: list.length, ...summarize(all),
    white: summarize(list.filter((a) => a.game.color === 'w').flatMap(playerMoves)),
    black: summarize(list.filter((a) => a.game.color === 'b').flatMap(playerMoves)),
    phases: PHASES.map((phase) => {
      const ms = all.filter((m) => m.phase === phase);
      return { phase, ...summarize(ms), advantage: mean(ms.map((m) => povWin(m, m.winAfter) - povWin(m, m.winBefore))) };
    }),
    conversion: { n: winning.length, rate: rate(winning.filter((a) => a.game.result === 'win').length, winning.length) },
    defence: { n: difficult.length, rate: rate(difficult.filter((a) => a.game.result !== 'loss').length, difficult.length) },
    endgame: { n: endgames.length, rate: rate(endgames.filter((a) => a.game.result === 'win').length, endgames.length) },
    missedTactics: all.filter((m) => m.missedTactic).length,
    missedMates: all.filter((m) => m.missedMate).length,
    winningPositions: inPosition((w) => w >= 75),
    equalPositions: inPosition((w) => w > 35 && w < 65),
    fast: summarize(timed.filter((m) => m.spent! < 5)),
    slow: summarize(timed.filter((m) => m.spent! >= 15)),
    heat,
  };
}
export type Aggregate = ReturnType<typeof aggregate>;

export function record(all: Game[]) {
  const games = all.filter((g) => !g.unfinished);
  const win = games.filter((g) => g.result === 'win').length, loss = games.filter((g) => g.result === 'loss').length;
  return { total: games.length, win, loss, draw: games.length - win - loss, winRate: rate(win, games.length) };
}

export function groupBy<T>(items: T[], key: (t: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const it of items) { const k = key(it); map.set(k, [...(map.get(k) ?? []), it]); }
  return [...map].sort((a, b) => b[1].length - a[1].length);
}

export function openings(games: Game[], analyzed: Analyzed[]) {
  const byId = new Map(analyzed.map((a) => [a.game.id, a]));
  const score = (gs: Game[]) => rate(gs.reduce((s, g) => s + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0), gs.length);
  return groupBy(games, (g) => openingFamily(g.opening)).map(([name, gs]) => {
    const done = gs.map((g) => byId.get(g.id)).filter((x): x is Analyzed => !!x);
    const errors = done.flatMap(playerMoves).filter(isError);
    // games where the player stood clearly better at some point, then did not win
    const lost = done.filter((a) => a.game.result !== 'win' && playerMoves(a).some((m) => (m.color === 'w' ? m.winBefore : 100 - m.winBefore) >= 70));
    return {
      name, ...record(gs), score: score(gs), accuracy: mean(done.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null)),
      eco: [...new Set(gs.map((g) => ecoCode(g.pgn)).filter(Boolean))].slice(0, 3).join(', '),
      white: score(gs.filter((g) => g.color === 'w')), black: score(gs.filter((g) => g.color === 'b')),
      analyzed: done.length, errorsPerGame: done.length ? errors.length / done.length : null,
      errorPhase: groupBy(errors, (m) => m.phase)[0]?.[0], lostAdvantage: lost.length,
      history: [...gs].sort((a, b) => a.endTime - b.endTime).map((g) => ({ time: g.endTime, result: g.result })),
    };
  });
}

export const within = <T>(items: T[], time: (t: T) => number, fromDaysAgo: number, toDaysAgo = 0, now = Date.now() / 1000) =>
  items.filter((i) => time(i) > now - fromDaysAgo * 86400 && time(i) <= now - toDaysAgo * 86400);
