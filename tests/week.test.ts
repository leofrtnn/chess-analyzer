import assert from 'node:assert/strict';
import { test } from 'node:test';
import { streakOf, weekly } from '../src/stats/week';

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
