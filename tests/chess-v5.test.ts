import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mateNote, mateThreat, describeMove } from '../src/analysis/mate';
import { motifs } from '../src/analysis/motifs';
import type { AnalyzedMove } from '../src/analysis/analyze';
import { toggle } from '../src/components/annotations';

test('tactical patterns are recognised, quiet moves are not', () => {
  assert.deepEqual(motifs('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7'), ['fork']);
  assert.deepEqual(motifs('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5'), ['pin']);
  assert.deepEqual(motifs('4q3/8/4k3/8/8/8/8/R5K1 w - - 0 1', 'a1e1'), ['skewer'], 'check along the file, queen behind');
  assert.deepEqual(motifs('4k3/8/8/8/8/8/8/R5K1 w - - 0 1', 'a1a4'), []);
  assert.deepEqual(motifs('3q4/8/3k4/8/8/8/8/R5K1 w - - 0 1', 'a1d1'), ['skewer']);
  assert.ok(motifs('4q1k1/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4c5').includes('discovered'));
  assert.deepEqual(motifs('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4'), []);
});

const move = (o: Partial<AnalyzedMove>) => ({ color: 'w', san: 'Kf1', uci: 'e1f1', bestSan: 'Ra8#', bestUci: 'a1a8', pv: ['Ra8#'], fenBefore: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', fenAfter: '6k1/5ppp/8/8/8/8/8/R4K2 b - - 1 1', from: 60, to: 61, before: { cp: 0 }, after: { cp: 0 }, ...o }) as AnalyzedMove;

test('mates: missed, allowed, forced, delivered and merely threatened are not confused', () => {
  assert.equal(mateNote(move({ before: { mate: 1 } }))!.title, 'Mat en 1 manqué');
  assert.equal(mateNote(move({ after: { mate: -3 } }))!.title, 'Mat en 3 autorisé');
  assert.equal(mateNote(move({ before: { mate: -4 }, after: { mate: -3 } }))!.kind, 'suffering');
  assert.equal(mateNote(move({ before: { mate: 3 }, after: { mate: 2 } }))!.title, 'Mat forcé en 2 pour les Blancs');
  assert.equal(mateNote(move({ after: { winner: 'w' } }))!.kind, 'delivered');
  assert.equal(mateNote(move({ after: { cp: 900 } }))!.kind, 'threat', 'Ra8 is still on');
  assert.equal(mateThreat('6k1/5ppp/8/8/8/8/8/R4K2 b - - 1 1'), 'Ra8#');
  assert.equal(describeMove(move({})), 'Roi e1 → f1');
});

test('drawing the same arrow twice removes it, another colour recolours it', () => {
  const a = { from: 1, to: 2, color: 'g' };
  assert.deepEqual(toggle([a], a), []);
  assert.deepEqual(toggle([a], { ...a, color: 'r' }), [{ ...a, color: 'r' }]);
});
