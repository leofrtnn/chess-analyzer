/** Checks on analyses that come from elsewhere (shared database, backup file) before they are shown. */
import { CATEGORIES, DEPTHS, type Analysis, type AnalyzedMove } from '../analysis/analyze';
import type { PgnMove } from '../chess/pgn';
import { fromSan, makeMove, parseFen } from '../chess/chess';

/** Higher is better: final over quick, then deeper. */
export const rank = (a: Analysis) => (a.stage === 'quick' || a.stage === 'partial' ? 0 : 100) + DEPTHS[a.depth].depth;

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const short = (v: unknown, max = 12) => typeof v === 'string' && v.length <= max;
const line = (v: unknown) => Array.isArray(v) && v.length <= 40 && v.every((s) => short(s));
const score = (v: unknown) => !!v && typeof v === 'object' && Object.entries(v).every(([k, x]) => (k === 'winner' ? x === 'w' || x === 'b' : (k === 'cp' || k === 'mate') && num(x)));
const plain = (s: string) => s.replace(/[+#!?]/g, '').replace(/0/g, 'O');

/** The shape is right and the moves are those of the game. */
export function wellFormed(a: unknown, sans: string[]): a is Analysis {
  const v = a as Analysis;
  if (!v || v.version !== 1 || !short(v.engine, 60) || !(v.depth in DEPTHS) || !num(v.date) || !(v.stage === undefined || v.stage === 'quick' || v.stage === 'final')) return false;
  if (!Array.isArray(v.moves) || !sans.length || v.moves.length !== sans.length) return false;
  return v.moves.every((m: AnalyzedMove, i) => !!m && m.ply === i + 1 && (m.color === 'w' || m.color === 'b') && short(m.san) && plain(m.san) === sans[i]
    && short(m.uci, 5) && short(m.bestUci, 5) && short(m.bestSan) && short(m.fenBefore, 100) && short(m.fenAfter, 100) && score(m.before) && score(m.after)
    && CATEGORIES.includes(m.category) && ['opening', 'middlegame', 'endgame'].includes(m.phase) && [m.winBefore, m.winAfter, m.cpLoss, m.accuracy, m.from, m.to].every(num)
    && line(m.pv) && line(m.altPv) && (m.replyPv === undefined || line(m.replyPv)));
}

const playable = (fen: string, sans: string[]) => {
  let pos = parseFen(fen);
  for (const s of sans) { const m = fromSan(pos, s); if (!m) return false; pos = makeMove(pos, m); }
  return true;
};
/** Stronger check, on the device: positions match the game and every suggested line can really be played. */
export function matchesGame(a: unknown, moves: PgnMove[]): a is Analysis {
  const sans = moves.map((m) => plain(m.san));
  return wellFormed(a, sans) && a.moves.every((m, i) => m.uci === moves[i].uci && m.fenBefore === moves[i].fenBefore && m.fenAfter === moves[i].fenAfter
    && playable(m.fenBefore, m.pv) && playable(m.fenBefore, m.altPv) && playable(m.fenAfter, m.replyPv ?? []));
}
