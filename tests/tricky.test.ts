import { test } from 'node:test';
import assert from 'node:assert/strict';

test('« Délicat »: a sound move that leaves the opponent one good reply only', async () => {
  const { isTricky, withTricky } = await import('../src/analysis/analyze');
  const base = { loss: 1, winPlayed: 55, isTop: false, replyGap: 30, replyLegal: 20, replyCaptures: false };
  assert.equal(isTricky(base), true);
  assert.equal(isTricky({ ...base, loss: 8 }), false, 'a costly move is not délicat');
  assert.equal(isTricky({ ...base, replyGap: 10 }), false, 'several good replies');
  assert.equal(isTricky({ ...base, replyCaptures: true }), false, 'taking back is no puzzle');
  assert.equal(isTricky({ ...base, replyLegal: 2 }), false, 'a check with one way out');
  assert.equal(isTricky({ ...base, winPlayed: 97 }), false, 'game already won');
  assert.equal(isTricky({ ...base, isTop: true }), false, 'brilliant and great keep their own label');
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const mv = (o: object) => ({ category: 'best', winBefore: 55, winAfter: 54, gap: 5, ...o }) as import('../src/analysis/analyze').AnalyzedMove;
  const two = [mv({ color: 'w', fenBefore: start, uci: 'e2e4', bestUci: 'e2e4' }), mv({ color: 'b', fenBefore: afterE4, uci: 'e7e5', bestUci: 'e7e5', gap: 25 })];
  const out = withTricky(two);
  assert.equal(out[0].tricky, true);
  assert.equal(out[1].tricky, undefined, 'the last move has no reply to judge');
  assert.equal(withTricky([two[0], { ...two[1], gap: 3 }])[0].tricky, undefined, 'unchanged object when not délicat');
});
