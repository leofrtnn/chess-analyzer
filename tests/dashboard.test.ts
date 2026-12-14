import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnalyzedMove, Category, Phase } from '../src/analysis/analyze';
import type { Game } from '../src/api/chesscom';
import type { Analyzed } from '../src/stats/stats';
import { activity, bandOf, findings, GAP_DAYS, MIN_COMPARE, performance, profile, ratingHistory, select, series, trends, verdict, vsOpponents } from '../src/stats/progress';

const DAY = 86400, NOW = 1_800_000_000;
let id = 0;
const game = (o: Partial<Game> & { daysAgo: number }): Game => ({
  id: `g${id++}`, url: '', pgn: '', timeControl: '180', timeClass: 'blitz', endTime: NOW - o.daysAgo * DAY, rated: true, color: 'w', opponent: 'x', opponentRating: 1200,
  rating: 1200, result: 'win', termination: '', opening: 'Italian Game', ...o,
});
/** An analysed game: `mine` and `theirs` give each side's move categories. */
function analysed(g: Game, mine: Category[], theirs: Category[] = mine, o: Partial<AnalyzedMove> = {}): Analyzed {
  const acc: Record<string, number> = { best: 100, excellent: 95, good: 85, inaccuracy: 70, mistake: 45, blunder: 15, great: 100, brilliant: 100 };
  const n = Math.max(mine.length, theirs.length), moves: AnalyzedMove[] = [];
  for (let i = 0; i < 2 * n; i++) {
    const color = i % 2 ? 'b' : 'w', own = color === g.color, cat = (own ? mine : theirs)[Math.floor(i / 2)] ?? 'best';
    moves.push({ ply: i + 1, color, san: 'a3', uci: cat === 'best' ? 'a2a3' : 'h2h3', from: 0, to: 0, fenBefore: '', fenAfter: '', before: { cp: 0 }, after: { cp: 0 }, winBefore: 50, winAfter: 50,
      cpLoss: cat === 'best' ? 0 : 100, accuracy: acc[cat], category: cat, phase: (i < 20 ? 'opening' : i < 60 ? 'middlegame' : 'endgame') as Phase, bestUci: 'a2a3', bestSan: 'a3', pv: [], altPv: [], missedMate: false, missedTactic: false, ...o } as AnalyzedMove);
  }
  return { game: g, analysis: { version: 1, engine: 'test', depth: 'fast', date: 0, moves } };
}

test('rating: change over the period, best and worst, from real readings only', () => {
  const gs = [game({ daysAgo: 20, rating: 1210, ratingBefore: 1200 }), game({ daysAgo: 10, rating: 1250, ratingBefore: 1210 }), game({ daysAgo: 5, rating: 1230, ratingBefore: 1250, result: 'loss' })];
  const h = ratingHistory(gs, 'blitz');
  assert.deepEqual(h.points.map((p) => p.rating), [1210, 1250, 1230]);
  assert.equal(h.first, 1200); assert.equal(h.last, 1230); assert.equal(h.change, 30);
  assert.equal(h.best!.rating, 1250); assert.equal(h.worst!.rating, 1210);
  assert.deepEqual(h.gaps, []);
  // another cadence and unrated games are not mixed in
  assert.equal(ratingHistory([...gs, game({ daysAgo: 3, timeClass: 'rapid', rating: 1500 }), game({ daysAgo: 2, rated: false, rating: 900 })], 'blitz').points.length, 3);
});

test('rating: long breaks cut the line, a single game without a previous rating has no change', () => {
  const gs = [game({ daysAgo: 60, rating: 1100 }), game({ daysAgo: 59, rating: 1110 }), game({ daysAgo: 59 - GAP_DAYS - 2, rating: 1120 })];
  assert.deepEqual(ratingHistory(gs, 'blitz').gaps, [[1, 2]]);
  assert.equal(ratingHistory([game({ daysAgo: 1, rating: 1300 })], 'blitz').change, null);
  assert.equal(ratingHistory([game({ daysAgo: 1, rating: 1300, ratingBefore: 1292 })], 'blitz').change, 8);
  assert.equal(ratingHistory([], 'blitz').change, null);
});

test('periods: the selection and the period before it change together', () => {
  const gs = [1, 5, 12, 25, 40, 70, 200].map((d) => game({ daysAgo: d }));
  const s7 = select(gs, [], { period: '7', cadence: 'all', color: 'all', now: NOW });
  assert.equal(s7.games.length, 2); assert.equal(s7.prevGames.length, 1);
  const s30 = select(gs, [], { period: '30', cadence: 'all', color: 'all', now: NOW });
  assert.equal(s30.games.length, 4); assert.equal(s30.prevGames.length, 1);
  const all = select(gs, [], { period: 'all', cadence: 'all', color: 'all', now: NOW });
  assert.equal(all.games.length, 7); assert.equal(all.prevGames.length, 0);
  assert.ok(all.games.every((g, i) => i === 0 || g.endTime >= all.games[i - 1].endTime), 'oldest first');
});

test('periods: an incomplete history is flagged, a complete one is not', () => {
  const gs = [game({ daysAgo: 20 }), game({ daysAgo: 2 })];
  assert.equal(select(gs, [], { period: '365', cadence: 'all', color: 'all', now: NOW }).incomplete, true);
  assert.equal(select(gs, [], { period: '7', cadence: 'all', color: 'all', now: NOW }).incomplete, false);
  assert.equal(select(gs, [], { period: 'all', cadence: 'all', color: 'all', now: NOW }).incomplete, false);
});

test('filters: colour and cadence apply to games and analyses alike', () => {
  const gs = [game({ daysAgo: 1, color: 'w' }), game({ daysAgo: 2, color: 'b' }), game({ daysAgo: 3, color: 'b', timeClass: 'rapid' })];
  const an = gs.map((g) => analysed(g, ['best']));
  const s = select(gs, an, { period: 'all', cadence: 'blitz', color: 'b', now: NOW });
  assert.deepEqual(s.games.map((g) => g.id), [gs[1].id]);
  assert.deepEqual(s.analyzed.map((a) => a.game.id), [gs[1].id]);
});

test('missing data: no analysis means no accuracy, never zero', () => {
  const p = performance([game({ daysAgo: 1 })], []);
  assert.equal(p.accuracy, null); assert.equal(p.errors, null); assert.equal(p.regularity, null);
  assert.equal(p.winRate, 100);
  assert.deepEqual(series([], 'day', () => 1), []);
});

test('trends: better, worse, stable, and unknown below the sample size', () => {
  const mk = (daysAgo: number, cats: Category[]) => analysed(game({ daysAgo }), cats);
  const older = [31, 33, 35, 37, 39].map((d) => mk(d, ['blunder', 'best', 'mistake', 'best']));
  const newer = [1, 3, 5, 7, 9].map((d) => mk(d, ['best', 'best', 'excellent', 'best']));
  const sel = select([...older, ...newer].map((a) => a.game), [...older, ...newer], { period: '30', cadence: 'all', color: 'all', now: NOW });
  const t = trends(sel, '30');
  assert.equal(t.find((x) => x.key === 'accuracy')!.dir, 'better');
  assert.equal(t.find((x) => x.key === 'errors')!.dir, 'better', 'fewer errors is better');
  assert.equal(t.find((x) => x.key === 'cpLoss')!.dir, 'better');
  const back = trends(select([...older, ...newer].map((a) => a.game).map((g) => ({ ...g })), [...newer.map((a) => ({ ...a, game: { ...a.game, endTime: a.game.endTime - 30 * DAY } })), ...older.map((a) => ({ ...a, game: { ...a.game, endTime: a.game.endTime + 30 * DAY } }))], { period: '30', cadence: 'all', color: 'all', now: NOW }), '30');
  assert.equal(back.find((x) => x.key === 'accuracy')!.dir, 'worse');
  const few = trends(select(newer.slice(0, 2).map((a) => a.game), newer.slice(0, 2), { period: '30', cadence: 'all', color: 'all', now: NOW }), '30');
  assert.ok(few.every((x) => x.dir === null), 'not enough games: no direction');
  const same = trends(select([...older, ...older.map((a) => ({ ...a, game: { ...a.game, id: a.game.id + 'n', endTime: a.game.endTime + 30 * DAY } }))].map((a) => a.game), [...older, ...older.map((a) => ({ ...a, game: { ...a.game, id: a.game.id + 'n', endTime: a.game.endTime + 30 * DAY } }))], { period: '30', cadence: 'all', color: 'all', now: NOW }), '30');
  assert.equal(same.find((x) => x.key === 'accuracy')!.dir, 'stable');
});

test('verdict: rating and play together; unknown without data', () => {
  const h = ratingHistory([game({ daysAgo: 9, rating: 1200, ratingBefore: 1190 }), game({ daysAgo: 5, rating: 1230 }), game({ daysAgo: 1, rating: 1260 })], 'blitz');
  assert.equal(verdict(h, []).kind, 'up');
  assert.equal(verdict(null, []).kind, 'unknown');
  const down = ratingHistory([game({ daysAgo: 9, rating: 1300, ratingBefore: 1300 }), game({ daysAgo: 5, rating: 1270 }), game({ daysAgo: 1, rating: 1240 })], 'blitz');
  assert.equal(verdict(down, [{ key: 'accuracy', now: 70, before: 75, dir: 'worse', basis: '' }]).kind, 'down');
  assert.equal(verdict(down, [{ key: 'accuracy', now: 80, before: 75, dir: 'better', basis: '' }]).kind, 'stable', 'they disagree');
});

test('opponents: same games, same engine; nothing under the minimum', () => {
  const gs = Array.from({ length: MIN_COMPARE }, (_, i) => game({ daysAgo: i + 1, rating: 1200, ratingBefore: 1200, opponentRating: 1200, result: i < 3 ? 'win' : 'loss' }));
  assert.equal(vsOpponents(gs.slice(0, MIN_COMPARE - 1).map((g) => analysed(g, ['best']))), null);
  const o = vsOpponents(gs.map((g) => analysed(g, ['best', 'best'], ['blunder', 'best'])))!;
  assert.ok(o.me.accuracy! > o.them.accuracy!);
  assert.equal(o.me.blunders, 0); assert.equal(o.them.blunders, 1);
  assert.equal(o.score!.actual, 3); assert.ok(Math.abs(o.score!.expected - 2.5) < 1e-9, 'equal ratings: half a point each');
  assert.equal(o.rating.them, 1200);
  assert.equal(bandOf(1250).label, '1200–1399'); assert.equal(bandOf(700).label, 'moins de 800'); assert.equal(bandOf(2500).label, '2400 et plus');
});

test('profile: every criterion has a definition, a sample, and is hidden when too small', () => {
  const few = profile([analysed(game({ daysAgo: 1 }), ['best'])]);
  assert.equal(few.length, 8);
  assert.ok(few.every((c) => !c.enough && c.value === null && c.display === '—' && c.definition.length > 20));
  const many = profile(Array.from({ length: 10 }, (_, i) => analysed(game({ daysAgo: i }), Array(40).fill('best').map((c, k) => (k === 35 ? 'blunder' : c)))));
  const reg = many.find((c) => c.key === 'regularity')!, end = many.find((c) => c.key === 'endgame')!;
  assert.equal(reg.enough, true); assert.equal(reg.games, 10);
  assert.equal(end.enough, true);
  // the links point to real moves of real games
  assert.ok(end.spots.length > 0 && end.spots.every((s) => s.ply > 60 && s.gameId.startsWith('g')));
});

test('findings: none under the minimum, and each one carries its evidence and links', () => {
  assert.equal(findings([], [analysed(game({ daysAgo: 1 }), ['best'])]), null);
  const list = Array.from({ length: 16 }, (_, i) => analysed(game({ daysAgo: i + 1, color: i % 2 ? 'b' : 'w', result: i % 2 ? 'loss' : 'win' }), Array(50).fill('best'), Array(50).fill('mistake')));
  // misses for me only, every 10 moves
  for (const a of list) for (const m of a.analysis.moves) if (m.color === a.game.color && m.ply % 20 < 2) { m.missedTactic = true; m.uci = 'h2h3'; }
  const f = findings(list.map((a) => a.game), list)!;
  const tactics = f.find((x) => x.key === 'tactics')!;
  assert.equal(tactics.kind, 'weakness');
  assert.ok(tactics.spots!.length > 0 && tactics.spots!.every((s) => list.some((a) => a.game.id === s.gameId)));
  const colors = f.find((x) => x.key === 'colors')!;
  assert.match(colors.title, /Blancs/);
  assert.ok(colors.ids!.every((gid) => list.find((a) => a.game.id === gid)!.game.color === 'w'));
  assert.equal(f.find((x) => x.key === 'accuracy')!.kind, 'strength');
});

test('activity: every day counted, breaks and streaks found', () => {
  const gs = [0, 1, 2, 10, 10, 11].map((d) => game({ daysAgo: d }));
  const a = activity(gs, NOW - 14 * DAY, NOW);
  assert.ok(a.spanDays >= 14 && a.spanDays <= 16);
  assert.equal(a.days.reduce((s, d) => s + d.n, 0), 6);
  assert.equal(a.activeDays, 5);
  assert.equal(a.longestStreak, 3);
  assert.equal(a.longestBreak!.days, 7);
  assert.deepEqual(a.colors, { w: 6, b: 0 });
});

test('large histories stay fast', () => {
  const gs = Array.from({ length: 5000 }, (_, i) => game({ daysAgo: i / 5, rating: 1200 + (i % 50), ratingBefore: 1200, timeClass: i % 3 ? 'blitz' : 'rapid', color: i % 2 ? 'w' : 'b' }));
  const an = gs.slice(0, 800).map((g) => analysed(g, Array(30).fill('best')));
  const t = Date.now();
  const sel = select(gs, an, { period: 'all', cadence: 'all', color: 'all', now: NOW });
  ratingHistory(sel.games, 'blitz'); trends(sel, 'all'); profile(sel.analyzed); findings(sel.games, sel.analyzed); vsOpponents(sel.analyzed); activity(sel.games, sel.from!, sel.to);
  series(sel.analyzed, 'week', (l) => l.length);
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
});
