/** Two-phase analysis: a shallow pass that is usable at once, then a deeper one that refines it. */
import type { ParsedGame } from '../chess/pgn';
import { PRIORITY, type Priority, type Scheduler } from '../engine/scheduler';
import { DEPTHS, MULTIPV, buildMoves, reachedDepth, positionsOf, terminal, toEvaluated, winChance, type Analysis, type DepthKey, type Evaluated, type MoveMemo, type Stage } from './analyze';

export interface Progress { phase: 'quick' | 'deep' | 'done'; done: number; total: number; depth: number; }

export async function analyzeProgressive(scheduler: Scheduler, game: ParsedGame, target: DepthKey, onUpdate: (a: Analysis, p: Progress) => void,
  { signal, priority = PRIORITY.game, direct = false }: { signal?: AbortSignal; priority?: Priority; direct?: boolean } = {}): Promise<Analysis> {
  if (!game.moves.length) throw new Error('This game has no moves to analyze.');
  const fens = positionsOf(game), evals: (Evaluated | undefined)[] = fens.map(() => undefined);
  let engine = 'Stockfish';
  const memo: MoveMemo = [];
  let shown = 0;
  const snapshot = (stage: Stage, depth: DepthKey): Analysis => ({ version: 1, engine, depth, stage, date: Date.now(), moves: buildMoves(game, evals, memo), total: game.moves.length, reached: reachedDepth(evals), multipv: MULTIPV });

  const pass = async (depth: DepthKey, indexes: number[], emit: (done: number) => void) => {
    let done = 0;
    await Promise.all(indexes.map(async (i) => {
      let value = terminal(fens[i]);
      if (!value) {
        const r = await scheduler.search(fens[i], depth, priority, signal);
        engine = r.engine;
        value = toEvaluated(fens[i], r);
      }
      evals[i] = value;
      emit(++done);
    }));
  };

  const all = fens.map((_, i) => i);
  if (direct && target !== 'fast') {
    // nobody is watching this game (analysis of all games): no shallow preview, every search goes to the final depth.
    // The result is the same as with the preview, which only changes the order of the searches.
    let last = 0;
    await pass(target, all, (done) => {
      if (done < fens.length && Date.now() - last < 500) return;
      last = Date.now();
      onUpdate(snapshot('partial', target), { phase: 'deep', done, total: fens.length, depth: DEPTHS[target].depth });
    });
    const final = snapshot('final', target);
    onUpdate(final, { phase: 'done', done: fens.length, total: fens.length, depth: DEPTHS[target].depth });
    return final;
  }
  await pass('fast', all, (done) => {
    // a few updates per second are enough to feel live
    if (done < fens.length && done > 2 && Date.now() - shown < 250) return;
    shown = Date.now();
    const a = snapshot('partial', 'fast');
    if (a.moves.length) onUpdate(a, { phase: 'quick', done, total: fens.length, depth: DEPTHS.fast.depth });
  });
  if (target === 'fast') {
    // a single shallow pass stays provisional
    const a = snapshot('quick', 'fast');
    onUpdate(a, { phase: 'done', done: fens.length, total: fens.length, depth: DEPTHS.fast.depth });
    return a;
  }
  onUpdate(snapshot('quick', 'fast'), { phase: 'deep', done: 0, total: fens.length, depth: DEPTHS[target].depth });
  // sharpest positions first: where the first pass saw the evaluation swing the most
  const chance = evals.map((e) => winChance(e!.scores[0]));
  const swing = (i: number) => Math.max(Math.abs(chance[i] - (chance[i - 1] ?? chance[i])), Math.abs(chance[i] - (chance[i + 1] ?? chance[i])));
  let last = 0;
  await pass(target, [...all].sort((a, b) => swing(b) - swing(a)), (done) => {
    if (done < fens.length && Date.now() - last < 500) return;
    last = Date.now();
    onUpdate(snapshot('quick', 'fast'), { phase: 'deep', done, total: fens.length, depth: DEPTHS[target].depth });
  });
  const final = snapshot('final', target);
  onUpdate(final, { phase: 'done', done: fens.length, total: fens.length, depth: DEPTHS[target].depth });
  return final;
}

/** Looks ahead from a position: the best moves and the best replies, so that playing them shows an instant result. */
export async function precompute(scheduler: Scheduler, fens: string[], signal?: AbortSignal) {
  await Promise.all(fens.map((fen) => (terminal(fen) ? null : scheduler.search(fen, 'fast', PRIORITY.precompute, signal).catch(() => null))));
}
