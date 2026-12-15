/**
 * Fair Play: every player below is SYNTHETIC (random numbers generated in this file), used only to test the method.
 * The aim is mostly to check that ordinary players are NOT flagged.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnalyzedMove } from '../src/analysis/analyze';
import type { Game } from '../src/api/chesscom';
import { fairPlay, informative, normInv, poissonTail, wilson, zProportions } from '../src/stats/fairplay';
import type { Analyzed } from '../src/stats/stats';

// small deterministic generator, so that tests never flicker
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
interface Side { top1: number; complexTop1?: number; cp?: number; spentComplex?: number }
interface Opt { n?: number; moves?: number; player: Side; opp?: Side; rating?: number; oppRating?: number; timeClass?: string; depth?: 'fast' | 'standard'; engine?: string; stage?: 'final' | 'quick'; clocks?: boolean; decided?: boolean; seed?: number; start?: number; gapless?: boolean }
const NOW = Date.UTC(2026, 11, 14) / 1000;
let gid = 0;
function games(o: Opt): Analyzed[] {
  const r = rng(o.seed ?? 1), out: Analyzed[] = [];
  for (let g = 0; g < (o.n ?? 60); g++) {
    const color = g % 2 ? 'b' : 'w';
    const game: Game = { id: `g${gid++}`, url: '', pgn: '', timeControl: '180', timeClass: (o.timeClass ?? 'blitz') as Game['timeClass'], endTime: (o.start ?? NOW - 400 * 86400) + g * 3600, rated: true, color, opponent: 'opp', opponentRating: o.oppRating ?? 1500, rating: o.rating ?? 1500, result: 'win', termination: '', opening: 'x' } as Game;
    const moves: AnalyzedMove[] = [];
    for (let ply = 1; ply <= (o.moves ?? 70); ply++) {
      const c = ply % 2 ? 'w' : 'b', side = c === color ? o.player : (o.opp ?? { top1: 0.45 });
      const cx = r() < 0.25, p = cx ? (side.complexTop1 ?? side.top1 * 0.7) : side.top1, hit = r() < p;
      const cp = hit ? 0 : Math.round(-Math.log(1 - r()) * (side.cp ?? 60));
      const win = o.decided ? (c === 'w' ? 97 : 3) : 50;
      moves.push({ ply, color: c, san: 'a3', uci: hit ? 'a2a3' : 'b2b3', bestUci: 'a2a3', bestSan: 'a3', gap: o.gapless ? undefined : cx ? 20 : 5, category: hit ? 'best' : 'good', accuracy: hit ? 100 : 70, cpLoss: cp, phase: ply < 20 ? 'opening' : 'middlegame', winBefore: win, winAfter: win,
        spent: o.clocks ? (cx && hit ? (side.spentComplex ?? 8 + r() * 10) : 3 + r() * 6) : undefined, missedMate: false, missedTactic: false } as unknown as AnalyzedMove);
    }
    out.push({ game, analysis: { version: 1, engine: o.engine ?? 'sf16', depth: o.depth ?? 'standard', date: 0, stage: o.stage ?? 'final', moves } as Analyzed['analysis'] });
  }
  return out;
}
const levels = (f: ReturnType<typeof fairPlay>) => Object.fromEntries(f.signals.map((s) => [s.key, s.level]));

test('statistics helpers', () => {
  const w = wilson(50, 100);
  assert.ok(Math.abs(w.low! - 0.404) < 0.002 && Math.abs(w.high! - 0.596) < 0.002);
  assert.equal(zProportions(0, 0, 1, 1), null);
  assert.ok(Math.abs(normInv(0.975) - 1.96) < 1e-3);
  assert.ok(Math.abs(poissonTail(1, 1) - (1 - Math.exp(-1))) < 1e-9);
  assert.equal(poissonTail(0, 3), 1);
});

test('opening moves and decided positions are not informative', () => {
  const base = { ply: 30, color: 'w', gap: 10, winBefore: 50 } as AnalyzedMove;
  assert.equal(informative(base), true);
  assert.equal(informative({ ...base, ply: 12 }), false);
  assert.equal(informative({ ...base, winBefore: 95 }), false);
  assert.equal(informative({ ...base, color: 'b', winBefore: 95 }), false, 'losing side: 5 % for black');
  assert.equal(informative({ ...base, gap: undefined }), false);
});

test('ordinary players are not flagged, at any level (beginner, intermediate, expert)', () => {
  for (const [top1, seed] of [[0.3, 2], [0.45, 3], [0.62, 4]] as const) {
    const f = fairPlay(games({ n: 80, player: { top1 }, opp: { top1 }, seed }));
    assert.ok(f.status === 'normal' || f.status === 'faible', `level ${top1}: ${f.status} ${JSON.stringify(levels(f))}`);
    assert.ok(!f.signals.some((s) => s.level === 'marqué'));
  }
});

test('many seeds of an ordinary player: deviations stay rare and never call for a human review', () => {
  let flagged = 0;
  for (let seed = 10; seed < 40; seed++) {
    const f = fairPlay(games({ n: 60, player: { top1: 0.5 }, opp: { top1: 0.5 }, seed, clocks: true, timeClass: seed % 2 ? 'blitz' : 'rapid' }));
    if (f.status === 'examiner' || f.status === 'fort') flagged++;
  }
  assert.equal(flagged, 0);
});

test('a very regular player (same quality every game) is not flagged', () => {
  const f = fairPlay(games({ n: 80, player: { top1: 0.55, cp: 20 }, opp: { top1: 0.55, cp: 20 }, seed: 5 }));
  assert.ok(['normal', 'faible'].includes(f.status), f.status);
});

test('few games or short games: data insufficient, not normal and not suspicious', () => {
  assert.equal(fairPlay(games({ n: 4, player: { top1: 0.9 }, seed: 6 })).status, 'insuffisant');
  assert.equal(fairPlay(games({ n: 25, moves: 24, player: { top1: 0.5 }, seed: 7 })).status, 'insuffisant', 'only 4 moves each past the opening');
  assert.equal(fairPlay([]).status, 'insuffisant');
});

test('an opponent who blunders everything: decided positions are excluded, nothing is computed', () => {
  const f = fairPlay(games({ n: 80, player: { top1: 0.95 }, decided: true, seed: 8 }));
  assert.equal(f.status, 'insuffisant');
  assert.equal(f.data.informative, 0);
});

test('an opening specialist: perfect opening moves do not count', () => {
  const list = games({ n: 80, player: { top1: 0.5 }, opp: { top1: 0.5 }, seed: 9 });
  for (const a of list) for (const m of a.analysis.moves) if (m.ply <= 16 && m.color === a.game.color) { m.uci = m.bestUci; m.cpLoss = 0; }
  assert.ok(['normal', 'faible'].includes(fairPlay(list).status));
});

test('few complex positions: the complex signal says insufficient', () => {
  const list = games({ n: 10, moves: 40, player: { top1: 0.5 }, seed: 11 });
  assert.equal(levels(fairPlay(list)).complex, 'insuffisant');
});

test('missing data: no clocks, no gaps', () => {
  const noClock = fairPlay(games({ n: 80, player: { top1: 0.5 }, opp: { top1: 0.5 }, seed: 12 }));
  assert.equal(levels(noClock).time, 'insuffisant');
  const noGap = fairPlay(games({ n: 80, player: { top1: 0.5 }, gapless: true, seed: 13 }));
  assert.equal(noGap.status, 'insuffisant', 'analyses without second best move (old analyses) cannot be used');
});

test('rating differences: opponents far from the player are not a baseline', () => {
  const f = fairPlay(games({ n: 80, player: { top1: 0.62 }, opp: { top1: 0.35 }, rating: 2200, oppRating: 1500, seed: 14 }));
  assert.equal(f.status, 'insuffisant', 'a 2200 against 1500 opponents says nothing');
  assert.equal(f.data.excludedRating, 80);
  assert.equal(f.data.baselineMoves, 0);
});

test('different engines and depths are never mixed', () => {
  const a = games({ n: 50, player: { top1: 0.5 }, depth: 'standard', seed: 15 });
  const b = games({ n: 20, player: { top1: 0.95 }, depth: 'fast', seed: 16 });
  const c = games({ n: 10, player: { top1: 0.95 }, stage: 'quick', seed: 17 });
  const f = fairPlay([...a, ...b, ...c]);
  assert.equal(f.data.method, 'sf16|standard|3');
  assert.deepEqual(f.data.dropped, { provisional: 10, shallow: 0, otherMethod: 20 });
  assert.equal(f.data.used, 50);
});

test('progress over time alone is an isolated deviation, not a call for review', () => {
  const early = games({ n: 60, player: { top1: 0.4 }, opp: { top1: 0.48 }, seed: 18 });
  const late = games({ n: 30, player: { top1: 0.58 }, opp: { top1: 0.48 }, seed: 19, start: NOW - 100 * 86400 });
  const f = fairPlay([...early, ...late]);
  assert.notEqual(levels(f).evolution, 'normal');
  assert.ok(f.status !== 'examiner' && f.status !== 'fort', f.status);
});

test('better in bullet than in rapid is reported as unusual, with its alternatives', () => {
  const f = fairPlay([...games({ n: 40, player: { top1: 0.62 }, opp: { top1: 0.5 }, timeClass: 'bullet', seed: 20 }), ...games({ n: 40, player: { top1: 0.42 }, opp: { top1: 0.5 }, timeClass: 'rapid', seed: 21 })]);
  const s = f.signals.find((x) => x.key === 'cadence')!;
  assert.ok(s.level === 'écart' || s.level === 'marqué', s.level);
  assert.ok(s.alternatives.length >= 2);
});

test('SYNTHETIC engine-like player: several converging deviations, human review, never a verdict', () => {
  const f = fairPlay(games({ n: 80, player: { top1: 0.9, complexTop1: 0.9, cp: 8, spentComplex: 1 }, opp: { top1: 0.48 }, clocks: true, seed: 22 }));
  assert.ok(f.status === 'examiner' || f.status === 'fort', f.status);
  assert.equal(levels(f).match, 'marqué');
  assert.equal(levels(f).time, 'marqué');
  const text = JSON.stringify(f).toLowerCase();
  for (const word of ['tricheur', 'triche détectée', 'probabilité', 'cheat']) assert.ok(!text.includes(word), word);
  assert.ok(f.signals.every((s) => s.method && s.uncertainty));
  assert.ok(f.signals.find((s) => s.key === 'time')!.spots.length > 0, 'positions concerned are listed');
});

test('the rating-level signal stays insufficient until references are validated', () => {
  const f = fairPlay(games({ n: 60, player: { top1: 0.5 }, seed: 23 }));
  assert.equal(levels(f).level, 'insuffisant');
});

import { bootstrap, clusterRatio, designEffect, zClusters } from '../src/stats/fairplay';
import { player } from '../scripts/fairplay/sim';

test('cluster statistics: games are the units', () => {
  // two games identical inside, opposite between: the robust variance sees it, the naive one does not
  const cs = [{ k: 10, n: 10 }, { k: 0, n: 10 }, { k: 10, n: 10 }, { k: 0, n: 10 }];
  const r = clusterRatio(cs);
  assert.equal(r.value, 0.5);
  assert.ok(designEffect(cs)! > 5, 'moves of a game are all alike: a game counts as about one observation');
  const ci = bootstrap(cs, 2000)!;
  assert.ok(ci[0] <= 0.25 && ci[1] >= 0.75, 'interval by whole games is wide');
  assert.equal(zClusters([{ k: 1, n: 2 }], [{ k: 1, n: 2 }]), null, 'one game: no variance');
  assert.deepEqual(bootstrap(cs, 500), bootstrap(cs, 500), 'reproducible');
});

test('analyses that did not reach their depth are left out', () => {
  const list = games({ n: 50, player: { top1: 0.5 }, seed: 30 });
  for (const a of list.slice(0, 10)) (a.analysis as { reached?: number }).reached = 9; // labelled standard (14), stopped at 9
  const f = fairPlay(list);
  assert.equal(f.data.dropped.shallow, 10);
  assert.equal(f.data.used, 40);
});

test('simulations (synthetic): few false alarms for ordinary players, controlled anomalies are seen', () => {
  const run = (sc: Parameters<typeof player>[0], n: number, seed: number) => {
    let flagged = 0;
    for (let k = 0; k < n; k++) { const s = fairPlay(player(sc, seed + k), { resamples: 0 }).status; if (s === 'examiner' || s === 'fort') flagged++; }
    return flagged / n;
  };
  for (const [sc, seed] of [[{ rating: 800 }, 100], [{ rating: 1500, sigmaGame: 0.9 }, 200], [{ rating: 2200, sigmaGame: 0 }, 300], [{ progress: 300 }, 400], [{ missingGap: 0.3, otherDepth: 0.3, provisional: 0.2 }, 500]] as const)
    assert.ok(run(sc, 60, seed) <= 0.05, JSON.stringify(sc));
  assert.ok(run({ assistedMoves: 0.25, clocks: true }, 30, 600) >= 0.9);
  // a player decided fast and an underrated player both stand out: that is why every signal lists ordinary explanations
  const f = fairPlay(player({ strength: 1900, rating: 1500 }, 700), { resamples: 0 });
  assert.ok(f.signals.find((s) => s.key === 'cpl')!.alternatives.some((a) => /classement/.test(a)));
});

test('a game decided fast is not dropped: the decided signal looks at what exclusion hides', () => {
  const f = fairPlay(player({ assistedGames: 0.5, clocks: true }, 800), { resamples: 0 });
  assert.notEqual(f.signals.find((s) => s.key === 'decided')!.level, 'normal');
  assert.notEqual(f.signals.find((s) => s.key === 'decided')!.level, 'insuffisant');
});
