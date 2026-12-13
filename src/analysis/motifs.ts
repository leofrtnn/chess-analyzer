/** Tactical patterns created by a move, detected from the board geometry. Deliberately strict: no guess, no label. */
import { VALUE, colorOf, fromUci, makeMove, parseFen, typeOf, exchangeGain } from '../chess/chess';

export type Motif = 'fork' | 'pin' | 'skewer' | 'discovered';
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], LINE = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const rays: Record<string, number[][]> = { b: DIAG, r: LINE, q: [...DIAG, ...LINE] };
const steps: Record<string, number[][]> = { n: [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]], k: [...DIAG, ...LINE] };
const at = (i: number, dx: number, dy: number, k = 1) => { const x = (i % 8) + dx * k, y = (i >> 3) + dy * k; return x < 0 || x > 7 || y < 0 || y > 7 ? -1 : y * 8 + x; };
const worth = (p: string) => (typeOf(p) === 'k' ? 100 : VALUE[typeOf(p)]);

/** The first two pieces met along a ray. */
function along(board: string[], from: number, [dx, dy]: number[]) {
  const found: number[] = [];
  for (let k = 1; found.length < 2; k++) { const s = at(from, dx, dy, k); if (s < 0) break; if (board[s]) found.push(s); }
  return found;
}
function attacked(board: string[], from: number): number[] {
  const p = board[from], t = typeOf(p), enemy = (s: number) => s >= 0 && !!board[s] && colorOf(board[s]) !== colorOf(p);
  if (t === 'p') { const dy = colorOf(p) === 'w' ? -1 : 1; return [at(from, -1, dy), at(from, 1, dy)].filter(enemy); }
  if (steps[t]) return steps[t].map(([dx, dy]) => at(from, dx, dy)).filter(enemy);
  return rays[t].map((d) => along(board, from, d)[0] ?? -1).filter(enemy);
}

export function motifs(fen: string, uci: string): Motif[] {
  const pos = parseFen(fen), move = fromUci(pos, uci);
  if (!move) return [];
  const next = makeMove(pos, move), board = next.board, me = pos.turn, out = new Set<Motif>();
  const piece = board[move.to], mine = worth(piece);
  // a target counts when it is worth more than the attacker, or is left undefended
  const real = (s: number) => worth(board[s]) > mine || (worth(board[s]) > 1 && exchangeGain({ ...next, turn: me, ep: -1 }, s) >= worth(board[s]));
  if (typeOf(piece) !== 'k' && attacked(board, move.to).filter(real).length >= 2) out.add('fork');
  board.forEach((p, from) => {
    if (!p || colorOf(p) !== me || !rays[typeOf(p)]) return;
    for (const d of rays[typeOf(p)]) {
      const [a, b] = along(board, from, d);
      if (a === undefined || colorOf(board[a]) === me) continue;
      // opened by this move: the line passes through the square just left
      const opened = from !== move.to && [...Array(7)].some((_, k) => at(from, d[0], d[1], k + 1) === move.from);
      if (opened && worth(board[a]) > worth(p)) out.add('discovered');
      if (from !== move.to || b === undefined || colorOf(board[b]) === me) continue;
      if (worth(board[b]) > worth(board[a]) && worth(board[b]) >= 5) out.add('pin');
      else if (worth(board[a]) > worth(board[b]) && worth(board[a]) > worth(p) && worth(board[b]) >= 3) out.add('skewer');
    }
  });
  return [...out];
}
