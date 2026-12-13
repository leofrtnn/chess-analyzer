import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePgn } from '../src/chess/pgn';
import { LEVELS, canMate, choose } from '../src/play/bots';
import { STARTS, ending, record, toPgn, EMPTY_SCORE, type Setup, type State } from '../src/play/game';
import { fromUci, legalMoves, parseFen, START_FEN, toUci } from '../src/chess/chess';
import { streakOf, weekly } from '../src/stats/week';

const setup: Setup = { level: 'easy', style: 'balanced', color: 'w', clock: '300+3', assisted: false, advice: false, goal: 'none' };

test('mate, stalemate, repetition and missing material end the game', () => {
  assert.deepEqual(ending(setup, ['f2f3', 'e7e5', 'g2g4', 'd8h4']), { winner: 'b', reason: 'échec et mat' });
  const back = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  assert.equal(ending(setup, back), undefined);
  assert.equal(ending(setup, [...back, ...back])!.reason, 'triple répétition');
  assert.equal(ending({ ...setup, start: { name: '', fen: '7k/5Q2/8/8/8/8/8/K7 w - - 0 1' } }, ['f7g6'])!.reason, 'pat');
  assert.equal(canMate(parseFen('4k3/8/8/8/8/8/8/2B1K3 w - - 0 1').board, 'w'), false);
});

test('the PGN of a game can be read again, from the start or from a position', () => {
  for (const [start, moves] of [[undefined, ['e2e4', 'e7e5', 'g1f3']], [{ name: 'x', fen: STARTS[0].fen }, ['e6d6', 'e8f7']]] as const) {
    const state: State = { setup: { ...setup, start }, moves: [...moves], clocks: [0, 0], id: 1, over: { winner: 'w', reason: 'abandon' } };
    assert.equal(parsePgn(toPgn(state, 'Moi', 'Bot Facile')).moves.length, moves.length);
  }
});

test('bots only play legal moves and never stray further than their margin', () => {
  const beginner = LEVELS[0];
  const lines = [{ cp: 50, depth: 3, pv: ['e2e4'] }, { cp: 30, depth: 3, pv: ['d2d4'] }, { cp: -600, depth: 3, pv: ['g2g4'] }];
  const played = new Set(Array.from({ length: 300 }, (_, i) => choose(START_FEN, lines, 'e2e4', beginner, 'balanced', () => (i % 100) / 100)));
  assert.ok(played.has('e2e4') && played.has('d2d4'));
  assert.ok(!played.has('g2g4'), 'a move 650 centipawns worse is outside the beginner margin');
  const legal = new Set(legalMoves(parseFen(START_FEN)).map(toUci));
  for (const u of played) assert.ok(legal.has(u) && fromUci(parseFen(START_FEN), u));
});

test('styles prefer different moves among equal ones', () => {
  // Qxf7+ is a capture with check, a2a3 a quiet move
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1';
  const lines = [{ cp: 0, depth: 8, pv: ['a2a3'] }, { cp: 0, depth: 8, pv: ['h5f7'] }];
  const share = (style: 'aggressive' | 'defensive') => Array.from({ length: 100 }, (_, i) => choose(fen, lines, 'a2a3', LEVELS[2], style, () => i / 100)).filter((u) => u === 'h5f7').length;
  assert.ok(share('aggressive') > 90, 'the attacking bot takes on f7');
  assert.ok(share('defensive') < share('aggressive'));
});

test('a streak counts wins in a row', () => {
  const s = ['win', 'win', 'loss', 'win'].reduce((a, r) => record(a, r as 'win'), EMPTY_SCORE);
  assert.deepEqual([s.wins, s.losses, s.streak, s.best], [3, 1, 1, 2]);
});

test('a practice streak counts days in a row, and survives until the end of today', () => {
  assert.equal(streakOf([10, 11, 12], 12), 3);
  assert.equal(streakOf([10, 11, 12], 13), 3);
  assert.equal(streakOf([10, 11, 12], 14), 0);
});
test('the weekly report compares real games only', () => {
  const now = 1_000_000_000, day = 86400;
  const game = (ago: number, result: 'win' | 'loss') => ({ id: String(ago), endTime: now - ago * day, result, color: 'w' }) as never;
  const w = weekly([game(1, 'win'), game(2, 'win'), game(9, 'loss')], [], now);
  assert.equal(w.games, 2);
  assert.deepEqual(w.changes.map((c) => [c.label, c.now, c.before, c.better]), [['Victoires', 100, 0, true]]);
});
