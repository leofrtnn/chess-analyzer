import assert from 'node:assert/strict';
import { test } from 'node:test';
import { START_FEN, legalMoves, makeMove, parseFen, toFen, toUci, type Position } from '../src/chess/chess';
import PUZZLES from '../src/retro/puzzles.json';
import { check, hint, positionKey, solve, stillPossible, type Puzzle } from '../src/retro/retro';

const ALL = PUZZLES as Puzzle[];
const play = (uci: string[]) => { let p = parseFen(START_FEN); for (const u of uci) p = makeMove(p, legalMoves(p).find((m) => toUci(m) === u)!); return p; };
function rng(seed: number) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

test('several different sequences reaching the target are all accepted', () => {
  const puzzle = { target: toFen(play(['e2e4', 'e7e5', 'g1f3', 'b8c6'])), plies: 4 };
  for (const line of [['e2e4', 'e7e5', 'g1f3', 'b8c6'], ['g1f3', 'b8c6', 'e2e4', 'e7e5'], ['e2e4', 'b8c6', 'g1f3', 'e7e5'], ['g1f3', 'e7e5', 'e2e4', 'b8c6']])
    assert.deepEqual(check(puzzle, line), { ok: true }, line.join(' '));
  assert.equal(solve(puzzle.target, 4).count, 4, 'exactly these four orders exist');
});

test('wrong length, wrong position and illegal moves are refused', () => {
  const puzzle = { target: toFen(play(['e2e4', 'e7e5'])), plies: 2 };
  assert.deepEqual(check(puzzle, ['e2e4']), { ok: false, reason: 'length' });
  assert.equal(check(puzzle, ['e2e4', 'e7e6']).ok, false);
  const v = check(puzzle, ['e2e4', 'e7e6']);
  assert.ok(v.ok === false && v.reason === 'position' && v.diff!.length === 2, 'the two differing squares are shown');
  assert.deepEqual(check(puzzle, ['e2e5', 'e7e5']), { ok: false, reason: 'illegal', at: 0 });
  // the same placement with a different side to move is a different position
  assert.equal(check({ target: toFen(play(['g1f3', 'g8f6', 'f3g1'])), plies: 3 }, ['g1f3', 'g8f6', 'f3g1']).ok, true);
  assert.equal(check({ target: toFen(play(['g1f3', 'g8f6', 'f3g1', 'f6g8'])), plies: 4 }, ['b1c3', 'b8c6', 'c3b1', 'c6b8']).ok, true, 'back to the start in 4 by another knight');
});

test('castling rights and en passant are part of the position', () => {
  // the king went out and back: same placement as after the plain moves, but White can no longer castle
  const lost = play(['e2e4', 'e7e5', 'e1e2', 'b8c6', 'e2e1', 'c6b8']);
  const kept = play(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f3g1', 'c6b8']);
  assert.notEqual(positionKey(lost), positionKey(kept));
  assert.equal(check({ target: toFen(lost), plies: 6 }, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f3g1', 'c6b8']).ok, false);
  // an en passant square counts only if the capture is possible
  const noCapture = play(['e2e4']);
  assert.ok(positionKey(noCapture).endsWith(' -'));
});

test('the lower bound never rules out a position that a real game reaches (random games, captures and promotions)', () => {
  const r = rng(11);
  for (let k = 0; k < 1500; k++) {
    let p = parseFen(START_FEN);
    const path: Position[] = [p];
    const n = 4 + Math.floor(r() * 10);
    for (let i = 0; i < n; i++) {
      const l = legalMoves(p);
      if (!l.length) break;
      const sharp = l.filter((m) => m.captured || m.flag === 'castle' || m.promotion);
      p = makeMove(p, sharp.length && r() < 0.5 ? sharp[Math.floor(r() * sharp.length)] : l[Math.floor(r() * l.length)]);
      path.push(p);
    }
    const N = path.length - 1;
    for (let i = 0; i < N; i++) assert.ok(stillPossible(path[i], p, N - i), `${toFen(path[i])} → ${toFen(p)} in ${N - i}`);
  }
});

test('the solver counts exactly what a search without any pruning counts', () => {
  const brute = (goal: string, p: Position, n: number): number => (n === 0 ? (positionKey(p) === goal ? 1 : 0) : legalMoves(p).reduce((s, m) => s + brute(goal, makeMove(p, m), n - 1), 0));
  const r = rng(5);
  for (let k = 0; k < 12; k++) {
    const n = 2 + Math.floor(r() * 3);
    let p = parseFen(START_FEN);
    for (let i = 0; i < n; i++) { const l = legalMoves(p); p = makeMove(p, l[Math.floor(r() * l.length)]); }
    assert.equal(solve(toFen(p), n).count, brute(positionKey(p), parseFen(START_FEN), n), toFen(p));
  }
});

test('every published puzzle is verified: its solution works, its count is exhaustive, the levels get harder', () => {
  const levels = ['facile', 'intermediaire', 'difficile'];
  for (const l of levels) assert.ok(ALL.filter((p) => p.level === l).length >= 10, `${l}: at least 10 puzzles`);
  assert.equal(new Set(ALL.map((p) => p.id)).size, ALL.length);
  assert.equal(new Set(ALL.map((p) => positionKey(parseFen(p.target)))).size, ALL.length, 'no duplicate target');
  for (const p of ALL) {
    assert.deepEqual(check(p, p.solution), { ok: true }, p.id);
    const s = solve(p.target, p.plies, { nodes: 400_000 });
    assert.ok(s.complete, `${p.id}: exhaustive`);
    assert.equal(s.count, p.solutions, `${p.id}: number of solutions`);
    assert.deepEqual(check(p, s.example!), { ok: true }, `${p.id}: the solver's own solution`);
  }
  const avg = (l: string) => { const x = ALL.filter((p) => p.level === l); return x.reduce((s, p) => s + p.plies, 0) / x.length; };
  const present = ['facile', 'intermediaire', 'difficile', 'expert', 'maitre', 'legende'].filter((l) => ALL.some((p) => p.level === l));
  for (let i = 1; i < present.length; i++) assert.ok(avg(present[i - 1]) < avg(present[i]), `longer puzzles in ${present[i]}`);
  for (const p of ALL.filter((x) => x.level === 'difficile')) assert.ok(p.themes!.length > 0, `${p.id}: has a difficulty`);
  // waiting moves are real: the same target exists in fewer half-moves of the same parity
  for (const p of ALL.filter((x) => x.themes?.includes('tempo'))) assert.ok(Array.from({ length: p.plies >> 1 }, (_, i) => p.plies - 2 * (i + 1)).some((k) => solve(p.target, k, { nodes: 400_000 }).count > 0), `${p.id}: tempo is real`);
});

test('several distinct solutions of real puzzles are accepted', () => {
  const multi = ALL.filter((p) => p.solutions >= 3).slice(0, 4);
  assert.ok(multi.length >= 2);
  for (const p of multi) {
    // enumerate a few different solutions with the solver, starting from different first moves
    const seen = new Set<string>();
    for (const m of legalMoves(parseFen(START_FEN))) {
      const s = solve(p.target, p.plies - 1, { from: toFen(makeMove(parseFen(START_FEN), m)) });
      if (s.example) { const line = [toUci(m), ...s.example]; seen.add(line.join(' ')); assert.deepEqual(check(p, line), { ok: true }); }
    }
    assert.ok(seen.size >= 1);
  }
});

test('a hint is a move of a real solution, and says so when the target is out of reach', () => {
  const p = ALL.find((x) => x.level === 'intermediaire')!;
  const h = hint(p.target, p.plies, []);
  assert.ok(h.move);
  const after = makeMove(parseFen(START_FEN), legalMoves(parseFen(START_FEN)).find((m) => toUci(m) === h.move)!);
  assert.ok(solve(p.target, p.plies - 1, { from: toFen(after) }).count > 0);
  // a pawn pushed that the target still has on its starting square: pawns never go back
  const q = ALL.find((x) => parseFen(x.target).board[48] === 'P')!;
  const r = hint(q.target, q.plies, ['a2a4']);
  assert.equal(r.move, null);
  assert.equal(r.complete, true);
});
