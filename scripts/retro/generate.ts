/**
 * Generates RetroChess puzzles and VERIFIES each one: the target comes from a real legal sequence, and the solver counts
 * every sequence that reaches it in exactly the given number of half-moves (exhaustive search, no sampling).
 * Puzzles whose search does not finish within the budget are discarded. Reproducible (fixed seed).
 * Usage: npx tsx scripts/retro/generate.ts > src/retro/puzzles.json
 */
import { START_FEN, legalMoves, makeMove, parseFen, toFen, toUci, type Move, type Position } from '../../src/chess/chess';
import { solve, type Puzzle } from '../../src/retro/retro';

function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const r = rng(Number(process.env.SEED ?? 2026));
const pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)];

/** A random game, biased towards moves that make a position interesting to rebuild. */
function walk(plies: number, flavour: 'plain' | 'capture' | 'castle' | 'tempo'): { moves: string[]; pos: Position } | null {
  let p = parseFen(START_FEN);
  const moves: string[] = [], back = new Map<string, number>();
  for (let i = 0; i < plies; i++) {
    const legal = legalMoves(p);
    if (!legal.length) return null;
    const weight = (m: Move) => {
      let w = 1;
      if (flavour === 'capture' && m.captured) w += 12;
      if (flavour === 'castle' && m.flag === 'castle') w += 40;
      if (flavour === 'tempo' && back.get(`${m.to}-${m.from}`) === i - 2) w += 20; // a piece going back where it came from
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

const LEVELS: { level: Puzzle['level']; plies: number[]; want: number; flavours: ('plain' | 'capture' | 'castle' | 'tempo')[]; maxSolutions: number }[] = [
  { level: 'facile', plies: [3, 4, 4, 5, 6], want: 14, flavours: ['plain', 'capture'], maxSolutions: 60 },
  { level: 'intermediaire', plies: [6, 7, 8, 9], want: 14, flavours: ['plain', 'capture', 'castle', 'tempo'], maxSolutions: 40 },
  { level: 'difficile', plies: [9, 10, 11, 12, 12], want: 12, flavours: ['capture', 'castle', 'tempo', 'capture'], maxSolutions: 300 },
];
const out: Puzzle[] = [];
const seen = new Set<string>();
for (const L of LEVELS) {
  let made = 0, tries = 0;
  while (made < L.want && tries < 4000) {
    tries++;
    const plies = pick(L.plies), w = walk(plies, pick(L.flavours));
    if (!w) continue;
    const target = toFen(w.pos).split(' ').slice(0, 4).join(' ') + ' 0 1';
    if (seen.has(target)) continue;
    const s = solve(target, plies, { nodes: L.level === 'difficile' ? 150_000 : 60_000 });
    if (L.level === 'difficile') process.stderr.write(`  essai ${tries} : ${plies} demi-coups, ${s.complete ? `${s.count} solution(s)` : 'recherche trop longue'}, ${s.nodes} nœuds\n`);
    if (!s.complete || s.count < 1 || s.count > L.maxSolutions) continue;
    // too easy for its level: reachable in two fewer half-moves too means the extra moves are only waiting moves
    // what makes it tricky: a capture, castling, a promotion, or lost tempi (the target can also be reached two
    // half-moves earlier, so some moves only wait — and waiting is not always easy with the pieces at hand)
    const features: string[] = [];
    let q = parseFen(START_FEN);
    for (const u of w.moves) { const m = legalMoves(q).find((x) => toUci(x) === u)!; if (m.captured) features.push('capture'); if (m.flag === 'castle') features.push('roque'); if (m.promotion) features.push('promotion'); q = makeMove(q, m); }
    if (plies > 2 && solve(target, plies - 2, { nodes: 60_000 }).count > 0) features.push('tempo');
    const unique = [...new Set(features)];
    if (L.level === 'difficile' && !unique.length) continue;
    seen.add(target);
    made++;
    out.push({ id: `${L.level[0]}${String(made).padStart(2, '0')}`, level: L.level, target, plies, solution: w.moves, solutions: s.count, themes: unique });
    process.stderr.write(`${L.level} ${made}: ${plies} demi-coups, ${s.count} solution(s), ${s.nodes} nœuds, ${unique.join(' ') || '-'}\n`);
  }
}
// within a level, the fewer the solutions (and the longer), the harder: sort so that the path goes up
const rank = { facile: 0, intermediaire: 1, difficile: 2 };
out.sort((a, b) => rank[a.level] - rank[b.level] || a.plies - b.plies || b.solutions - a.solutions);
const counters = { facile: 0, intermediaire: 0, difficile: 0 };
for (const p of out) p.id = `${p.level[0]}${String(++counters[p.level]).padStart(2, '0')}`;
console.log(JSON.stringify(out, null, 1));
