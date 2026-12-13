/** The last seven days against the seven before, and the days in a row with some practice. All from real data. */
import type { Game } from '../api/chesscom';
import { accuracy, mean, playerMoves, record, within, type Analyzed } from './stats';
import { weaknesses } from './weaknesses';

export const dayOf = (ms: number) => { const d = new Date(ms); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); };
export function streakOf(days: number[], today: number): number {
  const have = new Set(days);
  let d = have.has(today) ? today : today - 1, n = 0;
  while (have.has(d)) { n++; d--; }
  return n;
}
export const readDays = (): number[] => { try { return JSON.parse(localStorage.getItem('practiceDays') ?? '[]'); } catch { return []; } };
export function markPractice(now = Date.now()) {
  try { localStorage.setItem('practiceDays', JSON.stringify([...new Set([...readDays(), dayOf(now)])].slice(-400))); } catch { /* ignore */ }
}

export interface Change { label: string; now: number; before: number; unit: string; better: boolean; }
export function weekly(games: Game[], analyzed: Analyzed[], now = Date.now() / 1000) {
  const pick = (from: number, to: number) => ({ games: within(games, (g) => g.endTime, from, to, now), analyzed: within(analyzed, (a) => a.game.endTime, from, to, now) });
  const cur = pick(7, 0), prev = pick(14, 7);
  const acc = (l: Analyzed[]) => mean(l.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null));
  const blunders = (l: Analyzed[]) => mean(l.map((a) => playerMoves(a).filter((m) => m.category === 'blunder').length));
  const changes: Change[] = [];
  const compare = (label: string, a: number | null, b: number | null, unit: string, lowerIsBetter = false) => {
    if (a === null || b === null || Math.abs(a - b) < 0.05) return;
    changes.push({ label, now: a, before: b, unit, better: lowerIsBetter ? a < b : a > b });
  };
  compare('Victoires', record(cur.games).winRate, record(prev.games).winRate, ' %');
  compare('Précision', acc(cur.analyzed), acc(prev.analyzed), ' %');
  compare('Gaffes par partie', blunders(cur.analyzed), blunders(prev.analyzed), '', true);
  const best = [...cur.analyzed].sort((a, b) => (accuracy(playerMoves(b)) ?? 0) - (accuracy(playerMoves(a)) ?? 0))[0];
  return { games: cur.games.length, analyzed: cur.analyzed.length, changes, best, weak: weaknesses(cur.analyzed)[0] };
}
