/** Personal goals: a baseline taken from games before creation, progress measured on games played after. */
import { accuracy, playerMoves, rate, mean, type Analyzed } from './stats';
import { openingFamily, type Game } from '../api/chesscom';

export type GoalKind = 'blunders' | 'accuracy' | 'blackWins' | 'opening';
export interface Goal { id: string; kind: GoalKind; created: number; baseline: number; target: number; opening?: string; }
export const GOAL_LABEL: Record<GoalKind, string> = { blunders: 'Réduire les gaffes de 20 %', accuracy: 'Gagner 5 points de précision', blackWins: 'Gagner 10 points de victoires avec les Noirs', opening: 'Travailler une ouverture (+10 points de score)' };
export const MIN_GAMES = 3;

export function metric(kind: GoalKind, games: Game[], analyzed: Analyzed[], opening?: string): { value: number | null; n: number } {
  if (kind === 'blunders') return { value: mean(analyzed.map((a) => playerMoves(a).filter((m) => m.category === 'blunder').length)), n: analyzed.length };
  if (kind === 'accuracy') return { value: mean(analyzed.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null)), n: analyzed.length };
  if (kind === 'blackWins') { const g = games.filter((x) => x.color === 'b'); return { value: rate(g.filter((x) => x.result === 'win').length, g.length), n: g.length }; }
  const g = games.filter((x) => openingFamily(x.opening) === opening);
  return { value: rate(g.reduce((s, x) => s + (x.result === 'win' ? 1 : x.result === 'draw' ? 0.5 : 0), 0), g.length), n: g.length };
}

export function createGoal(kind: GoalKind, games: Game[], analyzed: Analyzed[], opening?: string, now = Date.now() / 1000): Goal | null {
  const { value, n } = metric(kind, games, analyzed, opening);
  if (value === null || n < MIN_GAMES || (kind === 'blunders' && value === 0)) return null;
  const target = kind === 'blunders' ? value * 0.8 : Math.min(100, value + (kind === 'accuracy' ? 5 : 10));
  return { id: `${kind}-${opening ?? ''}-${Math.round(now)}`, kind, created: now, baseline: value, target, opening };
}

export function goalProgress(goal: Goal, games: Game[], analyzed: Analyzed[]) {
  const since = (g: Game) => g.endTime > goal.created;
  const { value, n } = metric(goal.kind, games.filter(since), analyzed.filter((a) => since(a.game)), goal.opening);
  if (value === null || n < MIN_GAMES) return { value: null, n, progress: null };
  const progress = goal.target === goal.baseline ? 1 : (value - goal.baseline) / (goal.target - goal.baseline);
  return { value, n, progress: Math.max(0, Math.min(1, progress)) };
}
