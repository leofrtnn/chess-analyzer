/** A game against a bot: the rules of its end, its PGN, and what is kept between visits. */
import { START_FEN, fromUci, inCheck, legalMoves, makeMove, parseFen, toFen, toSan, toUci } from '../chess/chess';
import type { PgnMove } from '../chess/pgn';
import { canMate, type Style } from './bots';

export interface Setup { level: string; style: Style; color: 'w' | 'b'; clock: string; assisted: boolean; advice: boolean; goal: Goal; start?: { fen: string; name: string; draw?: boolean }; }
export type Goal = 'none' | 'fast' | 'clean';
export const GOALS: Record<Goal, string> = { none: 'Aucun', fast: 'Gagner en moins de 40 coups', clean: 'Gagner sans gaffe' };
/** minutes+increment, or none */
export const CLOCKS: [string, string][] = [['180+2', '⚡ 3 + 2'], ['300+3', '⚡ 5 + 3'], ['600+5', '⏱ 10 + 5'], ['900+10', '🏛 15 + 10'], ['', '∞ Sans limite']];
export const STARTS: { fen: string; name: string; draw?: boolean }[] = [
  { name: 'Finale : roi et pion', fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1' },
  { name: 'Finale : mat avec la tour', fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1' },
  { name: 'Finale : mat avec la dame', fen: '4k3/8/8/8/8/8/8/3QK3 w - - 0 1' },
  { name: 'Finale de tours : un pion de plus', fen: '1r4k1/5ppp/8/8/8/8/P4PPP/1R4K1 w - - 0 1' },
  { name: 'Défense : tiens la nulle', fen: '4k3/8/8/8/4p3/4K3/8/8 w - - 0 1', draw: true },
  { name: 'Tactique : attaque sur le roi', fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 0 1' },
];

export interface State { setup: Setup; moves: string[]; clocks: [number, number]; over?: { winner: 'w' | 'b' | null; reason: string }; id: number; }

export function replay(setup: Setup, uci: string[]) {
  let pos = parseFen(setup.start?.fen ?? START_FEN);
  const moves: PgnMove[] = [], seen = new Map<string, number>();
  const see = () => { const k = toFen(pos).split(' ').slice(0, 4).join(' '); seen.set(k, (seen.get(k) ?? 0) + 1); return seen.get(k)!; };
  let repeated = see();
  for (const u of uci) {
    const m = fromUci(pos, u);
    if (!m) break;
    const next = makeMove(pos, m);
    moves.push({ san: toSan(pos, m), uci: toUci(m), from: m.from, to: m.to, fenBefore: toFen(pos), fenAfter: toFen(next) });
    pos = next;
    repeated = see();
  }
  return { pos, fen: toFen(pos), moves, repeated };
}

/** Why the game is over on the board, if it is. */
export function ending(setup: Setup, uci: string[]): State['over'] {
  const { pos, repeated } = replay(setup, uci);
  if (!legalMoves(pos).length) return inCheck(pos) ? { winner: pos.turn === 'w' ? 'b' : 'w', reason: 'échec et mat' } : { winner: null, reason: 'pat' };
  if (!canMate(pos.board, 'w') && !canMate(pos.board, 'b')) return { winner: null, reason: 'matériel insuffisant' };
  if (pos.half >= 100) return { winner: null, reason: 'règle des 50 coups' };
  if (repeated >= 3) return { winner: null, reason: 'triple répétition' };
  return undefined;
}

export function toPgn(state: State, me: string, botName: string, when = new Date()): string {
  const { setup, over } = state, { moves } = replay(setup, state.moves);
  const result = !over ? '*' : over.winner === 'w' ? '1-0' : over.winner === 'b' ? '0-1' : '1/2-1/2';
  const two = (n: number) => String(n).padStart(2, '0');
  const tags: [string, string][] = [
    ['Event', 'Partie contre un bot'], ['Site', 'NeuilleChess'], ['White', setup.color === 'w' ? me : botName], ['Black', setup.color === 'b' ? me : botName], ['Result', result],
    ['UTCDate', `${when.getUTCFullYear()}.${two(when.getUTCMonth() + 1)}.${two(when.getUTCDate())}`], ['UTCTime', `${two(when.getUTCHours())}:${two(when.getUTCMinutes())}:${two(when.getUTCSeconds())}`],
    ['TimeControl', setup.clock || '-'], ['Termination', over?.reason ?? ''], ...(setup.start ? [['SetUp', '1'], ['FEN', setup.start.fen]] as [string, string][] : []),
  ];
  const start = parseFen(setup.start?.fen ?? START_FEN);
  const body = moves.map((m, i) => { const k = i + (start.turn === 'b' ? 1 : 0), n = start.full + Math.floor(k / 2); return k % 2 === 0 ? `${n}. ${m.san}` : i === 0 ? `${n}... ${m.san}` : m.san; }).join(' ');
  return `${tags.map(([k, v]) => `[${k} "${v.replace(/["\\\]]/g, '')}"]`).join('\n')}\n\n${body} ${result}\n`;
}

export interface Score { wins: number; draws: number; losses: number; streak: number; best: number; }
export const EMPTY_SCORE: Score = { wins: 0, draws: 0, losses: 0, streak: 0, best: 0 };
export const record = (s: Score, result: 'win' | 'draw' | 'loss'): Score => {
  const streak = result === 'win' ? s.streak + 1 : 0;
  return { wins: s.wins + +(result === 'win'), draws: s.draws + +(result === 'draw'), losses: s.losses + +(result === 'loss'), streak, best: Math.max(s.best, streak) };
};
const read = <T,>(key: string, or: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? or; } catch { return or; } };
const write = (key: string, v: unknown) => { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } };
export const readScore = () => read<Score>('botScore', EMPTY_SCORE);
export const writeScore = (s: Score) => write('botScore', s);
export const readSaved = () => read<State | null>('botGame', null);
export const writeSaved = (s: State | null) => write('botGame', s);
export const readSetup = () => read<Partial<Setup>>('botSetup', {});
export const writeSetup = (s: Setup) => write('botSetup', s);
