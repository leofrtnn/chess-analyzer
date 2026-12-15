/**
 * Analyses received from the shared database were computed in someone else's browser: the server cannot re-compute
 * them, so a forged one could make a player look better, worse, or suspicious. Before keeping one, this device
 * re-computes a few of its positions with Stockfish, drawn at random (a forger cannot know which), plus every move it
 * calls a blunder or a mistake (the moves a forgery would invent), and compares.
 */
import { toEvaluated, winChance, type Analysis } from '../analysis/analyze';
import type { SearchResult } from '../engine/stockfish';
import { fromUci, makeMove, parseFen, toFen } from '../chess/chess';

/** Gap allowed between two searches at the same depth (other engine build, other hash contents). */
export const WIN_TOLERANCE = 12;
const SAMPLE = 6, ERRORS = 3;

export async function spotCheck(a: Analysis, search: (fen: string) => Promise<SearchResult>, random = Math.random, why: (reason: string) => void = () => undefined): Promise<boolean> {
  const moves = a.moves;
  if (!moves.length) return false;
  const errors = moves.map((_, i) => i).filter((i) => moves[i].category === 'blunder' || moves[i].category === 'mistake');
  const pickErrors = shuffle(errors, random).slice(0, ERRORS);
  const others = shuffle(moves.map((_, i) => i).filter((i) => !pickErrors.includes(i)), random).slice(0, SAMPLE);
  const check = async (i: number) => {
    const m = moves[i], r = await search(m.fenBefore);
    const ev = toEvaluated(m.fenBefore, r), win = winChance(ev.scores[0]);
    if (Math.abs(win - m.winBefore) > WIN_TOLERANCE) { why(`évaluation ${m.ply}`); return false; }
    // the move given as best is one of the engine's two choices here…
    if (r.lines.filter(Boolean).slice(0, 2).some((l) => l.pv[0] === m.bestUci)) return true;
    // …or, when several moves are worth the same, it keeps the evaluation once played
    const pos = parseFen(m.fenBefore), best = fromUci(pos, m.bestUci);
    if (!best) { why(`coup ${m.ply}`); return false; }
    const next = toFen(makeMove(pos, best)), after = winChance(toEvaluated(next, await search(next)).scores[0]);
    const ok = (pos.turn === 'w' ? win - after : after - win) <= WIN_TOLERANCE / 2;
    if (!ok) why(`meilleur coup ${m.ply}`);
    return ok;
  };
  // the moves called errors must all be confirmed; among the others, one disagreement is allowed
  for (const i of pickErrors) if (!(await check(i))) return false;
  let failed = 0;
  for (const i of others) if (!(await check(i)) && ++failed > 1) return false;
  return true;
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
