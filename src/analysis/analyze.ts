import { VALUE, colorOf, exchangeGain, inCheck, legalMoves, lineToSan, makeMove, parseFen, typeOf, fromUci } from '../chess/chess';
import type { ParsedGame, PgnMove } from '../chess/pgn';
import type { Engine, SearchResult } from '../engine/stockfish';

export const CATEGORIES = ['brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Phase = 'opening' | 'middlegame' | 'endgame';
export const DEPTHS = { fast: { label: 'Fast', depth: 10, maxMs: 350 }, standard: { label: 'Standard', depth: 14, maxMs: 2000 }, deep: { label: 'Deep', depth: 18, maxMs: 6000 } };
export type DepthKey = keyof typeof DEPTHS;

/** Evaluation from White's point of view. */
export interface Score { cp?: number; mate?: number; winner?: 'w' | 'b'; }
export interface AnalyzedMove extends PgnMove {
  ply: number; color: 'w' | 'b'; before: Score; after: Score; winBefore: number; winAfter: number;
  cpLoss: number; accuracy: number; category: Category; phase: Phase;
  bestUci: string; bestSan: string; pv: string[]; altSan?: string; altPv: string[]; replyPv?: string[];
  missedMate: boolean; missedTactic: boolean;
  /** « Délicat » (!?): a sound move after which the opponent has only one good reply (see `isTricky`) */
  tricky?: boolean;
  /** Win-chance points between the best and second-best moves (absent in older analyses). */
  gap?: number;
}
/** 'partial': first pass still running. 'quick': first pass done (provisional). 'final': target depth reached. */
export type Stage = 'partial' | 'quick' | 'final';
/** reached: median depth Stockfish actually reached (the search is also capped in time, so a slow device may stop short). */
/**
 * Lines Stockfish gives per position: the best move and the second best (needed for "only move", the gap to the second
 * choice and the alternatives). A third line cost twice the time for an arrow on the board only.
 * Analyses made before this setting have no `multipv` and used 3 lines.
 */
export const MULTIPV = 2;
export interface Analysis { version: 1; engine: string; depth: DepthKey; date: number; moves: AnalyzedMove[]; stage?: Stage; total?: number; reached?: number; multipv?: number;
  /** received from the shared database and not yet re-checked on this device */
  received?: boolean; }
/** Median depth reached over the searched positions (mates and stalemates need no search). */
export function reachedDepth(evals: (Evaluated | undefined)[]): number | undefined {
  const d = evals.map((e) => e?.result?.lines[0]?.depth).filter((x): x is number => typeof x === 'number' && x > 0).sort((a, b) => a - b);
  return d.length ? d[Math.floor(d.length / 2)] : undefined;
}
/** Below this, an analysis did not reach the depth it is labelled with. */
export const shallow = (a: Analysis) => a.reached !== undefined && a.reached < DEPTHS[a.depth].depth - 2;
export const isProvisional = (a: Analysis) => a.stage === 'partial' || a.stage === 'quick';

/** White winning chances in percent (logistic model published by Lichess). */
export function winChance(s: Score): number {
  if (s.winner) return s.winner === 'w' ? 100 : 0;
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, s.cp ?? 0));
  return 100 / (1 + Math.exp(-0.00368208 * cp));
}
export const clampCp = (s: Score) =>
  s.winner ? (s.winner === 'w' ? 1000 : -1000) : s.mate !== undefined ? (s.mate > 0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, s.cp ?? 0));
export const moveAccuracy = (winLoss: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, winLoss)) - 3.1669));
export const formatScore = (s: Score) =>
  s.winner ? (s.winner === 'w' ? '1-0' : '0-1')
    : s.mate !== undefined ? `${s.mate > 0 ? '' : '-'}M${Math.abs(s.mate)}` : `${(s.cp ?? 0) > 0 ? '+' : ''}${((s.cp ?? 0) / 100).toFixed(2)}`;

export function phaseOf(fen: string, ply: number): Phase {
  const material = parseFen(fen).board.reduce((a, p) => (p && !'pk'.includes(typeOf(p)) ? a + VALUE[typeOf(p)] : a), 0);
  return material <= 26 ? 'endgame' : ply <= 20 ? 'opening' : 'middlegame';
}

/** True when the move leaves at least two points of material net to be taken. */
export function isSacrifice(fen: string, uci: string): boolean {
  const pos = parseFen(fen), m = fromUci(pos, uci);
  if (!m || typeOf(m.piece) === 'k' || inCheck(pos)) return false;
  const next = makeMove(pos, m);
  const won = m.captured ? VALUE[typeOf(m.captured)] : 0;
  const squares = next.board.map((p, i) => (p && colorOf(p) === pos.turn && !'pk'.includes(typeOf(p)) ? i : -1)).filter((i) => i >= 0);
  return squares.some((sq) => {
    const lost = exchangeGain(next, sq);
    // the hanging piece must be new: either the one just moved, or one the move stopped protecting
    const already = sq !== m.to && exchangeGain({ ...pos, turn: next.turn, ep: -1 }, sq) >= lost;
    return !already && lost - won >= 2;
  });
}

export interface Verdict { winBest: number; winPlayed: number; winSecond?: number; isBest: boolean; sacrifice: boolean; recapture: boolean; legalCount: number; }
/** All win values are from the mover's point of view. */
export function classify(v: Verdict): Category {
  const loss = Math.max(0, v.winBest - v.winPlayed);
  if (v.sacrifice && loss <= 2 && v.winPlayed >= 50 && (v.winSecond === undefined || v.winSecond < 90)) return 'brilliant';
  if (v.isBest && v.legalCount > 1 && !v.recapture && v.winSecond !== undefined && v.winBest - v.winSecond >= 15 && v.winPlayed >= 35) return 'great';
  if (v.isBest) return 'best';
  if (loss <= 2) return 'excellent';
  if (loss <= 5) return 'good';
  if (loss <= 10) return 'inaccuracy';
  if (loss <= 20) return 'mistake';
  return 'blunder';
}

/**
 * « Délicat » (!?), inspired by the « Tricky » label Chess.com added in December 2026 without publishing its definition.
 * NeuilleChess's own rule: the move costs little (at most 5 points of winning chances), the game is still open
 * (between 20 and 90 % for the mover), and afterwards the opponent has one good reply only: their best reply is worth
 * at least 20 points more than their second choice. Obvious replies do not count: fewer than 3 legal moves (a check
 * with one way out) or a best reply that captures (taking back a piece is no puzzle). The move keeps its own quality
 * for every statistic; « Délicat » is shown on top of it.
 */
export function isTricky(o: { loss: number; winPlayed: number; isTop: boolean; replyGap: number | undefined; replyLegal: number; replyCaptures: boolean }) {
  return !o.isTop && o.loss <= 5 && o.winPlayed >= 20 && o.winPlayed <= 90 && o.replyGap !== undefined && o.replyGap >= 20 && o.replyLegal >= 3 && !o.replyCaptures;
}

/** Marks the « Délicat » moves of a game from its analysed moves alone (works for analyses made before the label). */
export function withTricky(moves: AnalyzedMove[]): AnalyzedMove[] {
  return moves.map((m, i) => {
    const next = moves[i + 1], mine = (w: number) => (m.color === 'w' ? w : 100 - w);
    if (!next) return m.tricky ? { ...m, tricky: false } : m;
    const after = parseFen(next.fenBefore), reply = fromUci(after, next.bestUci);
    const tricky = isTricky({
      loss: Math.max(0, mine(m.winBefore) - mine(m.winAfter)), winPlayed: mine(m.winAfter), isTop: m.category === 'brilliant' || m.category === 'great',
      replyGap: next.gap, replyLegal: legalMoves(after).length, replyCaptures: !!reply?.captured,
    });
    return tricky === !!m.tricky ? m : { ...m, tricky };
  });
}

export interface Evaluated { scores: Score[]; result?: SearchResult; }

/** Positions that need no engine: mate and stalemate. */
export function terminal(fen: string): Evaluated | null {
  const pos = parseFen(fen);
  if (legalMoves(pos).length) return null;
  return { scores: [inCheck(pos) ? { winner: pos.turn === 'w' ? 'b' : 'w' } : { cp: 0 }] };
}
/** Converts an engine result (side to move's point of view) to White's point of view. */
export function toEvaluated(fen: string, result: SearchResult): Evaluated {
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
  const scores = result.lines.filter(Boolean).map((l): Score => (l.mate !== undefined ? { mate: l.mate * sign } : { cp: (l.cp ?? 0) * sign }));
  if (!scores.length) throw new Error('Stockfish returned no evaluation.');
  return { scores, result };
}
export const positionsOf = (game: ParsedGame) => (game.moves.length ? [game.moves[0].fenBefore, ...game.moves.map((m) => m.fenAfter)] : []);

/** Builds move reports for the leading moves whose two positions are both evaluated. */
export type MoveMemo = { a: Evaluated; b: Evaluated; move: AnalyzedMove }[];
export function buildMoves(game: ParsedGame, evals: (Evaluated | undefined)[], memo: MoveMemo = []): AnalyzedMove[] {
  let ready = 0;
  while (ready < game.moves.length && evals[ready] && evals[ready + 1]) ready++;
  return game.moves.slice(0, ready).map((m, i): AnalyzedMove => {
    const known = memo[i];
    if (known && known.a === evals[i] && known.b === evals[i + 1]) return known.move;
    const move = report(game, evals, m, i);
    memo[i] = { a: evals[i]!, b: evals[i + 1]!, move };
    return move;
  });
}

function report(game: ParsedGame, evals: (Evaluated | undefined)[], m: PgnMove, i: number): AnalyzedMove {
    const pos = parseFen(m.fenBefore), color = pos.turn, { scores, result } = evals[i]!;
    const pov = (s: Score) => (color === 'w' ? winChance(s) : 100 - winChance(s));
    const before = scores[0], after = evals[i + 1]!.scores[0];
    const lines = result?.lines ?? [];
    const bestUci = lines[0]?.pv[0] ?? result?.best ?? m.uci;
    const isBest = m.uci === bestUci;
    const winBest = pov(before);
    // Playing the engine's own choice never costs anything, even if the next search disagrees slightly.
    const winPlayed = isBest ? winBest : pov(after);
    const prev = game.moves[i - 1];
    const category = classify({
      winBest, winPlayed, winSecond: scores[1] ? pov(scores[1]) : undefined, isBest,
      sacrifice: isSacrifice(m.fenBefore, m.uci), recapture: !!prev && prev.san.includes('x') && prev.to === m.to,
      legalCount: legalMoves(pos).length,
    });
    const sign = color === 'w' ? 1 : -1;
    const mateFor = (s: Score) => s.mate !== undefined && s.mate * sign > 0;
    const loss = Math.max(0, winBest - winPlayed);
    const bestMove = fromUci(pos, bestUci);
    const alt = lines[1]; // the engine's second choice
    return {
      ...m, ply: i + 1, color, before, // when mate is involved the real evaluation is kept, so that the distance counts down
      after: isBest && !after.winner && before.mate === undefined && after.mate === undefined ? before : after,
      winBefore: winChance(before), winAfter: color === 'w' ? winPlayed : 100 - winPlayed,
      cpLoss: isBest ? 0 : Math.max(0, (clampCp(before) - clampCp(after)) * sign),
      accuracy: moveAccuracy(loss), category, phase: phaseOf(m.fenBefore, i + 1),
      bestUci, bestSan: lineToSan(m.fenBefore, [bestUci], 1)[0] ?? '—', pv: lineToSan(m.fenBefore, lines[0]?.pv ?? []),
      altSan: alt ? lineToSan(m.fenBefore, alt.pv, 1)[0] : undefined, altPv: alt ? lineToSan(m.fenBefore, alt.pv) : [],
      replyPv: lineToSan(m.fenAfter, evals[i + 1]!.result?.lines[0]?.pv ?? []),
      gap: scores[1] ? Math.max(0, winBest - pov(scores[1])) : undefined,
      missedMate: mateFor(before) && !mateFor(after) && after.winner !== color,
      missedTactic: !isBest && loss > 10 && !!bestMove && (!!bestMove.captured || /[+#]/.test(lineToSan(m.fenBefore, [bestUci], 1)[0] ?? '')),
    };
}

export async function analyzeGame(engine: Engine, game: ParsedGame, depth: DepthKey, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<Analysis> {
  if (!game.moves.length) throw new Error('This game has no moves to analyze.');
  const fens = positionsOf(game), evals: Evaluated[] = [];
  for (const fen of fens) {
    evals.push(terminal(fen) ?? toEvaluated(fen, await engine.search(fen, DEPTHS[depth].depth, DEPTHS[depth].maxMs, signal)));
    onProgress(evals.length, fens.length);
  }
  return { version: 1, engine: engine.name, depth, date: Date.now(), moves: buildMoves(game, evals), stage: 'final', total: game.moves.length, reached: reachedDepth(evals), multipv: MULTIPV };
}
