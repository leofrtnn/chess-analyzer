/** Minimal, fully-tested (perft) chess rules: FEN, legal moves, SAN, UCI. */
export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Move { from: number; to: number; piece: string; captured?: string; promotion?: PieceType; flag?: 'ep' | 'castle' | 'double'; }
export interface Position { board: string[]; turn: Color; castling: string; ep: number; half: number; full: number; }

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const colorOf = (p: string): Color => (p === p.toUpperCase() ? 'w' : 'b');
export const typeOf = (p: string) => p.toLowerCase() as PieceType;
/** index 0 = a8, 63 = h1 */
export const squareName = (i: number) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
export const squareIndex = (s: string) => (8 - Number(s[1])) * 8 + 'abcdefgh'.indexOf(s[0]);

export function parseFen(fen: string): Position {
  const [rows, turn, castling, ep, half, full] = fen.split(' ');
  const board: string[] = [];
  for (const ch of rows.replace(/\//g, '')) {
    if (ch >= '1' && ch <= '8') for (let i = 0; i < Number(ch); i++) board.push('');
    else board.push(ch);
  }
  return { board, turn: turn as Color, castling: castling === '-' ? '' : castling, ep: ep && ep !== '-' ? squareIndex(ep) : -1, half: Number(half ?? 0), full: Number(full ?? 1) };
}

export function toFen(p: Position): string {
  const rows: string[] = [];
  for (let r = 0; r < 8; r++) {
    let row = '', empty = 0;
    for (let f = 0; f < 8; f++) {
      const pc = p.board[r * 8 + f];
      if (!pc) empty++;
      else { if (empty) row += empty; empty = 0; row += pc; }
    }
    rows.push(row + (empty || ''));
  }
  return `${rows.join('/')} ${p.turn} ${p.castling || '-'} ${p.ep >= 0 ? squareName(p.ep) : '-'} ${p.half} ${p.full}`;
}

const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ALL = [...DIAG, ...ORTHO];
const at = (f: number, r: number) => (f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f);

/** Squares of the pieces of colour `by` that attack `sq`. */
export function attackers(board: string[], sq: number, by: Color): number[] {
  const f = sq % 8, r = sq >> 3, out: number[] = [];
  const is = (i: number, types: string) => i >= 0 && board[i] !== '' && colorOf(board[i]) === by && types.includes(typeOf(board[i]));
  const pr = by === 'w' ? r + 1 : r - 1;
  for (const df of [-1, 1]) if (is(at(f + df, pr), 'p')) out.push(at(f + df, pr));
  for (const [df, dr] of KNIGHT) if (is(at(f + df, r + dr), 'n')) out.push(at(f + df, r + dr));
  for (const [df, dr] of ALL) if (is(at(f + df, r + dr), 'k')) out.push(at(f + df, r + dr));
  for (const [dirs, types] of [[DIAG, 'bq'], [ORTHO, 'rq']] as const)
    for (const [df, dr] of dirs)
      for (let k = 1; k < 8; k++) {
        const i = at(f + df * k, r + dr * k);
        if (i < 0) break;
        if (board[i]) { if (is(i, types)) out.push(i); break; }
      }
  return out;
}

export function inCheck(p: Position, color: Color = p.turn): boolean {
  const k = p.board.indexOf(color === 'w' ? 'K' : 'k');
  return k >= 0 && attackers(p.board, k, color === 'w' ? 'b' : 'w').length > 0;
}

function pseudoMoves(p: Position): Move[] {
  const moves: Move[] = [], { board, turn } = p, enemy: Color = turn === 'w' ? 'b' : 'w';
  const push = (from: number, to: number, extra: Partial<Move> = {}) =>
    moves.push({ from, to, piece: board[from], captured: board[to] || undefined, ...extra });
  for (let i = 0; i < 64; i++) {
    const pc = board[i];
    if (!pc || colorOf(pc) !== turn) continue;
    const f = i % 8, r = i >> 3, t = typeOf(pc);
    if (t === 'p') {
      const d = turn === 'w' ? -1 : 1, start = turn === 'w' ? 6 : 1, last = turn === 'w' ? 0 : 7;
      const add = (to: number, extra: Partial<Move> = {}) => {
        if (to >> 3 === last) for (const promotion of ['q', 'r', 'b', 'n'] as PieceType[]) push(i, to, { ...extra, promotion });
        else push(i, to, extra);
      };
      const one = at(f, r + d);
      if (one >= 0 && !board[one]) {
        add(one);
        const two = at(f, r + 2 * d);
        if (r === start && !board[two]) push(i, two, { flag: 'double' });
      }
      for (const df of [-1, 1]) {
        const to = at(f + df, r + d);
        if (to < 0) continue;
        if (board[to] && colorOf(board[to]) === enemy) add(to);
        else if (to === p.ep) push(i, to, { flag: 'ep', captured: enemy === 'w' ? 'P' : 'p' });
      }
      continue;
    }
    const dirs = t === 'n' ? KNIGHT : t === 'b' ? DIAG : t === 'r' ? ORTHO : ALL;
    const slides = t === 'b' || t === 'r' || t === 'q';
    for (const [df, dr] of dirs)
      for (let k = 1; k < 8; k++) {
        const to = at(f + df * k, r + dr * k);
        if (to < 0) break;
        if (!board[to] || colorOf(board[to]) === enemy) push(i, to);
        if (board[to] || !slides) break;
      }
    if (t === 'k' && i === (turn === 'w' ? 60 : 4) && !attackers(board, i, enemy).length) {
      const [ks, qs] = turn === 'w' ? ['K', 'Q'] : ['k', 'q'];
      const rook = turn === 'w' ? 'R' : 'r';
      if (p.castling.includes(ks) && board[i + 3] === rook && !board[i + 1] && !board[i + 2] && !attackers(board, i + 1, enemy).length)
        push(i, i + 2, { flag: 'castle' });
      if (p.castling.includes(qs) && board[i - 4] === rook && !board[i - 1] && !board[i - 2] && !board[i - 3] && !attackers(board, i - 1, enemy).length)
        push(i, i - 2, { flag: 'castle' });
    }
  }
  return moves;
}

export function makeMove(p: Position, m: Move): Position {
  const board = p.board.slice();
  board[m.to] = m.promotion ? (p.turn === 'w' ? m.promotion.toUpperCase() : m.promotion) : m.piece;
  board[m.from] = '';
  if (m.flag === 'ep') board[m.to + (p.turn === 'w' ? 8 : -8)] = '';
  if (m.flag === 'castle') {
    const short = m.to > m.from, rf = short ? m.from + 3 : m.from - 4, rt = short ? m.from + 1 : m.from - 1;
    board[rt] = board[rf]; board[rf] = '';
  }
  let castling = p.castling;
  const lose: Record<number, string> = { 60: 'KQ', 4: 'kq', 63: 'K', 56: 'Q', 7: 'k', 0: 'q' };
  for (const s of [m.from, m.to]) for (const c of lose[s] ?? '') castling = castling.replace(c, '');
  return {
    board, castling, turn: p.turn === 'w' ? 'b' : 'w',
    ep: m.flag === 'double' ? (m.from + m.to) / 2 : -1,
    half: typeOf(m.piece) === 'p' || m.captured ? 0 : p.half + 1,
    full: p.full + (p.turn === 'b' ? 1 : 0),
  };
}

export const legalMoves = (p: Position): Move[] => pseudoMoves(p).filter((m) => !inCheck(makeMove(p, m), p.turn));
export const toUci = (m: Move) => squareName(m.from) + squareName(m.to) + (m.promotion ?? '');
export const fromUci = (p: Position, uci: string) => legalMoves(p).find((m) => toUci(m) === uci);

export function toSan(p: Position, m: Move, legal = legalMoves(p)): string {
  let s: string;
  const t = typeOf(m.piece);
  if (m.flag === 'castle') s = m.to > m.from ? 'O-O' : 'O-O-O';
  else if (t === 'p') s = (m.captured ? squareName(m.from)[0] + 'x' : '') + squareName(m.to) + (m.promotion ? '=' + m.promotion.toUpperCase() : '');
  else {
    const others = legal.filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
    let dis = '';
    if (others.length) {
      const a = squareName(m.from);
      dis = !others.some((o) => o.from % 8 === m.from % 8) ? a[0] : !others.some((o) => o.from >> 3 === m.from >> 3) ? a[1] : a;
    }
    s = t.toUpperCase() + dis + (m.captured ? 'x' : '') + squareName(m.to);
  }
  const next = makeMove(p, m);
  if (inCheck(next)) s += legalMoves(next).length ? '+' : '#';
  return s;
}

export function fromSan(p: Position, san: string): Move | undefined {
  const clean = (x: string) => x.replace(/[+#!?]/g, '').replace(/0/g, 'O');
  const legal = legalMoves(p), want = clean(san);
  return legal.find((m) => clean(toSan(p, m, legal)) === want);
}

/** Converts an engine line in UCI notation to SAN, stopping at the first illegal move. */
export function lineToSan(fen: string, uci: string[], max = 10): string[] {
  let p = parseFen(fen);
  const out: string[] = [];
  for (const u of uci.slice(0, max)) {
    const m = fromUci(p, u);
    if (!m) break;
    out.push(toSan(p, m));
    p = makeMove(p, m);
  }
  return out;
}

/** Static exchange: material the side to move can win by capturing on `sq`. */
export function exchangeGain(p: Position, sq: number): number {
  const captures = legalMoves(p).filter((m) => m.to === sq && m.captured);
  if (!captures.length) return 0;
  captures.sort((a, b) => VALUE[typeOf(a.piece)] - VALUE[typeOf(b.piece)]);
  const m = captures[0];
  return Math.max(0, VALUE[typeOf(m.captured!)] - exchangeGain(makeMove(p, m), sq));
}

export function perft(p: Position, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of legalMoves(p)) n += perft(makeMove(p, m), depth - 1);
  return n;
}
