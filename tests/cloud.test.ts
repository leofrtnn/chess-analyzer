import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMoves, toEvaluated, terminal, type Analysis, type DepthKey } from '../src/analysis/analyze';
import { parsePgn } from '../src/chess/pgn';
import { legalMoves, parseFen, toUci } from '../src/chess/chess';
import { matchesGame, rank } from '../src/library/shared';
import { cloud } from './cloud';

const pgn = '[White "a"]\n[Black "b"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
const game = parsePgn(pgn);
const analysis = (depth: DepthKey, stage: 'quick' | 'final'): Analysis => {
  const fens = [game.moves[0].fenBefore, ...game.moves.map((m) => m.fenAfter)];
  const evals = fens.map((f) => terminal(f) ?? toEvaluated(f, { best: toUci(legalMoves(parseFen(f))[0]), depth: 10, lines: [{ cp: 10, pv: [toUci(legalMoves(parseFen(f))[0])] }] } as any));
  return { version: 1, engine: 'test', depth, date: 1, stage, moves: buildMoves(game, evals), total: 4 };
};
const lookup = async (c: ReturnType<typeof cloud>) => Object.values(((await (await c.fetch('/api/games', { games: [pgn] })).json()) as { analyses: Record<string, Analysis> }).analyses)[0];

test('an analysis sent by one visitor comes back to another, and only deeper work replaces it', async () => {
  const c = cloud();
  assert.equal(await lookup(c), undefined);
  assert.equal((await c.fetch('/api/analysis', { pgn, analysis: analysis('fast', 'quick') })).status, 200);
  assert.equal((await lookup(c))!.stage, 'quick');
  await c.fetch('/api/analysis', { pgn, analysis: analysis('standard', 'final') });
  assert.equal((await lookup(c))!.depth, 'standard');
  await c.fetch('/api/analysis', { pgn, analysis: analysis('fast', 'final') });
  assert.equal((await lookup(c))!.depth, 'standard');
  assert.equal((c.db.prepare('SELECT COUNT(*) n FROM shared').get() as { n: number }).n, 1);
  assert.ok(matchesGame(await lookup(c), game.moves));
});

test('uploads that do not match their game are refused', async () => {
  const c = cloud(), good = analysis('fast', 'final');
  for (const bad of [null, { ...good, moves: good.moves.slice(1) }, { ...good, depth: 'x' }, { ...good, moves: good.moves.map((m) => ({ ...m, san: 'e4' })) }]) {
    assert.equal((await c.fetch('/api/analysis', { pgn, analysis: bad })).status, 400);
  }
  assert.equal(matchesGame({ ...good, moves: good.moves.map((m) => ({ ...m, pv: ['Zz9'] })) }, game.moves), false);
  assert.ok(rank(analysis('fast', 'final')) > rank(analysis('deep', 'quick')));
});
