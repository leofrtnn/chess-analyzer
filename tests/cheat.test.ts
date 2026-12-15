/** Suspicion index of one game. Every player below is SYNTHETIC (random numbers made in this file). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnalyzedMove } from '../src/analysis/analyze';
import type { Game } from '../src/api/chesscom';
import { cheatReport, indexOf, percentile, side, type Side } from '../src/stats/cheat';
import type { Analyzed } from '../src/stats/stats';

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const move = (ply: number, hit: boolean, cp: number, hard = false) => ({ ply, color: ply % 2 ? 'w' : 'b', uci: hit ? 'a2a3' : 'b2b3', bestUci: 'a2a3', gap: hard ? 20 : 5, winBefore: 50, cpLoss: hit ? 0 : cp }) as AnalyzedMove;
let id = 0;
function game(r: () => number, me: number, opp: number, rating = 1500, oppRating = 1500, plies = 70): Analyzed {
  const moves = Array.from({ length: plies }, (_, i) => { const ply = i + 1, p = ply % 2 ? me : opp; return move(ply, r() < p, Math.round(-Math.log(1 - r()) * 60), r() < 0.25); });
  return { game: { id: `g${id++}`, color: 'w', rating, opponentRating: oppRating, endTime: id, opponent: 'x', result: 'win' } as Game,
    analysis: { version: 1, engine: 'E', depth: 'standard', date: 0, stage: 'final', reached: 14, multipv: 2, moves } };
}

test('percentile on sorted values, ties counted half', () => {
  assert.equal(percentile(5, [1, 2, 3, 4]), 100);
  assert.equal(percentile(0, [1, 2, 3, 4]), 0);
  assert.equal(percentile(2, [1, 2, 2, 3]), 50);
});

test('an ordinary player gets ordinary values; an engine-like one gets high ones', () => {
  const r = rng(3);
  const ordinary = cheatReport(Array.from({ length: 60 }, () => game(r, 0.5, 0.5)));
  assert.ok(ordinary.average! >= 30 && ordinary.average! <= 70, `ordinary ${ordinary.average}`);
  assert.ok(ordinary.high <= 12, `ordinary games at 90 % or more: ${ordinary.high}/60`);
  const engine = cheatReport(Array.from({ length: 60 }, () => game(r, 0.95, 0.5)));
  assert.ok(engine.average! >= 90, `engine-like ${engine.average}`);
});

test('ONE game is enough once there are references of the same level', () => {
  const r = rng(9);
  const refs: Side[] = Array.from({ length: 40 }, (_, i) => side(`r${i}`, 1500, game(r, 0.5, 0.5).analysis.moves.filter((m) => m.color === 'w'))!);
  const clean = side('me', 1500, game(r, 0.5, 0.5).analysis.moves.filter((m) => m.color === 'w'))!;
  const perfect = side('me2', 1500, game(r, 1, 0.5).analysis.moves.filter((m) => m.color === 'w'))!;
  assert.ok(indexOf(perfect, refs).index! >= 95);
  assert.ok(indexOf(clean, refs).index! < 95);
  // no references of that level: no number
  assert.equal(indexOf({ ...perfect, rating: 2600 }, refs).index, null);
});

test('a game too short to judge, and both sides of the game judged are left out of its references', () => {
  const r = rng(4);
  const report = cheatReport([game(r, 1, 0.5, 1500, 1500, 20), ...Array.from({ length: 30 }, () => game(r, 0.5, 0.5))]);
  assert.equal(report.games.at(-1)!.missing, 'courte');
  const s = side('same', 1500, game(r, 0.5, 0.5).analysis.moves)!;
  assert.equal(indexOf(s, Array.from({ length: 30 }, () => ({ ...s }))).index, null, 'only its own game: nothing to compare with');
});

test('five levels: an honest player is never above « suspect », one game never reaches the top level', async () => {
  const { playerLevel, gameLevel } = await import('../src/stats/cheat');
  assert.equal(playerLevel(50, 80), 'normal');
  assert.equal(playerLevel(30, 80), 'clean');
  assert.equal(playerLevel(70, 80), 'suspect');
  assert.equal(playerLevel(80, 20), 'potentiel');
  assert.equal(playerLevel(92, 20), 'cheater');
  assert.equal(playerLevel(99, 1), 'suspect', 'one game alone');
  assert.equal(playerLevel(92, 5), 'potentiel', 'too few games for the top level');
  assert.equal(gameLevel(99), 'potentiel');
  assert.equal(gameLevel(85), 'suspect');
  // honest players, many synthetic profiles of 10 games: none reaches « potentiel cheater »
  const r = rng(21);
  let worst = 0;
  for (let p = 0; p < 200; p++) {
    const games = Array.from({ length: 10 }, () => r() * 100), avg = games.reduce((s, x) => s + x, 0) / 10;
    worst = Math.max(worst, avg);
    assert.notEqual(playerLevel(Math.round(avg), 10), 'cheater');
  }
  assert.ok(worst < 85, `highest honest average ${worst.toFixed(0)}`);
});

test('too many near-perfect games raise the level even with an ordinary average', async () => {
  const { excessTail, excessLevel, cheatReport } = await import('../src/stats/cheat');
  assert.ok(Math.abs(excessTail(14, 60) - 0.00203) < 0.0001, '14 of 60 at 90 % or more: about 1 chance in 500');
  assert.equal(excessLevel(14, 60), 'potentiel');
  assert.equal(excessLevel(6, 60), null, 'the expected number');
  assert.equal(excessLevel(20, 60), 'cheater');
  assert.equal(excessLevel(3, 5), null, 'too few games');
  // selective engine use: 15 games in 60 played like an engine, the rest ordinary
  const r = rng(31);
  const list = Array.from({ length: 60 }, (_, i) => game(r, i % 4 === 0 ? 0.97 : 0.5, 0.5));
  const rep = cheatReport(list);
  assert.ok(rep.average! < 75, `average stays moderate (${rep.average})`);
  assert.ok(['potentiel', 'cheater'].includes(rep.level!), `level ${rep.level}`);
  // honest players: across 100 synthetic profiles, the excess rule raises almost none
  let raised = 0;
  for (let p = 0; p < 100; p++) { const games = Array.from({ length: 60 }, () => Math.floor(r() * 100)); if (excessLevel(games.filter((x) => x >= 90).length, 60) === 'potentiel' || excessLevel(games.filter((x) => x >= 90).length, 60) === 'cheater') raised++; }
  assert.ok(raised <= 3, `honest profiles raised: ${raised}/100`);
});
