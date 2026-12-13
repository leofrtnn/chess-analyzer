import { test } from 'node:test';
import assert from 'node:assert/strict';
import { START_FEN, parseFen, squareIndex, makeMove, fromSan, toFen, fromUci, toUci } from '../src/chess/chess';
import type { AnalyzedMove } from '../src/analysis/analyze';
import { explain, hanging, lineMaterial, newTargets, frSan } from '../src/analysis/explain';
import { keyMoments } from '../src/analysis/moments';

const move = (fen: string, san: string, over: Partial<AnalyzedMove> = {}): AnalyzedMove => {
  const p = parseFen(fen), m = fromSan(p, san)!;
  return { san, uci: toUci(m), from: m.from, to: m.to, fenBefore: fen, fenAfter: toFen(makeMove(p, m)), ply: 5, color: p.turn, before: { cp: 0 }, after: { cp: 0 },
    winBefore: 50, winAfter: 50, cpLoss: 0, accuracy: 100, category: 'best', phase: 'opening', bestUci: toUci(m), bestSan: san, pv: [san], altPv: [], missedMate: false, missedTactic: false, ...over };
};

test('material along a line stops at a quiet point', () => {
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
  assert.equal(lineMaterial(fen, ['Nc6', 'Nxe5', 'Nxe5', 'd4']), 2);
  assert.equal(lineMaterial(START_FEN, ['e4', 'e5']), 0);
});
test('hanging pieces and forks', () => {
  const p = parseFen(START_FEN.replace(' w ', ' w '));
  assert.equal(hanging(makeMove(p, fromUci(p, 'e2e4')!)), null);
  const q = parseFen('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1');
  const after = makeMove(q, fromUci(q, 'd5c7')!);
  assert.deepEqual(newTargets(after, squareIndex('c7'), 'w').sort(), ['k', 'r']);
});
test('a blunder names the piece actually left en prise', () => {
  const m = move('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'Ba6', { category: 'blunder', winAfter: 10, bestUci: 'g1f3', bestSan: 'Nf3', pv: ['Nf3'] });
  const e = explain(m, true);
  assert.match(e.simple, /ton fou en a6/);
  assert.equal(e.marks[0].square, squareIndex('a6'));
  assert.equal(frSan('Nxe5+'), 'Cxe5+');
  assert.match(explain(move(START_FEN, 'Nf3'), true).simple, /développe ton cavalier/);
});
test('material lost to the refutation has the right sign', () => {
  const m = move('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'Ke2', { category: 'mistake', winAfter: 20, bestUci: 'g1f3', bestSan: 'Nf3', pv: ['Nf3'] });
  m.replyPv = ['Qg5', 'Nf3', 'Qxg2', 'd3'];
  assert.match(explain(m, true).simple, /coûte environ 1 point|laisse filer|moins précis/);
  m.replyPv = ['Qh4', 'a3', 'Qxh2', 'a4', 'Qxh1', 'a5'];
  assert.match(explain(m, true).simple, /coûte environ 6 points/);
});
test('key moments point at real plies', () => {
  const m = move(START_FEN, 'f3', { ply: 1, category: 'blunder', winAfter: 20 });
  assert.deepEqual(keyMoments([m], 'w', false).map((x) => x.kind), ['turn']);
  assert.match(keyMoments([m], 'w', false)[0].label, /plus grosse erreur/);
});

import { style } from '../src/stats/style';
import { weaknesses } from '../src/stats/weaknesses';
import { createGoal, goalProgress } from '../src/stats/goals';
import type { Game } from '../src/api/chesscom';
import type { Analyzed } from '../src/stats/stats';

const game = (i: number, over: Partial<Game> = {}): Game => ({ id: 'g' + i, url: '', pgn: '', timeControl: '180', timeClass: 'blitz', endTime: 100 + i, rated: true, color: 'w', opponent: 'x', opponentRating: 1, rating: 1, result: 'win', termination: '', opening: 'Italian Game', ...over });
const played = (i: number, category: AnalyzedMove['category'], over: Partial<Game> = {}): Analyzed => ({ game: game(i, over), analysis: { version: 1, engine: '', depth: 'fast', date: 0, moves: [move(START_FEN, 'e4', { category, accuracy: category === 'blunder' ? 10 : 90 })] } });

test('style and weaknesses stay silent without enough data', () => {
  const list = [played(1, 'blunder')];
  assert.ok(style(list).dims.every((d) => d.score === null));
  assert.deepEqual(weaknesses(list), []);
});
test('goals compare games after creation with the earlier baseline', () => {
  const before = [1, 2, 3].map((i) => played(i, 'blunder'));
  const goal = createGoal('blunders', [], before, undefined, 200)!;
  assert.equal(goal.baseline, 1);
  assert.equal(goalProgress(goal, [], before).progress, null);
  const after = [4, 5, 6].map((i) => played(i, 'best', { endTime: 300 + i }));
  assert.equal(goalProgress(goal, [], [...before, ...after]).progress, 1);
});
