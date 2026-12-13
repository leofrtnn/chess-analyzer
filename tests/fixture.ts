/** A real short game with a stand-in engine, shared by the conversation tests and the measure. */
import { buildMoves, type Evaluated } from '../src/analysis/analyze';
import { parseFen, legalMoves, toUci, toFen, fromSan, fromUci, makeMove, START_FEN } from '../src/chess/chess';
import { compute, type Turn } from '../src/neuille/offline';
import type { Views } from '../src/neuille/bus';
import type { Game } from '../src/api/chesscom';

export const signal = new AbortController().signal;
// a short game: White (the player) allows the mate on move 2
const SANS = ['f3', 'e5', 'g4', 'Qh4#'];
let pos = parseFen(START_FEN);
export const moves = SANS.map((san) => { const fenBefore = toFen(pos), m = fromSan(pos, san)!; pos = makeMove(pos, m); return { san, uci: toUci(m), from: m.from, to: m.to, fenBefore, fenAfter: toFen(pos) }; });
const line = (cp: number | undefined, mate: number | undefined, uci: string) => ({ cp, mate, pv: [uci] });
const best = ['e2e4', 'e7e5', 'b1c3', 'd8h4'];
const evals: Evaluated[] = [
  { scores: [{ cp: 30 }, { cp: 20 }], result: { lines: [line(30, undefined, 'e2e4'), line(20, undefined, 'd2d4')] } as any },
  { scores: [{ cp: -40 }], result: { lines: [line(40, undefined, best[1])] } as any },
  { scores: [{ cp: -50 }], result: { lines: [line(-50, undefined, best[2])] } as any },
  { scores: [{ mate: -1 }], result: { lines: [line(undefined, 1, best[3])] } as any },
  { scores: [{ winner: 'b' }] },
];
const game = (i: number, color: 'w' | 'b', result: Game['result'], opening: string): Game => ({ id: `g${i}`, url: '', pgn: '', timeControl: '180', timeClass: 'blitz', endTime: Math.floor(Date.now() / 1000) - i * 3600, rated: true, color, opponent: `rival${i}`, opponentRating: 1210, rating: 1200, result, termination: '', opening });
export const games = [game(0, 'w', 'loss', 'Barnes Opening'), ...Array.from({ length: 8 }, (_, i) => game(i + 1, i % 2 ? 'w' : 'b', i % 3 ? 'loss' : 'win', i % 2 ? 'Italian Game' : 'Sicilian Defense'))];
export const analyzed = [{ game: games[0], analysis: { version: 1 as const, engine: 'test', depth: 'fast' as const, date: 0, moves: buildMoves({ headers: {}, moves }, evals) } }];
export const search = async (fen: string) => { const m = legalMoves(parseFen(fen))[0]; return { lines: [{ cp: 10, pv: m ? [toUci(m)] : [] }], depth: 10, engine: 'test' } as any; };
const review = (ply: number) => ({ game: games[0], moves: analyzed[0].analysis.moves, ply, fen: ply ? moves[ply - 1].fenAfter : START_FEN, drawings: [] });
export const views = (ply = 3): Views => ({ app: { page: 'review', username: 'tester', games, analyzed, search }, review: review(ply) });

