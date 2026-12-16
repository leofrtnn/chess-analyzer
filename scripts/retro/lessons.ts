/**
 * Builds src/retro/lessons.json from lessons.source.ts: replays each line (every move must be legal), records the
 * target and the moves, and counts with the solver every sequence reaching the same position in as many half-moves.
 * Usage: npx tsx scripts/retro/lessons.ts
 */
import { writeFileSync } from 'node:fs';
import { START_FEN, fromSan, makeMove, parseFen, toFen, toUci } from '../../src/chess/chess';
import { check, solve } from '../../src/retro/retro';
import { LESSONS } from './lessons.source';

const out = LESSONS.map((l) => {
  let p = parseFen(START_FEN);
  const uci: string[] = [];
  for (const s of l.san.split(' ')) {
    const m = fromSan(p, s);
    if (!m) throw new Error(`${l.id}: illegal move ${s} after ${uci.join(' ')}`);
    uci.push(toUci(m)); p = makeMove(p, m);
  }
  const target = toFen(p).split(' ').slice(0, 4).join(' ') + ' 0 1', plies = uci.length;
  const s = solve(target, plies, { nodes: 3_000_000 });
  if (!check({ target, plies }, uci).ok) throw new Error(`${l.id}: own line rejected`);
  process.stderr.write(`${l.id}: ${plies} demi-coups, ${s.complete ? s.count : 'trop de'} chemin(s)\n`);
  return { ...l, level: 'ecole', target, plies, solution: uci, solutions: s.complete ? s.count : 0, themes: [] };
});
writeFileSync('src/retro/lessons.json', JSON.stringify(out, null, 1) + '\n');
