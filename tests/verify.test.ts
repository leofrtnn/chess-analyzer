import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Analysis, AnalyzedMove } from '../src/analysis/analyze';
import type { SearchResult } from '../src/engine/stockfish';
import { spotCheck } from '../src/library/verify';

// 20 positions; the "engine" says: White to move, +30 cp, best move e2e4 then d2d4
const fen = (i: number) => `8/8/8/8/8/8/8/K6k w - - ${i} 1`;
const truth = (): SearchResult => ({ best: 'e2e4', lines: [{ cp: 30, depth: 14, pv: ['e2e4'] }, { cp: 10, depth: 14, pv: ['d2d4'] }] });
const move = (i: number, extra: Partial<AnalyzedMove> = {}) => ({ ply: i + 1, fenBefore: fen(i), bestUci: 'e2e4', winBefore: 52.8, category: 'good', ...extra }) as AnalyzedMove;
const analysis = (moves: AnalyzedMove[]) => ({ version: 1, engine: 'E', depth: 'standard', date: 0, moves }) as Analysis;
let seed = 1;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
let calls = 0;
const engine = async (): Promise<SearchResult> => { calls++; return truth(); };

test('an honest analysis is kept, after a few searches only', async () => {
  calls = 0;
  assert.equal(await spotCheck(analysis(Array.from({ length: 20 }, (_, i) => move(i))), engine, random), true);
  assert.ok(calls <= 9, `${calls} searches`);
});

test('a forged blunder is caught', async () => {
  const moves = Array.from({ length: 20 }, (_, i) => move(i));
  moves[13] = move(13, { category: 'blunder', winBefore: 95 });
  assert.equal(await spotCheck(analysis(moves), engine, random), false);
});

test('an analysis with many forged best moves is caught almost every time', async () => {
  // half the moves forged: a game slips through about 7 times in 100; Fair Play needs tens of games, so a forger
  // would need every one of them to slip through
  let caught = 0;
  for (let run = 0; run < 300; run++) {
    const moves = Array.from({ length: 20 }, (_, i) => move(i, i % 2 ? { bestUci: 'a2a3' } : {}));
    if (!(await spotCheck(analysis(moves), engine, random))) caught++;
  }
  assert.ok(caught >= 270, `${caught}/300 caught`);
  // every move forged: always caught
  for (let run = 0; run < 50; run++) assert.equal(await spotCheck(analysis(Array.from({ length: 20 }, (_, i) => move(i, { bestUci: 'a2a3' }))), engine, random), false);
});

test('one small disagreement (another build of the engine) is tolerated', async () => {
  const moves = Array.from({ length: 20 }, (_, i) => move(i, i === 5 ? { winBefore: 70 } : { winBefore: 52.8 + (i % 3) }));
  // only position 5 disagrees; if drawn it is the single disagreement allowed
  assert.equal(await spotCheck(analysis(moves), engine, random), true);
});

test('a best move that is not among the two lines but keeps the evaluation is accepted; a bad one is not', async () => {
  // start position: the "engine" gives the same +30 after any move, except after a2a3 (-200 for White)
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const search = async (f: string): Promise<SearchResult> => {
    if (f === start) return truth();
    const black = f.split(' ')[1] === 'b', bad = f.startsWith('rnbqkbnr/pppppppp/8/8/8/P7/');
    return { best: 'e7e5', lines: [{ cp: (bad ? 200 : -30) * (black ? 1 : -1), depth: 14, pv: ['e7e5'] }] };
  };
  // the same position twice: one disagreement alone is tolerated, two are not
  const a = (best: string) => analysis([1, 2].map((ply) => ({ ply, fenBefore: start, bestUci: best, winBefore: 52.8, category: 'good' }) as AnalyzedMove));
  assert.equal(await spotCheck(a('g1f3'), search, random), true, 'equal alternative');
  assert.equal(await spotCheck(a('a2a3'), search, random), false, 'a losing move called best');
});
