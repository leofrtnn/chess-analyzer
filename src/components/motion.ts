import { colorOf, typeOf } from '../chess/chess';

/** How the pieces get from one position to the next. Squares are board indexes (0 = a8, 63 = h1). */
export interface MotionPlan {
  /** piece now on this square ← the square it slides from */
  from: Map<number, number>;
  /** pieces that come from nowhere (a promotion seen backwards, a capture undone): they fade in */
  appeared: Set<number>;
  /** pieces that are gone (a capture, a promotion's pawn): they fade out where they stood */
  ghosts: { square: number; piece: string }[];
}

const file = (s: number) => s % 8, rank = (s: number) => s >> 3;
const dist = (a: number, b: number) => Math.hypot(file(a) - file(b), rank(a) - rank(b));

/**
 * Works out which piece went where between two boards, whatever the jump (one move forward or back, or the whole game):
 * each piece of the new board slides from the nearest square where the same piece stood before. Closest pairs are
 * matched first, so two identical pieces never cross. A pawn that promotes slides to its square and becomes the new
 * piece. A piece put down by hand (`dropped`) is already where it goes and does not slide.
 */
export function planMotion(before: string[], after: string[], dropped?: number | null): MotionPlan {
  const from = new Map<number, number>(), appeared = new Set<number>(), ghosts: MotionPlan['ghosts'] = [];
  const gone = before.flatMap((p, i) => (p && after[i] !== p ? [{ square: i, piece: p, used: false }] : []));
  const come = after.flatMap((p, i) => (p && before[i] !== p ? [{ square: i, piece: p, placed: false }] : []));
  const link = (c: (typeof come)[number], g: (typeof gone)[number]) => {
    c.placed = true; g.used = true;
    if (dropped !== c.square) from.set(c.square, g.square);
  };
  const pairs = come.flatMap((c) => gone.filter((g) => g.piece === c.piece).map((g) => ({ c, g, d: dist(c.square, g.square) }))).sort((x, y) => x.d - y.d);
  for (const { c, g } of pairs) if (!c.placed && !g.used) link(c, g);
  // promotion (or the same seen backwards): the pawn on the rank before the last turns into the new piece
  for (const c of come) {
    if (c.placed) continue;
    const g = gone.find((g) => !g.used && colorOf(g.piece) === colorOf(c.piece) && (typeOf(g.piece) === 'p') !== (typeOf(c.piece) === 'p')
      && Math.abs(rank(g.square) - rank(c.square)) === 1 && Math.abs(file(g.square) - file(c.square)) <= 1
      && [0, 7].includes(typeOf(c.piece) === 'p' ? rank(g.square) : rank(c.square)));
    if (g) link(c, g);
  }
  for (const c of come) if (!c.placed) appeared.add(c.square);
  for (const g of gone) if (!g.used) ghosts.push({ square: g.square, piece: g.piece });
  return { from, appeared, ghosts };
}
