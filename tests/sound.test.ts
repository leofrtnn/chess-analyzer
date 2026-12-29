import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, SOUND_KINDS } from '../src/sound/sfx';
import { moveSound } from '../src/components/motion';
import { fromSan, makeMove, parseFen, toFen, START_FEN } from '../src/chess/chess';

test('every sound is made, the same each time, without clipping', () => {
  for (const rate of [44100, 48000]) for (const k of SOUND_KINDS) {
    const a = render(k, rate), b = render(k, rate);
    assert.ok(a.length > rate * 0.04 && a.length < rate * 1.5, `${k}: length`);
    let peak = 0;
    for (let i = 0; i < a.length; i++) { assert.ok(Number.isFinite(a[i]), `${k}: finite`); peak = Math.max(peak, Math.abs(a[i])); }
    assert.ok(peak > 0.3 && peak <= 0.8, `${k}: peak ${peak}`);
    assert.deepEqual(a, b, `${k}: same samples twice`);
    // it ends in silence: no click when it stops
    assert.ok(Math.abs(a[a.length - 1]) < 1e-3, `${k}: ends quietly`);
  }
});

/** The sound of playing `san` moves from `fen` (the last one is the move heard). */
function sound(fen: string, sans: string[], bottom: 'w' | 'b' = 'w') {
  let p = parseFen(fen);
  for (const san of sans.slice(0, -1)) p = makeMove(p, fromSan(p, san)!);
  const after = makeMove(p, fromSan(p, sans.at(-1)!)!);
  return { forward: moveSound(toFen(p), toFen(after), bottom), back: moveSound(toFen(after), toFen(p), bottom) };
}

test('a quiet move: mine or the other side’s', () => {
  assert.deepEqual(sound(START_FEN, ['e4']).forward, ['move']);
  assert.deepEqual(sound(START_FEN, ['e4'], 'b').forward, ['move-opp']);
  assert.deepEqual(sound(START_FEN, ['e4', 'e5']).forward, ['move-opp']);
});

test('captures, castling, promotion, en passant', () => {
  assert.deepEqual(sound(START_FEN, ['e4', 'd5', 'exd5']).forward, ['capture']);
  // going back over a capture puts the piece back: a plain move
  assert.deepEqual(sound(START_FEN, ['e4', 'd5', 'exd5']).back, ['move']);
  assert.deepEqual(sound(START_FEN, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O']).forward, ['castle']);
  assert.deepEqual(sound(START_FEN, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O']).back, ['castle']);
  assert.deepEqual(sound('8/P6k/8/8/8/8/8/K7 w - - 0 1', ['a8=Q']).forward, ['promote']);
  assert.deepEqual(sound('8/P6k/8/8/8/8/8/K7 w - - 0 1', ['a8=Q']).back, ['move']);
  assert.deepEqual(sound('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', ['exd6']).forward, ['capture']);
});

test('check, and the end of the game after mate or stalemate', () => {
  assert.deepEqual(sound(START_FEN, ['e4', 'f5', 'Qh5+']).forward, ['check']);
  assert.deepEqual(sound(START_FEN, ['f3', 'e5', 'g4', 'Qh4#']).forward, ['check', 'end']);
  // stalemate: no check, no move left
  assert.deepEqual(sound('7k/8/5K2/6Q1/8/8/8/8 w - - 0 1', ['Qg6']).forward, ['move', 'end']);
});

test('a jump of several moves is silent, even one that looks like a single capture', () => {
  let p = parseFen(START_FEN);
  for (const san of ['e4', 'e5', 'Nf3']) p = makeMove(p, fromSan(p, san)!);
  assert.equal(moveSound(START_FEN, toFen(p), 'w'), null);
  // after 1. e4, jumping over 1... d5 2. exd5: the pawn of e4 is on d5 and the one of d7 is gone
  let q = makeMove(parseFen(START_FEN), fromSan(parseFen(START_FEN), 'e4')!);
  const afterE4 = toFen(q);
  for (const san of ['d5', 'exd5']) q = makeMove(q, fromSan(q, san)!);
  assert.equal(moveSound(afterE4, toFen(q), 'w'), null);
  // a position without kings (an exercise): the move sounds, without check or end of game
  assert.deepEqual(moveSound('8/8/8/8/8/8/4P3/8 w - - 0 1', '8/8/8/8/4P3/8/8/8 b - e3 0 1', 'w'), ['move']);
  assert.equal(moveSound('not a position', '8/8/8/8/4P3/8/8/8 b - - 0 1', 'w'), null);
});
