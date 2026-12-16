/** RetroChess as a game: stars, worlds that open, experience, daily streak, rush record, achievements. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
const G = await import('../src/retro/game');
const { record, readProgress } = await import('../src/retro/retro');

test('stars: 3 without help and fast, 2 without help, 1 with a hint or many undos', () => {
  const p = G.ALL[0];
  assert.equal(G.starsFor(p, { hints: 0, undos: 0, ms: 1000 }), 3);
  assert.equal(G.starsFor(p, { hints: 0, undos: 2, ms: G.par(p) + 1 }), 2);
  assert.equal(G.starsFor(p, { hints: 1, undos: 0, ms: 1000 }), 1);
  assert.equal(G.starsFor(p, { hints: 0, undos: 3, ms: 1000 }), 1);
});

test('six worlds, each with its own rule, all open from the start', () => {
  assert.equal(G.WORLDS.length, 6);
  assert.deepEqual(G.WORLDS.map((w) => w.rule), ['none', 'none', 'none', 'chrono', 'memory', 'nonet']);
  store.clear();
  const first = G.puzzlesOf(G.WORLDS[0]);
  assert.equal('unlocked' in G, false, 'no lock left');
  for (const p of first.slice(0, Math.ceil(0.6 * first.length))) record(p.id, (r) => ({ ...r, solved: true, stars: 3 }));
  assert.equal(G.totalStars(readProgress()), 3 * Math.ceil(0.6 * first.length));
  const xp = G.xpOf(readProgress()), r = G.rank(xp);
  assert.ok(xp > 0 && r.level >= 2 && r.progress >= 0 && r.progress < 1, JSON.stringify(r));
  // the chrono world gives 20 s per half-move
  const expert = G.ALL.find((p) => p.level === 'expert');
  if (expert) assert.equal(G.timeLimit(expert), expert.plies * 20_000);
  assert.equal(G.timeLimit(G.ALL[0]), null);
});

test('daily puzzle: the same for everyone on a day, and a streak that grows day after day', () => {
  store.clear();
  assert.equal(G.dailyPuzzle('2026-12-15').id, G.dailyPuzzle('2026-12-15').id);
  G.recordDaily('2026-12-13'); G.recordDaily('2026-12-14'); G.recordDaily('2026-12-14');
  assert.equal(G.readDaily().streak, 2, 'twice the same day counts once');
  G.recordDaily('2026-12-16');
  assert.equal(G.readDaily().streak, 1, 'a missed day restarts the streak');
  assert.equal(G.readDaily().best, 2);
  assert.equal(G.liveStreak(G.readDaily(), '2026-12-17'), 1);
  assert.equal(G.liveStreak(G.readDaily(), '2026-12-19'), 0);
});

test('rush keeps the record; achievements follow the progress', () => {
  store.clear();
  assert.equal(G.recordRush(4).record, true);
  assert.equal(G.recordRush(2).record, false);
  assert.equal(G.readRush().best, 4);
  assert.ok(G.rushPool().every((p) => p.plies <= 7));
  assert.equal(G.achievements(readProgress()).find((a) => a.key === 'first')!.done, false);
  record(G.ALL[0].id, (r) => ({ ...r, solved: true }));
  assert.equal(G.achievements(readProgress()).find((a) => a.key === 'first')!.done, true);
});

test('the school: real opening lines, traps and techniques, each verified', async () => {
  const { check } = await import('../src/retro/retro');
  const { LESSONS, findPuzzle, isLesson } = G;
  assert.ok(LESSONS.filter((l) => l.kind === 'ouverture').length >= 20, 'openings');
  assert.ok(LESSONS.filter((l) => l.kind === 'piege').length >= 5, 'traps');
  assert.ok(LESSONS.filter((l) => l.kind === 'technique').length >= 5, 'techniques');
  assert.equal(new Set([...G.ALL, ...LESSONS].map((p) => p.id)).size, G.ALL.length + LESSONS.length, 'ids unique across puzzles and lessons');
  for (const l of LESSONS) {
    assert.deepEqual(check(l, l.solution), { ok: true }, l.id);
    assert.equal(l.solution.length, l.san.split(' ').length, `${l.id}: one move per SAN move`);
    assert.ok(l.idea.length > 20 && l.tips.length >= 2, `${l.id}: something to learn`);
    assert.ok(isLesson(findPuzzle(l.id)!), l.id);
  }
  // the classic mates really end in mate
  const { parseFen, legalMoves, inCheck } = await import('../src/chess/chess');
  for (const id of ['pi-mat-du-sot', 'pi-mat-du-berger', 'pi-legal', 'pi-blackburne', 'pi-englund']) {
    const l = LESSONS.find((x) => x.id === id)!, p = parseFen(l.target);
    assert.equal(legalMoves(p).length, 0, `${id}: no legal move left`);
    assert.ok(inCheck(p), `${id}: checkmate, not stalemate`);
  }
  assert.equal(G.achievements(readProgress()).some((a) => a.key === 'open5'), true);
});
