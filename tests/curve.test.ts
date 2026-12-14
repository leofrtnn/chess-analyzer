import { test } from 'node:test';
import assert from 'node:assert/strict';
import { winChance, type AnalyzedMove, type Category, type Phase, type Score } from '../src/analysis/analyze';
import { describePoint, dynamics, evalCurve, gameProfile, outcomeOf, phaseReport, sideOf } from '../src/analysis/curve';
import { moves as realMoves, analyzed } from './fixture';

/** A move whose evaluation goes from `before` to `after`, both seen from White. */
function mv(ply: number, before: Score, after: Score, o: Partial<AnalyzedMove> = {}): AnalyzedMove {
  const color = ply % 2 ? 'w' : 'b';
  return { ply, color, san: 'a3', uci: 'a2a3', from: 0, to: 0, fenBefore: '', fenAfter: '', before, after, winBefore: winChance(before), winAfter: winChance(after),
    cpLoss: 0, accuracy: 90, category: 'best' as Category, phase: 'middlegame' as Phase, bestUci: 'a2a3', bestSan: 'a3', pv: [], altPv: [], missedMate: false, missedTactic: false, ...o } as AnalyzedMove;
}
const series = (cps: (Score)[], o: (i: number) => Partial<AnalyzedMove> = () => ({})) => cps.slice(1).map((s, i) => mv(i + 1, cps[i], s, o(i + 1)));

test('curve: positive and negative evaluations, seen from White, in pawns', () => {
  const c = evalCurve(series([{ cp: 20 }, { cp: 150 }, { cp: -320 }, { cp: 0 }]));
  assert.deepEqual(c.points.map((p) => p.value), [0.2, 1.5, -3.2, 0]);
  assert.equal(c.points.length, 4);
  assert.ok(c.points[1].win! > 50 && c.points[2].win! < 50);
  assert.equal(sideOf(c.points[2].win), 'b');
  assert.match(describePoint(c.points[2]), /^−3\.20 · net avantage noir/);
  assert.equal(c.limit, 4);
});

test('curve: mates sit in their band beyond the pawn scale, never as centipawns', () => {
  const c = evalCurve(series([{ cp: 50 }, { mate: 3 }, { mate: -2 }, { winner: 'b' }]));
  const [, m1, m2, end] = c.points;
  assert.equal(m1.kind, 'mate'); assert.equal(m1.mate, 3);
  assert.ok(m1.value! > c.limit && m1.value! <= c.limit + c.band);
  assert.ok(m2.value! < -c.limit);
  assert.equal(end.kind, 'end'); assert.equal(end.winner, 'b');
  assert.equal(describePoint(m1), 'Mat en 3 pour les Blancs');
  assert.equal(describePoint(m2), 'Mat en 2 pour les Noirs');
  assert.match(describePoint(end), /Noirs gagnent/);
  // the scale is set by real evaluations only
  assert.equal(c.limit, 3);
});

test('curve: a missing evaluation stays empty and is reported, its neighbours are untouched', () => {
  const c = evalCurve(series([{ cp: 100 }, {}, { cp: 300 }, { cp: Number.NaN }]));
  assert.deepEqual(c.points.map((p) => p.value), [1, null, 3, null]);
  assert.deepEqual(c.missing, [1, 3]);
  assert.equal(describePoint(c.points[1]), 'Position non évaluée');
});

test('curve: very large evaluations are clamped and flagged, not hidden', () => {
  const c = evalCurve(series([{ cp: 0 }, { cp: 2500 }]));
  assert.equal(c.limit, 10);
  assert.equal(c.points[1].value, 10);
  assert.equal(c.points[1].clipped, true);
  assert.match(describePoint(c.points[1]), /et plus/);
});

test('curve: incomplete analysis leaves the remaining plies pending', () => {
  const c = evalCurve(series([{ cp: 0 }, { cp: 30 }, { cp: 10 }]), 6);
  assert.equal(c.points.length, 7);
  assert.deepEqual(c.points.slice(3).map((p) => p.kind), ['pending', 'pending', 'pending', 'pending']);
  assert.ok(c.points.slice(3).every((p) => p.value === null && p.win === null));
  assert.equal(c.analysed, 2); assert.equal(c.total, 6);
  assert.equal(describePoint(c.points[4]), 'Pas encore analysé');
  // pending positions count neither for nor against anybody
  assert.equal(dynamics(c, []).share.n, 3);
});

test('curve: a very short real game, mate included, and no profile for it', () => {
  const moves = analyzed[0].analysis.moves;
  assert.equal(moves.length, realMoves.length);
  const c = evalCurve(moves);
  assert.equal(c.points.length, 5);
  assert.equal(c.points[4].kind, 'end');
  assert.equal(gameProfile(moves, c, 'b'), null);
  assert.ok(phaseReport(moves, c).every((r) => !r.enough));
});

test('curve: the player’s colour never changes the curve (always from White)', () => {
  const ms = series([{ cp: 0 }, { cp: 200 }, { cp: 400 }, { cp: -500 }]);
  const asWhite = evalCurve(ms), asBlack = evalCurve(ms);
  assert.deepEqual(asWhite, asBlack);
  assert.equal(outcomeOf('win', 'b'), 'b'); assert.equal(outcomeOf('loss', 'b'), 'w');
  assert.equal(outcomeOf('win', 'w'), 'w'); assert.equal(outcomeOf('draw', 'w'), 'draw');
  assert.equal(outcomeOf('win', 'w', true), null);
});

test('dynamics: initiative, change of side, domination, chances to finish, wins thrown away, reversals', () => {
  // White builds a lasting edge, wins outright, throws it away, then Black dominates
  const cps = [0, 150, 160, 170, 180, 200, 210, 900, 880, -300, -320, -340, -360, -380, -400, -420].map((cp) => ({ cp }));
  const ms = series(cps), c = evalCurve(ms), d = dynamics(c, ms);
  assert.deepEqual(d.initiative, { side: 'w', ply: 1 });
  assert.deepEqual(d.changes, [{ ply: 9, to: 'b' }]);
  assert.deepEqual(d.periods.map((p) => [p.side, p.from, p.to]), [['w', 1, 8], ['b', 9, 15]]);
  assert.deepEqual(d.conclude, [{ side: 'w', ply: 7 }, { side: 'b', ply: 15 }].filter((x) => sideOf(c.points[x.ply].win) !== '=' && (x.side === 'w' ? c.points[x.ply].win! : 100 - c.points[x.ply].win!) >= 90));
  assert.deepEqual(d.lostWins, [{ side: 'w', ply: 9 }]);
  assert.deepEqual(d.reversals, [{ side: 'w', ply: 9 }]);
  assert.equal(d.share.w + d.share.b + d.share.eq >= 99, true);
});

test('dynamics: a gap breaks a period instead of joining it', () => {
  const ms = series([200, 200, 200, 200, null, 200, 200, 200].map((cp) => (cp === null ? {} : { cp })));
  const d = dynamics(evalCurve(ms), ms);
  assert.equal(d.periods.length, 0);
});

test('profile: measured traits with thresholds, linked to real moves', () => {
  const cps = Array.from({ length: 31 }, (_, i) => ({ cp: i % 6 === 5 ? -250 : 40 }));
  const ms = series(cps, (ply) => (ply % 6 === 5 ? { category: 'blunder' as Category } : ply % 6 === 0 ? { category: 'mistake' as Category, missedTactic: true, bestUci: 'b2b3' } : {}));
  const t = gameProfile(ms, evalCurve(ms), 'draw')!;
  assert.equal(t.length, 8);
  const errors = t.find((x) => x.key === 'errors')!;
  assert.equal(errors.met, true);
  assert.deepEqual(errors.plies, ms.filter((m) => m.category === 'blunder' || m.category === 'mistake').map((m) => m.ply));
  const chances = t.find((x) => x.key === 'chances')!;
  assert.equal(chances.met, true);
  assert.ok(chances.plies.every((p) => ms[p - 1].missedTactic));
  assert.equal(t.find((x) => x.key === 'opportunist')!.met, false, 'no winner, no opportunist');
  for (const x of t) assert.ok(x.criterion.length > 10);
});

test('phases: per phase and per side, and a game without an endgame', () => {
  const ms = series(Array.from({ length: 31 }, (_, i) => ({ cp: i * 10 })), (ply) => ({ phase: (ply <= 20 ? 'opening' : 'middlegame') as Phase, category: (ply === 22 ? 'blunder' : 'best') as Category }));
  const c = evalCurve(ms), r = phaseReport(ms, c);
  assert.deepEqual(r.map((x) => x.phase), ['opening', 'middlegame']);
  const mid = r[1];
  assert.equal(mid.from, 21); assert.equal(mid.to, 30); assert.equal(mid.enough, true);
  assert.equal(mid.b.counts.blunder, 1); assert.equal(mid.w.counts.blunder, 0);
  assert.equal(mid.winStart, c.points[20].win); assert.equal(mid.winEnd, c.points[30].win);
});

test('curve: large games stay fast', () => {
  const ms = series(Array.from({ length: 601 }, (_, i) => ({ cp: Math.round(Math.sin(i / 7) * 400) })));
  const t = performance.now();
  for (let k = 0; k < 20; k++) { const c = evalCurve(ms); dynamics(c, ms); phaseReport(ms, c); gameProfile(ms, c, 'w'); }
  assert.ok(performance.now() - t < 1000, 'twenty passes over 600 plies under a second');
});
