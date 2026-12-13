// Builds a large synthetic account (random legal games, made-up evaluations) to measure performance. Never shipped.
import { writeFileSync } from 'node:fs';
import { START_FEN, inCheck, legalMoves, makeMove, parseFen, toSan, toUci } from '../../src/chess/chess';
import { buildMoves, positionsOf, terminal, type Evaluated } from '../../src/analysis/analyze';
import { parsePgn } from '../../src/chess/pgn';
import { fingerprint } from '../../src/library/pgnfile';

let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const openings = ['Sicilian-Defense', 'French-Defense', 'Italian-Game', 'Queens-Gambit-Declined', 'Caro-Kann-Defense', 'Scandinavian-Defense', 'London-System', 'Kings-Indian-Defense'];
const MONTHS = 6, PER_MONTH = 100, now = Math.floor(Date.now() / 1000);
const months: unknown[][] = [], results: unknown[] = [];
for (let m = 0; m < MONTHS; m++) {
  const list: unknown[] = [];
  for (let k = 0; k < PER_MONTH; k++) {
    const i = m * PER_MONTH + k, plies = 30 + Math.floor(rnd() * 60);
    let p = parseFen(START_FEN);
    const sans: string[] = [];
    for (let n = 0; n < plies; n++) {
      const legal = legalMoves(p);
      if (!legal.length) break;
      const mv = legal[Math.floor(rnd() * legal.length)];
      sans.push((n % 2 === 0 ? `${n / 2 + 1}. ` : '') + toSan(p, mv) + ` {[%clk 0:02:${String(59 - (n % 60)).padStart(2, '0')}]}`);
      p = makeMove(p, mv);
    }
    const meWhite = i % 2 === 0, r = rnd(), res = r < 0.48 ? '1-0' : r < 0.92 ? '0-1' : '1/2-1/2';
    const pgn = `[White "${meWhite ? 'tester' : 'rival' + i}"]\n[Black "${meWhite ? 'rival' + i : 'tester'}"]\n[Result "${res}"]\n\n${sans.join(' ')} ${res}`;
    const codes = res === '1/2-1/2' ? ['agreed', 'agreed'] : res === '1-0' ? ['win', 'resigned'] : ['resigned', 'win'];
    list.push({ url: `https://www.chess.com/game/live/${i}`, pgn, time_control: '180', time_class: i % 5 ? 'blitz' : 'rapid', end_time: now - i * 25000, rated: true, rules: 'chess',
      eco: 'https://www.chess.com/openings/' + openings[i % openings.length],
      white: { username: meWhite ? 'tester' : 'rival' + i, rating: 1100 + Math.floor(rnd() * 200), result: codes[0] }, black: { username: meWhite ? 'rival' + i : 'tester', rating: 1100 + Math.floor(rnd() * 200), result: codes[1] } });
    if (i < 400) {
      const game = parsePgn(pgn, '180');
      let cp = 20;
      const evals: Evaluated[] = positionsOf(game).map((fen) => {
        cp = Math.max(-900, Math.min(900, cp + Math.floor((rnd() - 0.5) * 160)));
        const legal = legalMoves(parseFen(fen));
        if (!legal.length) return terminal(fen)!;
        const uci = toUci(legal[0]);
        return { scores: [inCheck(parseFen(fen)) ? { cp } : { cp }, { cp: cp - 30 }], result: { best: uci, lines: [{ cp, depth: 14, pv: [uci] }] } };
      });
      results.push({ fp: fingerprint(pgn), analysis: { version: 1, engine: 'Synthetic', depth: 'standard', stage: 'final', date: Date.now(), moves: buildMoves(game, evals), total: game.moves.length } });
    }
  }
  months.push(list);
}
writeFileSync('/tmp/perf-fixtures.json', JSON.stringify({ months, results }));
console.log('games', MONTHS * PER_MONTH, 'analyses', results.length);
