// TEST DOUBLE ONLY: a deterministic engine that counts material, with an optional delay per search.
import { VALUE, inCheck, legalMoves, makeMove, parseFen, toUci, typeOf, colorOf, type Position } from '../src/chess/chess';
import type { Engine } from '../src/engine/stockfish';

const material = (p: Position) => p.board.reduce((s, x) => (x && typeOf(x) !== 'k' ? s + VALUE[typeOf(x)] * 100 * (colorOf(x) === p.turn ? 1 : -1) : s), 0);

export function fakeEngine(log: { fen: string; depth: number }[] = [], delay = 0): () => Promise<Engine> {
  return async () => {
    let finish: (() => void) | null = null;
    return {
      name: 'FakeEngine', quit() {}, stop() { finish?.(); },
      search: (fen, depth) => new Promise((resolve) => {
        log.push({ fen, depth });
        const p = parseFen(fen);
        const ranked = legalMoves(p).map((m) => {
          const n = makeMove(p, m);
          return { m, mate: !legalMoves(n).length && inCheck(n) ? 1 : undefined, cp: -material(n) };
        }).sort((a, b) => (b.mate ?? 0) - (a.mate ?? 0) || b.cp - a.cp);
        const done = () => { finish = null; clearTimeout(timer); resolve({ best: toUci(ranked[0].m), lines: ranked.slice(0, 2).map((r) => ({ ...(r.mate ? { mate: r.mate } : { cp: r.cp }), depth, pv: [toUci(r.m)] })) }); };
        const timer = setTimeout(done, delay);
        finish = done;
      }),
    };
  };
}
