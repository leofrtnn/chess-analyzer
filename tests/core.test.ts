import { keyMoments } from '../src/analysis/moments';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { START_FEN, parseFen, perft, toFen } from '../src/chess/chess';
import { parsePgn } from '../src/chess/pgn';
import { classify, isSacrifice, moveAccuracy, phaseOf, winChance } from '../src/analysis/analyze';
import { parseInfo } from '../src/engine/stockfish';
import { openingName, toGame, withRatingBefore } from '../src/api/chesscom';

test('perft matches the reference node counts', () => {
  assert.equal(perft(parseFen(START_FEN), 4), 197281);
  assert.equal(perft(parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 3), 97862);
  assert.equal(perft(parseFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 4), 43238);
  assert.equal(perft(parseFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'), 3), 62379);
});
test('PGN: moves, mate, clocks and time spent', () => {
  const g = parsePgn('[Result "0-1"]\n\n1. f3 {[%clk 0:02:59]} 1... e5 {[%clk 0:02:58]} 2. g4 {[%clk 0:02:50]} 2... Qh4# {[%clk 0:02:55]} 0-1', '180+1');
  assert.deepEqual(g.moves.map((m) => m.san), ['f3', 'e5', 'g4', 'Qh4#']);
  assert.equal(g.moves[2].spent, 10);
  assert.equal(toFen(parseFen(g.moves[3].fenAfter)), g.moves[3].fenAfter);
});
test('classification thresholds', () => {
  const v = { winBest: 60, winPlayed: 60, isBest: false, sacrifice: false, recapture: false, legalCount: 30 };
  assert.equal(classify({ ...v, isBest: true, winSecond: 58 }), 'best');
  assert.equal(classify({ ...v, isBest: true, winSecond: 30 }), 'great');
  assert.equal(classify({ ...v, sacrifice: true, winSecond: 50 }), 'brilliant');
  assert.equal(classify({ ...v, sacrifice: true, winPlayed: 30 }), 'blunder');
  assert.equal(classify({ ...v, winPlayed: 52 }), 'inaccuracy');
  assert.equal(classify({ ...v, winPlayed: 45 }), 'mistake');
  assert.equal(classify({ ...v, winPlayed: 20 }), 'blunder');
});
test('sacrifice detection', () => {
  assert.equal(isSacrifice('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'h5f7'), false); // mate
  assert.equal(isSacrifice('rnbqkb1r/pppp1ppp/5n2/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3', 'c4f7'), true);
  assert.equal(isSacrifice(START_FEN, 'e2e4'), false);
});
test('scores, phases, UCI parsing', () => {
  assert.equal(winChance({ cp: 0 }), 50);
  assert.ok(moveAccuracy(0) > 99.9);
  assert.equal(phaseOf(START_FEN, 1), 'opening');
  assert.equal(phaseOf('8/5k2/8/8/8/3R4/4K3/8 w - - 0 1', 80), 'endgame');
  assert.deepEqual(parseInfo('info depth 12 seldepth 18 multipv 2 score mate -3 nodes 5 pv e2e4 e7e5'), { multipv: 2, depth: 12, mate: -3, pv: ['e2e4', 'e7e5'] });
});
test('Chess.com game mapping', () => {
  const raw = (end_time: number, rating: number) => ({ url: 'u' + end_time, pgn: 'x', time_control: '180', time_class: 'blitz', end_time, rated: true, rules: 'chess',
    eco: 'https://www.chess.com/openings/Sicilian-Defense-2.Nf3', white: { username: 'Me', rating, result: 'win' }, black: { username: 'You', rating: 900, result: 'resigned' } });
  const games = withRatingBefore([toGame(raw(1, 1000), 'me')!, toGame(raw(2, 1008), 'me')!]);
  assert.equal(games[0].ratingBefore, 1000);
  assert.equal(games[0].result, 'win');
  assert.equal(openingName(raw(1, 1).eco), 'Sicilian Defense');
});

test('key moments: a thrown-away winning position and the first big mistake are named', () => {
  const m = (ply: number, winBefore: number, winAfter: number) => ({ ply, color: ply % 2 ? 'w' : 'b', winBefore, winAfter, uci: 'a2a3', bestUci: 'b2b3', before: { cp: 0 }, after: { cp: 0 } }) as never;
  const labels = keyMoments([m(1, 85, 55), m(2, 55, 55), m(3, 55, 10)], 'w', false).map((x) => x.label).join(' | ');
  assert.match(labels, /Position gagnante perdue/);
  assert.match(labels, /Première grosse erreur/);
});
