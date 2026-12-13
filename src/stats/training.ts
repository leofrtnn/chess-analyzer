/** Exercises made from the player's own mistakes, and the history of attempts. */
import type { AnalyzedMove } from '../analysis/analyze';
import { kinds, type Kind } from '../analysis/diagnose';
import { playerMoves, type Analyzed } from './stats';

export interface Exercise { id: string; gameId: string; opponent: string; date: number; flipped: boolean; move: AnalyzedMove; kind: Kind; loss: number; }
export interface Attempt { id: string; ok: boolean; ms: number; hint: boolean; kind: Kind; at: number; }

export function exercises(analyzed: Analyzed[]): Exercise[] {
  return analyzed.flatMap((a) => playerMoves(a)
    .filter((m) => (m.category === 'mistake' || m.category === 'blunder' || m.missedMate) && m.bestUci !== m.uci && m.pv.length)
    .map((m): Exercise => ({ id: `${a.game.id}|${m.ply}`, gameId: a.game.id, opponent: a.game.opponent, date: a.game.endTime, flipped: a.game.color === 'b', move: m, kind: kinds(m)[0] ?? 'positional', loss: Math.abs(m.winBefore - m.winAfter) })));
}

/** Failed ones first, then never tried (biggest mistakes first), then solved ones, oldest success first. */
export function queue(list: Exercise[], history: Attempt[]): Exercise[] {
  const last = new Map(history.map((h) => [h.id, h]));
  const rank = (e: Exercise) => { const h = last.get(e.id); return !h ? 1 : h.ok && !h.hint ? 2 : 0; };
  return [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? last.get(a.id)!.at - last.get(b.id)!.at : b.loss - a.loss));
}

export function trainingStats(history: Attempt[]) {
  const rate = (l: Attempt[]) => (l.length ? (100 * l.filter((x) => x.ok && !x.hint).length) / l.length : null);
  const byKind = [...new Set(history.map((h) => h.kind))].map((kind) => { const l = history.filter((h) => h.kind === kind); return { kind, n: l.length, rate: rate(l)! }; }).sort((a, b) => b.rate - a.rate);
  return {
    n: history.length, rate: rate(history), seconds: history.length ? history.reduce((s, h) => s + h.ms, 0) / history.length / 1000 : null, byKind,
    recent: history.length >= 20 ? rate(history.slice(-10)) : null, before: history.length >= 20 ? rate(history.slice(-20, -10)) : null,
  };
}

const key = (user: string) => `training|${user.toLowerCase()}`;
export const readHistory = (user: string): Attempt[] => { try { return JSON.parse(localStorage.getItem(key(user)) ?? '[]'); } catch { return []; } };
export const writeHistory = (user: string, h: Attempt[]) => { try { localStorage.setItem(key(user), JSON.stringify(h.slice(-500))); } catch { /* ignore */ } };
