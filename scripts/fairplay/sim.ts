/**
 * SYNTHETIC players for testing the Fair Play method. Nothing here comes from real games: the model below is a
 * deliberately simple caricature of human play, chosen to stress the method, not to describe real players.
 *
 * Model (per game, per move):
 * - strength S (Elo-like) gives a base rate of first-choice moves p(S) = 0.30 + 0.30 × clamp((S − 600) / 2200)
 *   (0.30 at 600, 0.60 at 2800); in complex positions (one good move) the rate is 0.7 × p(S);
 * - the "form of the day" shifts the logit of every move of a game by u ~ N(0, σ_game): moves of a game are correlated;
 * - a missed first choice loses an exponential number of centipawns, mean 120 − 70 × clamp(...) (120 at 600, 50 at 2800);
 * - the winning chances follow the game: each loss moves them against the side that erred, so games get decided and
 *   positions stop being informative, sooner against weaker opponents;
 * - think time (when clocks exist) is log-normal: median 6 s, 12 s in complex positions;
 * - opponents are rated within ±150 of the player 85 % of the time, further otherwise.
 * Controlled anomalies replace some games, or some moves, by an "engine-like" player: first choice 92 % (90 % in
 * complex positions), small losses, complex positions answered in about 1.5 s.
 */
import type { AnalyzedMove } from '../../src/analysis/analyze';
import type { Game } from '../../src/api/chesscom';
import type { Analyzed } from '../../src/stats/stats';

export function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const logit = (p: number) => Math.log(p / (1 - p)), sigm = (x: number) => 1 / (1 + Math.exp(-x));
export const baseRate = (s: number) => 0.30 + 0.30 * clamp01((s - 600) / 2200);
const lossScale = (s: number) => 120 - 70 * clamp01((s - 600) / 2200);

export interface Scenario {
  games?: number; plies?: number;
  /** displayed rating, and true strength (defaults to the rating) */
  rating?: number; strength?: number;
  /** true strength gained over the period (natural progress); the rating follows with a lag */
  progress?: number;
  /** spread of the form of the day (logit scale); 0 = perfectly regular */
  sigmaGame?: number;
  /** opening knowledge: first choice with this rate up to this ply (default: no book past ply 16) */
  book?: { untilPly: number; rate: number };
  clocks?: boolean; cadences?: Game['timeClass'][];
  /** incomplete data: share of moves without a second choice; share of analyses made at another depth; share provisional */
  missingGap?: number; otherDepth?: number; provisional?: number;
  /** controlled anomalies: share of games fully assisted, or share of moves assisted in every game */
  assistedGames?: number; assistedMoves?: number;
  /** rating window of the opponents: share outside ±150 */
  farOpponents?: number;
  /** opponents rated on average this many points below the player (still mostly inside the window) */
  oppShift?: number;
}

let uid = 0;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export function player(sc: Scenario, seed: number): Analyzed[] {
  const r = rng(seed), out: Analyzed[] = [], n = sc.games ?? 80, start = Date.UTC(2026, 0, 1) / 1000;
  for (let g = 0; g < n; g++) {
    const t = n > 1 ? g / (n - 1) : 0;
    const strength = (sc.strength ?? sc.rating ?? 1500) + (sc.progress ?? 0) * t;
    const rating = (sc.rating ?? 1500) + Math.max(0, (sc.progress ?? 0) * t - 100); // the rating lags 100 points behind
    const far = r() < (sc.farOpponents ?? 0.15);
    const oppRating = Math.round(rating - (sc.oppShift ?? 0) + (far ? (r() < 0.5 ? -1 : 1) * (160 + r() * 300) : (r() * 2 - 1) * 150));
    const oppStrength = oppRating; // opponents are what their rating says
    const color: 'w' | 'b' = g % 2 ? 'b' : 'w';
    const cads = sc.cadences ?? ['blitz', 'rapid'];
    const timeClass = cads[g % cads.length];
    const assisted = r() < (sc.assistedGames ?? 0);
    const form = { me: normal(r) * (sc.sigmaGame ?? 0.4), opp: normal(r) * (sc.sigmaGame ?? 0.4) };
    const game = { id: `sim${uid++}`, url: '', pgn: '', timeControl: timeClass === 'rapid' ? '600' : '180', timeClass, endTime: start + g * 86400, rated: true, color,
      opponent: `adv${g}`, opponentRating: oppRating, rating, result: 'win', termination: '', opening: 'x' } as Game;
    const moves: AnalyzedMove[] = [];
    let win = 50; // white's winning chances
    for (let ply = 1; ply <= (sc.plies ?? 80); ply++) {
      const c: 'w' | 'b' = ply % 2 ? 'w' : 'b', mine = c === color;
      const cx = r() < 0.25;
      const engineLike = mine && (assisted || r() < (sc.assistedMoves ?? 0));
      const s = mine ? strength : oppStrength;
      let p = cx ? 0.7 * baseRate(s) : baseRate(s);
      p = sigm(logit(p) + (mine ? form.me : form.opp));
      if (engineLike) p = cx ? 0.9 : 0.92;
      if (mine && sc.book && ply <= sc.book.untilPly) p = Math.max(p, sc.book.rate);
      const hit = r() < p;
      const cp = hit ? 0 : Math.round(-Math.log(1 - r()) * (engineLike ? 8 : lossScale(s)));
      const winBefore = win;
      // the side that erred loses winning chances (about 1 point per 8 cp, capped)
      win = Math.min(99, Math.max(1, win + (c === 'w' ? -1 : 1) * Math.min(30, cp / 8)));
      const spent = sc.clocks ? (engineLike && cx ? 1 + r() : Math.exp(Math.log(cx ? 12 : 6) + 0.8 * normal(r))) : undefined;
      const gap = r() < (sc.missingGap ?? 0) ? undefined : cx ? 15 + r() * 25 : r() * 14;
      moves.push({ ply, color: c, san: 'a3', uci: hit ? 'a2a3' : 'b2b3', bestUci: 'a2a3', bestSan: 'a3', gap, category: hit ? 'best' : 'good', accuracy: hit ? 100 : 70, cpLoss: cp,
        phase: ply <= 20 ? 'opening' : 'middlegame', winBefore, winAfter: win, spent, missedMate: false, missedTactic: false,
        before: { cp: 0 }, after: { cp: -cp * (c === 'w' ? 1 : -1) }, pv: [], altPv: [], from: 52, to: 44, fenBefore: START, fenAfter: START } as unknown as AnalyzedMove);
    }
    const depth = r() < (sc.otherDepth ?? 0) ? 'fast' : 'standard';
    const stage = r() < (sc.provisional ?? 0) ? 'quick' : 'final';
    out.push({ game, analysis: { version: 1, engine: 'Stockfish 17 (simulé)', depth, date: 0, stage, moves, reached: depth === 'fast' ? 10 : 14 } as Analyzed['analysis'] });
  }
  return out;
}
