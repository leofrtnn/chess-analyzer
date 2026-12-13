/** Exercises made from the player's games, the history of attempts, and the rotation that picks the next one. */
import { DEPTHS, type AnalyzedMove, type Phase } from '../analysis/analyze';
import { kinds } from '../analysis/diagnose';
import { motifs } from '../analysis/motifs';
import { type Analyzed } from './stats';

export type Theme = 'mate' | 'fork' | 'pin' | 'skewer' | 'discovered' | 'hanging' | 'tactic' | 'defence' | 'endgame' | 'conversion' | 'calculation' | 'positional';
export const THEME_FR: Record<Theme, string> = {
  mate: 'Mat à trouver', fork: 'Fourchette', pin: 'Clouage', skewer: 'Enfilade', discovered: 'Attaque à la découverte', hanging: 'Pièces non protégées', tactic: 'Coup tactique',
  defence: 'Défense', endgame: 'Finale', conversion: 'Convertir un avantage', calculation: 'Calcul de variantes', positional: 'Jeu positionnel',
};
/** 'mistake': the player got it wrong in the game. 'discovery': a sharp position of their games, to meet new themes. */
export interface Exercise { id: string; gameId: string; opponent: string; date: number; flipped: boolean; move: AnalyzedMove; kind: Theme; phase: Phase; source: 'mistake' | 'discovery'; hard: boolean; }
export interface Attempt { id: string; ok: boolean; ms: number; hint: boolean; kind: Theme; at: number; }

function themeOf(m: AnalyzedMove, mine: boolean): Theme | null {
  const sign = m.color === 'w' ? 1 : -1;
  if (m.before.mate !== undefined && m.before.mate * sign > 0 && m.before.mate * sign <= 6) return 'mate';
  const found = motifs(m.fenBefore, m.bestUci)[0];
  if (found) return found;
  const k = mine ? kinds(m) : [];
  if (k.includes('hanging')) return 'hanging';
  const chance = m.color === 'w' ? m.winBefore : 100 - m.winBefore;
  if (chance <= 30 && chance >= 8) return 'defence';
  if (m.phase === 'endgame') return 'endgame';
  if (/[x+]/.test(m.bestSan)) return 'tactic';
  if (chance >= 75) return 'conversion';
  if (m.pv.length >= 6 && (m.gap ?? 0) >= 15) return 'calculation';
  return mine ? 'positional' : null;
}

const cache = new WeakMap<object, Exercise[]>();
function fromGame(a: Analyzed): Exercise[] {
  let out = cache.get(a.analysis);
  if (out) return out;
  out = a.analysis.moves.flatMap((m): Exercise[] => {
    if (!m.pv.length) return [];
    const mine = m.color === a.game.color;
    const wrong = mine && m.bestUci !== m.uci && (m.category === 'mistake' || m.category === 'blunder' || m.missedMate);
    // a discovery needs a position with one clearly best move, from either side
    if (!wrong && !((m.gap ?? 0) >= 20 && m.winBefore > 5 && m.winBefore < 95)) return [];
    const kind = themeOf(m, wrong);
    if (!kind) return [];
    return [{ id: `${a.game.id}|${m.ply}`, gameId: a.game.id, opponent: a.game.opponent, date: a.game.endTime, flipped: m.color === 'b', move: m, kind, phase: m.phase,
      source: wrong ? 'mistake' : 'discovery', hard: m.pv.length >= 5 || (m.gap ?? 0) < 25 || DEPTHS[a.analysis.depth].depth > 14 }];
  });
  cache.set(a.analysis, out);
  return out;
}
export function exercises(analyzed: Analyzed[]): Exercise[] {
  const seen = new Set<string>();
  return analyzed.flatMap(fromGame).filter((e) => { const k = e.move.fenBefore.split(' ').slice(0, 2).join(' '); if (seen.has(k)) return false; seen.add(k); return true; });
}

const gameOf = (id: string) => id.slice(0, id.lastIndexOf('|'));
const jitter = (s: string, n: number) => { let h = n; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 2654435761); return (h >>> 0) / 4294967296; };
/** A failed exercise comes back only after this many others. */
export const REST = 6;

/**
 * Picks the next exercise: unseen ones, from a game, theme, phase, colour and difficulty unlike the latest ones.
 * Solved exercises never return (except in revision), failed ones return after a rest.
 */
export function next(list: Exercise[], history: Attempt[], revision = false): Exercise | undefined {
  const byId = new Map(list.map((e) => [e.id, e]));
  const last = new Map(history.map((h, i) => [h.id, { ...h, index: i }]));
  const recent = history.slice(-REST).reverse().map((h) => ({ h, e: byId.get(h.id) }));
  const uses = new Map<string, number>();
  for (const h of history) uses.set(gameOf(h.id), (uses.get(gameOf(h.id)) ?? 0) + 1);
  const pool = list.filter((e) => {
    const h = last.get(e.id);
    if (revision) return !!h;
    return !h || ((!h.ok || h.hint) && history.length - h.index > REST);
  });
  const cost = (e: Exercise) => {
    let c = jitter(e.id, history.length);
    recent.forEach((r, age) => {
      const w = 1 / (age + 1);
      if (gameOf(r.h.id) === e.gameId) c += 12 * w;
      if (r.h.kind === e.kind) c += 6 * w;
      if (r.e && age < 2) c += (r.e.phase === e.phase ? 1.5 : 0) + (r.e.flipped === e.flipped ? 0.8 : 0) + (r.e.hard === e.hard ? 0.5 : 0);
    });
    c += 3 * (uses.get(e.gameId) ?? 0);
    // two mistakes of your own for each discovery
    if ((e.source === 'discovery') !== (history.length % 3 === 2)) c += 2;
    if (revision) c += last.get(e.id)!.index / Math.max(1, history.length);
    return c;
  };
  let best: Exercise | undefined, low = Infinity;
  for (const e of pool) { const c = cost(e); if (c < low) { low = c; best = e; } }
  return best;
}

export function trainingStats(history: Attempt[]) {
  const good = (x: Attempt) => x.ok && !x.hint;
  const rate = (l: Attempt[]) => (l.length ? (100 * l.filter(good).length) / l.length : null);
  const byKind = [...new Set(history.map((h) => h.kind))].filter((k) => k in THEME_FR).map((kind) => { const l = history.filter((h) => h.kind === kind); return { kind, n: l.length, rate: rate(l)! }; }).sort((a, b) => b.rate - a.rate);
  return {
    n: history.length, games: new Set(history.map((h) => gameOf(h.id))).size, rate: rate(history), seconds: history.length ? history.reduce((s, h) => s + h.ms, 0) / history.length / 1000 : null, byKind,
    mastered: byKind.filter((k) => k.n >= 5 && k.rate >= 80).map((k) => k.kind), weak: byKind.filter((k) => k.n >= 3 && k.rate < 50).map((k) => k.kind),
    recent: history.length >= 20 ? rate(history.slice(-10)) : null, before: history.length >= 20 ? rate(history.slice(-20, -10)) : null,
  };
}

const key = (user: string) => `training|${user.toLowerCase()}`;
export const readHistory = (user: string): Attempt[] => { try { return JSON.parse(localStorage.getItem(key(user)) ?? '[]'); } catch { return []; } };
export const writeHistory = (user: string, h: Attempt[]) => { try { localStorage.setItem(key(user), JSON.stringify(h.slice(-1000))); } catch { /* ignore */ } };
