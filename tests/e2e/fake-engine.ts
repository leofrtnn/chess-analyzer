// TEST DOUBLE ONLY: answers UCI with a shallow material count. Never shipped. It reports the depth it was asked for
// and a current Stockfish major, so that the site treats its analyses as complete (see analysis/campaign.ts).
import { VALUE, inCheck, legalMoves, makeMove, parseFen, toUci, typeOf, colorOf, type Position } from '../../src/chess/chess';
const material = (p: Position) => p.board.reduce((s, x) => (x && typeOf(x) !== 'k' ? s + VALUE[typeOf(x)] * 100 * (colorOf(x) === p.turn ? 1 : -1) : s), 0);
let fen = '';
const post = (s: string) => (self as any).postMessage(s);
self.onmessage = (e) => {
  const c = String(e.data);
  if (c === 'uci') { post('id name Stockfish 19 (double de test)'); post('uciok'); }
  if (c === 'isready') post('readyok');
  if (c.startsWith('position fen ')) fen = c.slice(13);
  if (c.startsWith('go')) {
    const depth = Number(c.match(/depth (\d+)/)?.[1] ?? 2);
    const p = parseFen(fen);
    const ranked = legalMoves(p).map((m) => {
      const n = makeMove(p, m), replies = legalMoves(n);
      if (!replies.length) return { m, mate: inCheck(n) ? 1 : undefined, cp: 0 };
      return { m, mate: undefined, cp: -Math.max(...replies.map((r) => -material(makeMove(n, r)))) };
    }).sort((a, b) => (b.mate ?? 0) - (a.mate ?? 0) || b.cp - a.cp);
    ranked.slice(0, 2).forEach((r, i) => post(`info depth ${depth} multipv ${i + 1} score ${r.mate ? 'mate ' + r.mate : 'cp ' + r.cp} pv ${toUci(r.m)}`));
    post(`bestmove ${toUci(ranked[0].m)}`);
  }
};
