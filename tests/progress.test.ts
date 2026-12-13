import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeGame, buildMoves, positionsOf } from '../src/analysis/analyze';
import { kinds, why } from '../src/analysis/diagnose';
import { toGame } from '../src/api/chesscom';
import { parsePgn } from '../src/chess/pgn';
import { decimate } from '../src/stats/decimate';
import { METRICS, averageAdvantage, buckets } from '../src/stats/series';
import { REST, exercises, next, trainingStats, type Attempt, type Exercise } from '../src/stats/training';
import { fakeEngine } from './fake';

const pgn = '1. f3 e5 2. g4 Qh4# 0-1';
const make = async (end: number, id = 'u') => {
  const game = toGame({ url: id + end, pgn, time_control: '180', time_class: 'blitz', end_time: end, rated: true, rules: 'chess', white: { username: 'me', rating: 900, result: 'checkmated' }, black: { username: 'x', rating: 950, result: 'win' } }, 'me')!;
  return { game, analysis: await analyzeGame(await fakeEngine()(), parsePgn(pgn), 'fast', () => {}) };
};

test('series group by period and only count analyzed games for engine metrics', async () => {
  const a = await make(Date.UTC(2026, 0, 5) / 1000), b = await make(Date.UTC(2026, 2, 9) / 1000);
  const { list } = buckets([a.game, b.game], [a], 'month');
  assert.equal(list.length, 2);
  const blunders = METRICS.find((m) => m.key === 'blunders')!;
  assert.deepEqual(list.map((x) => blunders.value(x.rows)), [1, null]);
  assert.equal(METRICS.find((m) => m.key === 'winRate')!.value(list[1].rows), 0);
  assert.equal(averageAdvantage([a]).length, 0, 'an average needs three games');
  assert.ok(averageAdvantage([a, b, a]).length >= 1);
});

test('mistakes become exercises; a failed one waits before coming back', async () => {
  const a = await make(1000);
  const list = exercises([a]);
  assert.ok(list.length >= 1);
  const bad = list.find((e) => e.source === 'mistake')!;
  assert.ok(why(bad.move).includes('%'));
  assert.ok(kinds(bad.move).length >= 1);
  const history: Attempt[] = [{ id: bad.id, ok: false, ms: 4000, hint: false, kind: bad.kind, at: 1 }];
  assert.notEqual(next(list, history)?.id, bad.id, 'not again at once');
  const later = [...history, ...Array.from({ length: REST }, (_, i): Attempt => ({ id: `z|${i}`, ok: true, ms: 1, hint: false, kind: 'tactic', at: 2 + i }))];
  assert.ok(next([bad], later), 'back after a rest');
  assert.equal(next([bad], [{ ...history[0], ok: true }]), undefined, 'solved ones do not return');
  assert.ok(next([bad], [{ ...history[0], ok: true }], true), 'except in revision');
  assert.equal(trainingStats(history).rate, 0);
  assert.equal(trainingStats(history).seconds, 4);
});

test('the rotation changes game, theme and phase', () => {
  const e = (game: string, ply: number, kind: string, phase: string) => ({ id: `${game}|${ply}`, gameId: game, kind, phase, flipped: false, hard: false, source: 'mistake' }) as unknown as Exercise;
  const list = ['g1', 'g2', 'g3', 'g4'].flatMap((g, i) => [e(g, 1, ['fork', 'pin', 'mate', 'endgame'][i], 'opening'), e(g, 3, 'fork', 'endgame')]);
  const history: Attempt[] = [];
  for (let i = 0; i < 4; i++) { const x = next(list, history)!; history.push({ id: x.id, ok: true, ms: 1, hint: false, kind: x.kind, at: i }); }
  assert.equal(new Set(history.map((h) => h.id.split('|')[0])).size, 4);
  assert.ok(new Set(history.map((h) => h.kind)).size >= 3);
});

test('rebuilding a partial analysis reuses the moves already reported', async () => {
  const a = await make(1);
  const game = parsePgn(pgn), evals = positionsOf(game).map((_, i) => ({ scores: [{ cp: i * 10 }] }));
  const memo: Parameters<typeof buildMoves>[2] = [];
  const first = buildMoves(game, evals, memo), again = buildMoves(game, evals, memo);
  assert.equal(first[0], again[0]);
  assert.ok(a.analysis.moves.length === first.length);
});

test('decimation keeps the peaks and the ends', () => {
  const p = Array.from({ length: 2000 }, (_, i): [number, number] => [i, i === 777 ? 500 : i === 1200 ? -500 : Math.sin(i)]);
  const out = decimate(p, 200);
  assert.ok(out.length <= 202);
  assert.ok(out.some((x) => x[0] === 777) && out.some((x) => x[0] === 1200));
  assert.deepEqual([out[0][0], out.at(-1)![0]], [0, 1999]);
});
