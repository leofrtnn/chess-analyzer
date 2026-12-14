/**
 * Hand-picked RetroChess puzzles (castling rights, waiting moves), verified like the generated ones: the solution is
 * replayed and every sequence reaching the target is counted exhaustively. Appended to src/retro/puzzles.json.
 * Usage: npx tsx scripts/retro/curated.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { START_FEN, legalMoves, makeMove, parseFen, toFen, toUci } from '../../src/chess/chess';
import { check, solve, type Puzzle } from '../../src/retro/retro';

const CURATED: { level: Puzzle['level']; title: string; solution: string[]; themes: string[] }[] = [
  { level: 'intermediaire', title: 'Un pion, mais les Noirs au trait', solution: ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'e2e4'], themes: ['tempo'] },
  { level: 'difficile', title: 'Les rois ont pris l’air', solution: ['e2e4', 'e7e5', 'e1e2', 'e8e7', 'e2e1', 'e7e8'], themes: ['droits'] },
  { level: 'difficile', title: 'Petit roque', solution: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1', 'g8f6'], themes: ['roque'] },
  { level: 'difficile', title: 'Le grand roque', solution: ['d2d4', 'd7d5', 'b1c3', 'b8c6', 'c1f4', 'c8f5', 'd1d2', 'd8d7', 'e1c1', 'e8c8'], themes: ['roque'] },
];
const file = 'src/retro/puzzles.json';
const all = (JSON.parse(readFileSync(file, 'utf8')) as Puzzle[]).filter((p) => !p.title);
for (const c of CURATED) {
  let p = parseFen(START_FEN);
  for (const u of c.solution) p = makeMove(p, legalMoves(p).find((m) => toUci(m) === u)!);
  const target = toFen(p).split(' ').slice(0, 4).join(' ') + ' 0 1', plies = c.solution.length;
  if (!check({ target, plies }, c.solution).ok) throw new Error(c.title);
  const s = solve(target, plies, { nodes: 2_000_000 });
  if (!s.complete) throw new Error(`${c.title}: search not complete`);
  const shorter = (n: number) => { for (let k = n - 2; k >= 0; k -= 2) if (solve(target, k).count) return true; return false; };
  if (c.themes.includes('tempo') && !shorter(plies)) throw new Error(`${c.title}: no tempo`);
  const n = all.filter((x) => x.level === c.level).length + 1;
  all.push({ id: `${c.level[0]}${String(n).padStart(2, '0')}`, level: c.level, target, plies, solution: c.solution, solutions: s.count, themes: c.themes, title: c.title });
  console.error(`${c.title}: ${plies} demi-coups, ${s.count} solution(s), ${s.nodes} nœuds`);
}
writeFileSync(file, JSON.stringify(all, null, 1) + '\n');
