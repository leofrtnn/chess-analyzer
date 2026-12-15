/**
 * Harder RetroChess worlds (expert, maître, légende): longer sequences with few solutions, each VERIFIED like the
 * others (the solution is replayed and every sequence reaching the target is counted exhaustively; a puzzle whose count
 * does not finish within the budget is dropped). Appends to src/retro/puzzles.json. Reproducible (fixed seed).
 * Usage: npx tsx scripts/retro/hard.ts [minutes]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { START_FEN, legalMoves, makeMove, parseFen, toFen, toUci, type Move, type Position } from '../../src/chess/chess';
import { check, solve, type Puzzle } from '../../src/retro/retro';

function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const r = rng(Number(process.env.SEED ?? 4242));
const pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)];
const until = Date.now() + Number(process.argv[2] ?? 20) * 60_000;
type Flavour = 'capture' | 'castle' | 'tempo' | 'trade' | 'knight';

function walk(plies: number, flavour: Flavour): { moves: string[]; pos: Position } | null {
  let p = parseFen(START_FEN);
  const moves: string[] = [], back = new Map<string, number>();
  for (let i = 0; i < plies; i++) {
    const legal = legalMoves(p);
    if (!legal.length) return null;
    const weight = (m: Move) => {
      let w = 1;
      if ((flavour === 'capture' || flavour === 'trade') && m.captured) w += flavour === 'trade' ? 25 : 10;
      if (flavour === 'castle' && m.flag === 'castle') w += 50;
      if (flavour === 'tempo' && back.get(`${m.to}-${m.from}`) === i - 2) w += 15;
      if (flavour === 'knight' && m.piece.toLowerCase() === 'n') w += 4;
      if (m.piece.toLowerCase() === 'k' && m.flag !== 'castle') w *= 0.3;
      return w;
    };
    const total = legal.reduce((s, m) => s + weight(m), 0);
    let x = r() * total, m = legal[0];
    for (const c of legal) { x -= weight(c); if (x <= 0) { m = c; break; } }
    back.set(`${m.from}-${m.to}`, i);
    moves.push(toUci(m)); p = makeMove(p, m);
  }
  return { moves, pos: p };
}

const WORLDS: { level: Puzzle['level']; plies: number[]; want: number; maxSolutions: number; budget: number }[] = [
  // long rebuilds: the difficulty comes from the length, the rule of the world (chrono, memory, no safety net) and the
  // themes; the number of move orders can be large, it is still counted exhaustively
  { level: 'expert', plies: [10, 11], want: 12, maxSolutions: 5_000_000, budget: 150_000 },
  { level: 'maitre', plies: [11, 12], want: 12, maxSolutions: 5_000_000, budget: 200_000 },
  { level: 'legende', plies: [12, 13], want: 10, maxSolutions: 5_000_000, budget: 250_000 },
];
const file = 'src/retro/puzzles.json';
const all = JSON.parse(readFileSync(file, 'utf8')) as Puzzle[];
const seen = new Set(all.map((p) => p.target));
const made: Record<string, number> = {};
for (const w of WORLDS) made[w.level] = all.filter((p) => p.level === w.level).length;
let tries = 0;
while (Date.now() < until && WORLDS.some((w) => made[w.level] < w.want)) {
  const L = WORLDS.find((w) => made[w.level] < w.want && r() < 0.6) ?? WORLDS.find((w) => made[w.level] < w.want)!;
  tries++;
  const plies = pick(L.plies), wk = walk(plies, pick<Flavour>(['capture', 'trade', 'castle', 'tempo', 'knight', 'capture']));
  if (!wk) continue;
  const target = toFen(wk.pos).split(' ').slice(0, 4).join(' ') + ' 0 1';
  if (seen.has(target)) continue;
  const s = solve(target, plies, { nodes: L.budget });
  if (!s.complete || s.count < 1 || s.count > L.maxSolutions || !check({ target, plies }, wk.moves).ok) { if (tries % 25 === 0) process.stderr.write(`  ${tries} essais (${L.level} : ${s.complete ? s.count + ' solutions' : 'trop long'})\n`); continue; }
  const features: string[] = [];
  let q = parseFen(START_FEN);
  for (const u of wk.moves) { const m = legalMoves(q).find((x) => toUci(x) === u)!; if (m.captured) features.push('capture'); if (m.flag === 'castle') features.push('roque'); if (m.promotion) features.push('promotion'); q = makeMove(q, m); }
  if (solve(target, plies - 2, { nodes: 80_000 }).count > 0) features.push('tempo');
  if (!features.length) continue;
  seen.add(target);
  made[L.level]++;
  all.push({ id: `${L.level[0]}${String(made[L.level]).padStart(2, '0')}`, level: L.level, target, plies, solution: wk.moves, solutions: s.count, themes: [...new Set(features)] });
  writeFileSync(file, JSON.stringify(all, null, 1) + '\n');
  process.stderr.write(`${L.level} ${made[L.level]} (essai ${tries}) : ${plies} demi-coups, ${s.count} solution(s), ${s.nodes} nœuds\n`);
}
process.stderr.write(`fini : ${JSON.stringify(made)} en ${tries} essais\n`);
