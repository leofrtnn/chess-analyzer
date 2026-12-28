import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planMotion } from '../src/components/motion';
import { parseFen, squareIndex as sq } from '../src/chess/chess';

const board = (fen: string) => parseFen(fen + (fen.includes(' ') ? '' : ' w - - 0 1')).board;
const moves = (before: string, after: string, dropped?: number) => {
  const p = planMotion(board(before), board(after), dropped);
  return {
    slides: [...p.from].map(([to, from]) => `${nameOf(from)}-${nameOf(to)}`).sort(),
    appeared: [...p.appeared].map(nameOf).sort(),
    ghosts: p.ghosts.map((g) => g.piece + nameOf(g.square)).sort(),
  };
};
const nameOf = (i: number) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

test('a plain move slides one piece', () => {
  assert.deepEqual(moves(START, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR'), { slides: ['e2-e4'], appeared: [], ghosts: [] });
});

test('the same move backwards slides the piece back', () => {
  assert.deepEqual(moves('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', START), { slides: ['e4-e2'], appeared: [], ghosts: [] });
});

test('a capture: the taker slides, the taken piece fades out under it', () => {
  // 1. e4 d5 2. exd5
  const r = moves('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR', 'rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR');
  assert.deepEqual(r, { slides: ['e4-d5'], appeared: [], ghosts: ['pd5'] });
});

test('a capture undone: the taker slides back, the taken piece comes back', () => {
  const r = moves('rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR', 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR');
  assert.deepEqual(r, { slides: ['d5-e4'], appeared: ['d5'], ghosts: [] });
});

test('castling moves the king and the rook', () => {
  assert.deepEqual(moves('r3k2r/8/8/8/8/8/8/R3K2R', 'r3k2r/8/8/8/8/8/8/R4RK1'), { slides: ['e1-g1', 'h1-f1'], appeared: [], ghosts: [] });
  assert.deepEqual(moves('r3k2r/8/8/8/8/8/8/R3K2R', '2kr3r/8/8/8/8/8/8/R3K2R'), { slides: ['a8-d8', 'e8-c8'], appeared: [], ghosts: [] });
});

test('en passant: the pawn taken beside fades out', () => {
  const r = moves('4k3/8/8/3pP3/8/8/8/4K3', '4k3/8/3P4/8/8/8/8/4K3');
  assert.deepEqual(r, { slides: ['e5-d6'], appeared: [], ghosts: ['pd5'] });
});

test('two identical pieces never cross', () => {
  // rooks on a1 and h1 both move one square inwards
  assert.deepEqual(moves('4k3/8/8/8/8/8/8/R3K2R', '4k3/8/8/8/8/8/8/1R2K1R1'), { slides: ['a1-b1', 'h1-g1'], appeared: [], ghosts: [] });
});

test('a promotion: the pawn slides up and becomes the new piece', () => {
  assert.deepEqual(moves('8/P6k/8/8/8/8/8/K7', 'Q7/7k/8/8/8/8/8/K7'), { slides: ['a7-a8'], appeared: [], ghosts: [] });
  // with a capture on the way
  assert.deepEqual(moves('1r6/P6k/8/8/8/8/8/K7', '1N6/7k/8/8/8/8/8/K7'), { slides: ['a7-b8'], appeared: [], ghosts: ['rb8'] });
  // and backwards: the new piece goes back down as a pawn
  assert.deepEqual(moves('Q7/7k/8/8/8/8/8/K7', '8/P6k/8/8/8/8/8/K7'), { slides: ['a8-a7'], appeared: [], ghosts: [] });
  // black promotes too
  assert.deepEqual(moves('K7/8/8/8/8/8/p6k/8', 'K7/8/8/8/8/8/7k/q7'), { slides: ['a2-a1'], appeared: [], ghosts: [] });
});

test('a piece put down by hand does not slide again', () => {
  assert.deepEqual(moves(START, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', sq('e4')), { slides: [], appeared: [], ghosts: [] });
});

test('a long jump (the start to a later position) moves every piece that changed square', () => {
  // 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6
  const r = moves(START, 'r1bqkbnr/1pp2ppp/p1p5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R');
  assert.deepEqual(r.slides, ['a7-a6', 'd7-c6', 'e2-e4', 'e7-e5', 'g1-f3'].sort());
  assert.deepEqual(r.ghosts.sort(), ['Bf1', 'nb8'].sort());
  // and back: the bishop and the knight come back
  const back = moves('r1bqkbnr/1pp2ppp/p1p5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R', START);
  assert.deepEqual(back.appeared, ['b8', 'f1']);
});
