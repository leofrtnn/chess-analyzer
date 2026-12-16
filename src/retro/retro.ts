/**
 * RetroChess: rebuild a target position from the initial position in an exact number of half-moves, playing both sides.
 * Any legal sequence that reaches the target in exactly that many half-moves is a solution.
 *
 * "Same position" follows the FIDE rule for repetition: same pieces on the same squares, same side to move, same
 * castling rights, same en passant possibility (an en passant square only counts when a capture there is legal).
 */
import { START_FEN, fromUci, legalMoves, makeMove, parseFen, squareName, toFen, toUci, type Position } from '../chess/chess';

export interface Puzzle {
  id: string; level: 'facile' | 'intermediaire' | 'difficile' | 'expert' | 'maitre' | 'legende' | 'ecole';
  /** target FEN (the counters are not compared) */
  target: string;
  /** exact number of half-moves */
  plies: number;
  /** one solution, in UCI, as found by the generator and checked again by the tests */
  solution: string[];
  /** number of distinct solutions (move sequences), counted exhaustively by the solver */
  solutions: number;
  /** what the solution needs: capture, roque (castling), promotion, tempo (some moves only wait) */
  themes?: string[];
  /** for hand-picked puzzles */
  title?: string;
}

/** Normalised position key: placement, side to move, castling rights, en passant only when it can actually be taken. */
export function positionKey(p: Position) {
  const [place, turn, castling] = toFen(p).split(' ');
  let ep = '-';
  if (p.ep >= 0 && legalMoves(p).some((m) => m.flag === 'ep')) ep = squareName(p.ep);
  return `${place} ${turn} ${castling} ${ep}`;
}
export const targetKey = (fen: string) => positionKey(parseFen(fen));

/** Squares that differ between two positions (for the end-of-attempt display). */
export function differences(a: Position, b: Position) {
  const out: number[] = [];
  for (let i = 0; i < 64; i++) if ((a.board[i] || '') !== (b.board[i] || '')) out.push(i);
  return out;
}

/**
 * Lower bound on the half-moves still needed, side by side. A move empties one square and fills one (castling: two
 * of each), pieces never come back from capture, pawns are never created, castling rights never come back.
 * Returns null when the target can no longer be reached at all.
 */
export function movesNeeded(p: Position, t: Position): { w: number; b: number } | null {
  return bound(t)(p);
}
const bounds = new WeakMap<Position, (p: Position) => { w: number; b: number } | null>();
/** The same bound, prepared once per target: it runs at every node of the search, so it is a single pass. */
function bound(t: Position) {
  const cached = bounds.get(t);
  if (cached) return cached;
  const tb = t.board;
  let tw = 0, tbk = 0, twp = 0, tbp = 0;
  for (const x of tb) if (x) { if (x < 'a') { tw++; if (x === 'P') twp++; } else { tbk++; if (x === 'p') tbp++; } }
  // target squares of each side, for the distance bound
  const goals = tb.map((x, i) => ({ x, i })).filter((g) => g.x);
  const f = (p: Position) => {
    for (const r of t.castling) if (!p.castling.includes(r)) return null;
    let w = 0, b = 0, wp = 0, bp = 0, arrW = 0, arrB = 0, leaveW = 0, leaveB = 0;
    const pb = p.board;
    for (let i = 0; i < 64; i++) {
      const a = pb[i], c = tb[i];
      if (a) { if (a < 'a') { w++; if (a === 'P') wp++; } else { b++; if (a === 'p') bp++; } }
      if (a === c) continue;
      if (c) { if (c < 'a') arrW++; else arrB++; }
      if (a) { if (a < 'a') leaveW++; else leaveB++; }
    }
    if (twp > wp || tbp > bp || tw > w || tbk > b) return null;
    const cw = /[KQ]/.test(p.castling), cb = /[kq]/.test(p.castling);
    // a piece may leave its square by being captured: that costs the other side, not this one
    const mw = Math.max(arrW, leaveW - Math.max(0, w - tw)), mb = Math.max(arrB, leaveB - Math.max(0, b - tbk));
    // each target square not yet holding its piece needs a piece of that kind to travel there: at least the shortest
    // distance from one of them (on an empty board). Kings and rooks are left out while castling is possible.
    let dw = 0, db = 0;
    for (const g of goals) {
      if (pb[g.i] === g.x) continue;
      const white = g.x < 'a', kind = g.x.toLowerCase();
      if ((kind === 'k' || kind === 'r') && (white ? cw : cb)) continue;
      let best = Infinity;
      const pawn = white ? 'P' : 'p', last = white ? g.i >> 3 === 0 : g.i >> 3 === 7;
      for (let j = 0; j < 64; j++) {
        if (pb[j] === g.x) { const d = distance(kind, j, g.i, white); if (d < best) best = d; }
        // a queen, rook, bishop or knight can also be a promoted pawn: the pawn walks to the last rank, then (if the
        // target is elsewhere) the new piece moves at least once more
        else if (pb[j] === pawn && kind !== 'k' && kind !== 'p') { const d = toLastRank(j, white) + (last ? 0 : 1); if (d < best) best = d; }
      }
      if (best === Infinity) { if (kind === 'p') return null; best = 1; } // a pawn cannot come from nowhere; a piece may be a promotion
      if (white) dw += best; else db += best;
    }
    // every own piece missing from the target was captured by the other side, one capture per move
    return { w: Math.max(cw ? Math.ceil(mw / 2) : mw, b - tbk, dw), b: Math.max(cb ? Math.ceil(mb / 2) : mb, w - tw, db) };
  };
  bounds.set(t, f);
  return f;
}
const KNIGHT = (() => {
  const d = Array.from({ length: 64 }, () => new Array<number>(64).fill(99));
  for (let a = 0; a < 64; a++) {
    d[a][a] = 0;
    const queue = [a];
    while (queue.length) {
      const x = queue.shift()!, r = x >> 3, c = x & 7;
      for (const [dr, dc] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
        const y = rr * 8 + cc;
        if (d[a][y] > d[a][x] + 1) { d[a][y] = d[a][x] + 1; queue.push(y); }
      }
    }
  }
  return d;
})();
/** Fewest pawn moves to reach the last rank (the promotion move included). */
function toLastRank(from: number, white: boolean) {
  const r = from >> 3, up = white ? r : 7 - r, start = white ? r === 6 : r === 1;
  return up - (start && up >= 2 ? 1 : 0);
}
/** Fewest moves of a piece from one square to another on an empty board (index 0 = a8). Infinity: never. */
function distance(kind: string, from: number, to: number, white: boolean): number {
  if (from === to) return 0;
  const r1 = from >> 3, c1 = from & 7, r2 = to >> 3, c2 = to & 7, dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
  switch (kind) {
    case 'n': return KNIGHT[from][to];
    case 'k': return Math.max(dr, dc);
    case 'r': return r1 === r2 || c1 === c2 ? 1 : 2;
    case 'b': return (r1 + c1) % 2 !== (r2 + c2) % 2 ? Infinity : dr === dc ? 1 : 2;
    case 'q': return r1 === r2 || c1 === c2 || dr === dc ? 1 : 2;
    default: {
      // pawns only go forward (row index down for White), one file per capture, two squares from their start
      const up = white ? r1 - r2 : r2 - r1;
      if (up <= 0 || dc > up) return Infinity;
      const start = white ? r1 === 6 : r1 === 1;
      return up - (start && up >= 2 && dc <= up - 2 ? 1 : 0);
    }
  }
}

/** Can the target still be reached in exactly `left` half-moves, as far as the lower bound can tell? */
export function stillPossible(p: Position, t: Position, left: number) {
  const n = bound(t)(p);
  if (!n) return false;
  const w = p.turn === 'w' ? Math.ceil(left / 2) : Math.floor(left / 2), b = left - w;
  return n.w <= w && n.b <= b;
}

const fastKey = (p: Position, left: number) => `${p.board.map((x) => x || '.').join('')}${p.turn}${p.castling}${p.ep}|${left}`;
export interface Solved { count: number; complete: boolean; nodes: number; example: string[] | null }
/**
 * Exhaustive count of the move sequences that reach the target in exactly `plies` half-moves, with a memory of the
 * positions already counted. `complete` is false when the node budget ran out: the count is then a lower bound.
 */
export function solve(target: string, plies: number, opts: { from?: string; nodes?: number } = {}): Solved {
  const t = parseFen(target), goal = positionKey(t), budget = opts.nodes ?? 2_000_000;
  const memo = new Map<string, number>();
  let nodes = 0, complete = true, example: string[] | null = null;
  const path: string[] = [];
  const rec = (p: Position, left: number): number => {
    if (left === 0) { if (positionKey(p) === goal) { if (!example) example = [...path]; return 1; } return 0; }
    if (!stillPossible(p, t, left)) return 0;
    const k = fastKey(p, left);
    const known = memo.get(k);
    if (known !== undefined) { if (known > 0 && !example) return countWithExample(p, left); return known; }
    if (++nodes > budget) { complete = false; return 0; }
    let n = 0;
    for (const m of legalMoves(p)) { path.push(toUci(m)); n += rec(makeMove(p, m), left - 1); path.pop(); }
    if (complete) memo.set(k, n);
    return n;
  };
  // a memoised count does not carry its path: walk down again to find one
  const countWithExample = (p: Position, left: number): number => {
    const n = memo.get(fastKey(p, left))!;
    let q = p, l = left;
    const extra: string[] = [];
    while (l > 0) {
      const m = legalMoves(q).find((x) => { const r = makeMove(q, x); return l - 1 === 0 ? positionKey(r) === goal : (memo.get(fastKey(r, l - 1)) ?? 0) > 0; });
      if (!m) break;
      extra.push(toUci(m)); q = makeMove(q, m); l--;
    }
    if (l === 0) example = [...path, ...extra];
    return n;
  };
  const count = rec(parseFen(opts.from ?? START_FEN), plies);
  return { count, complete, nodes, example };
}

export type Verdict = { ok: true } | { ok: false; reason: 'illegal' | 'length' | 'position'; at?: number; diff?: number[] };
/** Checks a proposed sequence (UCI) against a puzzle: legal moves only, exactly the right length, the right position. */
export function check(puzzle: Pick<Puzzle, 'target' | 'plies'>, moves: string[]): Verdict {
  let p = parseFen(START_FEN);
  for (let i = 0; i < moves.length; i++) {
    const m = fromUci(p, moves[i]);
    if (!m) return { ok: false, reason: 'illegal', at: i };
    p = makeMove(p, m);
  }
  if (moves.length !== puzzle.plies) return { ok: false, reason: 'length' };
  const t = parseFen(puzzle.target);
  if (positionKey(p) !== positionKey(t)) return { ok: false, reason: 'position', diff: differences(p, t) };
  return { ok: true };
}

/** One move of a solution from where the player is now (for a hint), or null if none exists any more. */
export function hint(target: string, plies: number, played: string[], nodes = 300_000): { move: string | null; complete: boolean } {
  let p = parseFen(START_FEN);
  for (const u of played) { const m = fromUci(p, u); if (!m) return { move: null, complete: true }; p = makeMove(p, m); }
  const left = plies - played.length;
  if (left <= 0) return { move: null, complete: true };
  const r = solve(target, left, { from: toFen(p), nodes });
  return { move: r.example?.[0] ?? null, complete: r.complete };
}

// ---------- progress (this device) ----------

export interface Result { solved: boolean; attempts: number; hints: number; bestMs: number | null; solvedAt: number | null; lastSolution?: string[]; stars?: number }
const KEY = 'retrochess-progress';
export function readProgress(): Record<string, Result> {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function record(id: string, change: (r: Result) => Result) {
  const all = readProgress();
  all[id] = change(all[id] ?? { solved: false, attempts: 0, hints: 0, bestMs: null, solvedAt: null });
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode: progress is not kept */ }
  return all;
}
