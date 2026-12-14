import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnalyzedMove, Category, Phase } from '../src/analysis/analyze';
import type { Game } from '../src/api/chesscom';
import type { Analyzed } from '../src/stats/stats';
import { archetypes, confidence } from '../src/stats/archetypes';
import { defaultPeriod, MIN_ANALYSED, periods, wrapped, type Period } from '../src/stats/wrapped';

const DAY = 86400, NOW = Date.UTC(2026, 11, 14) / 1000;
let id = 0;
const game = (o: Partial<Game> & { daysAgo: number }): Game => ({ id: `g${id++}`, url: '', pgn: '', timeControl: '180', timeClass: 'blitz', endTime: NOW - o.daysAgo * DAY, rated: true, color: 'w', opponent: 'opp', opponentRating: 1200, rating: 1200, result: 'win', termination: '', opening: 'Italian Game', ...o });
/** Own moves with the given categories (opponent plays best), optional per-move overrides. */
function an(g: Game, cats: Category[], o: (i: number, own: boolean) => Partial<AnalyzedMove> = () => ({})): Analyzed {
  const acc: Record<string, number> = { best: 100, excellent: 95, great: 100, brilliant: 100, good: 85, inaccuracy: 70, mistake: 45, blunder: 15 };
  const moves: AnalyzedMove[] = [];
  for (let i = 0; i < 2 * cats.length; i++) {
    const color = i % 2 ? 'b' : 'w', own = color === g.color, cat = own ? cats[Math.floor(i / 2)] : 'best';
    moves.push({ ply: i + 1, color, san: 'a3', uci: cat === 'best' ? 'a2a3' : 'h2h3', from: 0, to: 0, fenBefore: '', fenAfter: '', before: { cp: 0 }, after: { cp: 0 }, winBefore: 50, winAfter: 50, cpLoss: cat === 'best' ? 0 : 120,
      accuracy: acc[cat], category: cat, phase: (i < 20 ? 'opening' : i < 60 ? 'middlegame' : 'endgame') as Phase, bestUci: 'a2a3', bestSan: 'a3', pv: [], altPv: [], missedMate: false, missedTactic: false, ...o(i, own) } as AnalyzedMove);
  }
  return { game: g, analysis: { version: 1, engine: 'E', depth: 'standard', date: 0, moves } };
}
const year: Period = { key: '2026', label: '2026', from: Date.UTC(2026, 0, 1) / 1000, to: NOW };
const json = (x: unknown) => JSON.stringify(x);

test('an empty profile gives nothing made up', () => {
  const w = wrapped([], [], year);
  assert.equal(w.games, 0); assert.equal(w.results.winRate, null); assert.equal(w.rating, null);
  assert.equal(w.quality, null); assert.equal(w.errors, null); assert.equal(w.phases, null); assert.equal(w.findings, null); assert.equal(w.progression, null);
  assert.ok(w.archetypes.every((a) => a.status === 'insuffisant' && a.confidence === null));
  assert.ok(!/NaN|Infinity/.test(json(w)), 'no NaN or Infinity anywhere');
});

test('results, rating and volume are computed from the games of the period only', () => {
  const gs = [
    game({ daysAgo: 400, result: 'loss' }), // outside 2026
    game({ daysAgo: 30, result: 'win', rating: 1210, ratingBefore: 1200 }), game({ daysAgo: 20, result: 'loss', rating: 1202 }),
    game({ daysAgo: 10, result: 'draw', rating: 1203 }), game({ daysAgo: 5, result: 'win', rating: 1215, opponentRating: 1400 }),
  ];
  const w = wrapped(gs, [], year);
  assert.equal(w.games, 4);
  assert.deepEqual([w.results.win, w.results.draw, w.results.loss], [2, 1, 1]);
  assert.equal(w.results.winRate, 50);
  assert.deepEqual(w.rating && [w.rating.start, w.rating.end, w.rating.change, w.rating.peak.rating, w.rating.low], [1200, 1215, 15, 1215, 1202]);
  assert.equal(w.games3!.strongestWin!.opponentRating, 1400);
  assert.equal(w.games3!.strongestWin!.id, gs[4].id);
  assert.equal(w.volume.activeDays, 4);
  assert.deepEqual(w.results.ids.win, [gs[1].id, gs[4].id], 'links point to the games behind the number');
  assert.equal(w.quality, null, 'no analysis, no accuracy');
  assert.equal(w.volume.thinking, null, 'no clocks, no thinking time');
});

test('quality, errors, phases and memorable games, with their links', () => {
  const gs = Array.from({ length: 8 }, (_, i) => game({ daysAgo: 60 - i * 5, result: i === 7 ? 'loss' : 'win' }));
  const list = gs.map((g, i) => an(g, i === 7 ? Array(40).fill('blunder') : Array(40).fill(i === 3 ? 'excellent' : 'best').map((c, k) => (k === 35 && i === 2 ? 'blunder' : c)),
    (k, own) => (own && i === 2 && k === 70 ? { winBefore: 90, winAfter: 20 } : {})));
  const w = wrapped(gs, list, year);
  assert.equal(w.analysed, 8);
  assert.equal(w.errors!.blunders, 41);
  assert.equal(w.errors!.costliest!.spot.gameId, gs[2].id);
  assert.equal(w.errors!.costliest!.drop, 70);
  assert.equal(w.errors!.worstPhase!.phase, 'endgame');
  assert.equal(w.games3!.toughest!.id, gs[7].id);
  assert.ok(Math.abs(w.quality!.record!.accuracy - 100) < 1e-9);
  assert.ok(w.phases!.find((p) => p.phase === 'endgame')!.spots.every((s) => list.find((a) => a.game.id === s.gameId)!.analysis.moves[s.ply - 1].category === 'blunder'), 'error links point to real errors');
  const comeback = w.games3!.comeback;
  assert.equal(comeback!.id, gs[2].id); assert.equal(comeback!.low, 20);
});

test('progression and comparison with the previous period', () => {
  const prev = Array.from({ length: 12 }, (_, i) => game({ daysAgo: 400 + i, result: i < 3 ? 'win' : 'loss' }));
  const now = Array.from({ length: 18 }, (_, i) => game({ daysAgo: 300 - i * 15, result: 'win' }));
  const list = now.map((g, i) => an(g, Array(30).fill(i < 6 ? 'mistake' : 'best')));
  const period: Period = { key: '365', label: '12 derniers mois', from: NOW - 365 * DAY, to: NOW };
  const w = wrapped([...prev, ...now], list, period);
  assert.ok(w.progression!.late.accuracy! > w.progression!.early.accuracy!);
  assert.equal(w.progression!.early.n, 6);
  assert.equal(w.comparison.previous!.games, 12);
  assert.equal(w.comparison.previous!.winRate, 25);
  assert.equal(w.comparison.previous!.accuracy, null, 'no analyses in the previous period: no accuracy');
  assert.match((w.comparison.band as { missing: string }).missing, /en cours de constitution/);
});

test('archetypes: thresholds, insufficient samples, confidence, examples', () => {
  const few = archetypes([an(game({ daysAgo: 1 }), Array(30).fill('best'))]);
  assert.equal(few.length, 10);
  assert.ok(few.every((a) => a.status === 'insuffisant' && a.spots.length === 0 && /Données insuffisantes/.test(a.why)));
  // 20 careful games: no mistake, no blunder
  const careful = Array.from({ length: 20 }, (_, i) => an(game({ daysAgo: i }), Array(30).fill('best')));
  const a = archetypes(careful);
  const get = (k: string) => a.find((x) => x.key === k)!;
  assert.equal(get('careful').status, 'oui');
  assert.equal(get('careful').ids.length, 20);
  assert.equal(get('regular').status, 'oui');
  assert.equal(get('regular').indicators[0].value, 0);
  // one blunder per game: not careful, with the reason
  const sloppy = archetypes(Array.from({ length: 20 }, (_, i) => an(game({ daysAgo: i }), [...Array(29).fill('best'), 'blunder'])));
  const c = sloppy.find((x) => x.key === 'careful')!;
  assert.equal(c.status, 'non'); assert.equal(c.indicators[0].value, 1); assert.match(c.why, /0,4/); assert.match(c.why, /^1 gaffe/);
  assert.equal(c.spots.length + c.ids.length, 0, 'no examples for an archetype not obtained');
  // a defender: 6 games fallen to 10 %, 3 saved
  const def = Array.from({ length: 6 }, (_, i) => an(game({ daysAgo: i, result: i < 3 ? 'draw' : 'loss' }), Array(30).fill('best'), (k, own) => (own && k === 10 ? { winBefore: 10 } : {})));
  const d = archetypes(def).find((x) => x.key === 'defender')!;
  assert.equal(d.status, 'oui'); assert.equal(d.indicators[0].value, 50); assert.equal(d.games, 6);
  assert.deepEqual(new Set(d.ids), new Set(def.slice(0, 3).map((x) => x.game.id)));
  // opportunist: opponent errors punished at once
  const opp = Array.from({ length: 4 }, (_, i) => an(game({ daysAgo: i, color: 'b' }), Array(30).fill('best'), (k, own) => (!own && k % 4 === 0 ? { category: 'mistake' } : {})));
  const o = archetypes(opp).find((x) => x.key === 'opportunist')!;
  assert.equal(o.status, 'oui'); assert.equal(o.indicators[0].value, 100);
  assert.ok(o.spots.every((s) => opp.find((x) => x.game.id === s.gameId)!.analysis.moves[s.ply - 2].category === 'mistake'), 'each example follows an opponent error');
  assert.equal(confidence([{ label: '', value: 101, op: '≥', threshold: 100, unit: '', ok: true, sample: '' }], 3), 'faible', 'a hair above the threshold');
  assert.equal(confidence([{ label: '', value: 150, op: '≥', threshold: 100, unit: '', ok: true, sample: '' }], 3), 'élevée');
  assert.equal(confidence([{ label: '', value: 150, op: '≥', threshold: 100, unit: '', ok: true, sample: '' }], 1.2), 'modérée');
});

test('periods: years with games, the last 12 months and everything; the default needs 10 games', () => {
  const gs = [game({ daysAgo: 2 }), game({ daysAgo: 500 })];
  const p = periods(gs, NOW);
  assert.deepEqual(p.map((x) => x.key), ['2026', '2025', '365', 'all']);
  assert.equal(defaultPeriod(p, gs).key, '365', 'one game in 2026 is not enough');
  const many = Array.from({ length: 12 }, (_, i) => game({ daysAgo: i + 1 }));
  assert.equal(defaultPeriod(periods(many, NOW), many).key, '2026');
  assert.equal(MIN_ANALYSED, 5);
});

test('large histories stay fast', () => {
  const gs = Array.from({ length: 5000 }, (_, i) => game({ daysAgo: i / 14, result: i % 3 ? 'win' : 'loss', rating: 1200 + (i % 40), color: i % 2 ? 'w' : 'b' }));
  const list = gs.slice(0, 800).map((g) => an(g, Array(30).fill('best')));
  const t = Date.now();
  const w = wrapped(gs, list, { key: 'all', label: 'Tout', from: 0, to: NOW });
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
  assert.equal(w.games, 5000);
});
