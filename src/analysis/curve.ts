/**
 * The advantage curve and the game profile, computed only from the stored analysis.
 * Every value is seen from White: scores in an analysis are already stored that way.
 * Nothing is interpolated: a position without an evaluation stays empty.
 */
import { winChance, type AnalyzedMove, type Category, type Phase, type Score } from './analyze';
import { accuracy } from '../stats/stats';

export type Side = 'w' | 'b';
export type PointKind = 'eval' | 'mate' | 'end' | 'missing' | 'pending';
export interface CurvePoint {
  /** Half-moves played: 0 is the starting position. */
  ply: number;
  kind: PointKind;
  /** Pawns for White, clamped to ±limit; mates sit in the band beyond ±limit; null when there is no evaluation. */
  value: number | null;
  /** White's winning chances in percent, null when unknown. */
  win: number | null;
  /** Moves to mate, positive for White. */
  mate?: number;
  winner?: Side;
  /** The real evaluation was beyond the scale and was clamped. */
  clipped?: boolean;
}
export interface Curve { points: CurvePoint[]; limit: number; band: number; analysed: number; total: number; missing: number[]; }

const known = (s: Score | undefined) => !!s && (s.winner !== undefined || (s.mate !== undefined && Number.isFinite(s.mate)) || (s.cp !== undefined && Number.isFinite(s.cp)));

export function toPoint(ply: number, s: Score | undefined, limit: number, band: number): CurvePoint {
  if (!known(s)) return { ply, kind: 'missing', value: null, win: null };
  if (s!.winner) return { ply, kind: 'end', value: s!.winner === 'w' ? limit + band / 2 : -limit - band / 2, win: s!.winner === 'w' ? 100 : 0, winner: s!.winner };
  if (s!.mate !== undefined) return { ply, kind: 'mate', value: s!.mate > 0 ? limit + band / 2 : -limit - band / 2, win: s!.mate > 0 ? 100 : 0, mate: s!.mate };
  const p = s!.cp! / 100;
  return { ply, kind: 'eval', value: Math.max(-limit, Math.min(limit, p)), win: winChance(s!), ...(Math.abs(p) > limit && { clipped: true }) };
}

/** One point per position: the start, then after each move. Plies not analysed yet are 'pending'. */
export function evalCurve(moves: AnalyzedMove[], total = moves.length): Curve {
  const scores = [moves[0]?.before, ...moves.map((m) => m.after)];
  const peak = Math.max(0, ...scores.flatMap((s) => (known(s) && s!.cp !== undefined && s!.mate === undefined && !s!.winner ? [Math.abs(s!.cp) / 100] : [])));
  const limit = Math.min(10, Math.max(3, Math.ceil(peak)));
  const band = Math.max(1.2, limit * 0.22);
  const points = moves.length ? scores.map((s, i) => toPoint(i, s, limit, band)) : [];
  for (let ply = points.length; ply <= Math.max(total, moves.length) && total > moves.length; ply++) points.push({ ply, kind: 'pending', value: null, win: null });
  return { points, limit, band, analysed: moves.length, total: Math.max(total, moves.length), missing: points.filter((p) => p.kind === 'missing').map((p) => p.ply) };
}

/** Who stands better: 62 % and more of winning chances, as for the key moments. */
export const sideOf = (win: number | null): Side | '=' | null => (win === null ? null : win >= 62 ? 'w' : win <= 38 ? 'b' : '=');
const pov = (side: Side, win: number) => (side === 'w' ? win : 100 - win);
const loss = (m: AnalyzedMove) => Math.max(0, pov(m.color, m.winBefore) - pov(m.color, m.winAfter));
export const isMissed = (m: AnalyzedMove) => m.bestUci !== m.uci && (m.missedTactic || m.missedMate);

export interface Period { side: Side; from: number; to: number; }
export interface Dynamics {
  /** Share of evaluated positions where each side stood better, and balanced ones, in percent. */
  share: { w: number; b: number; eq: number; n: number };
  initiative: { side: Side; ply: number } | null;
  /** The advantage passed from one side to the other (possibly through a balanced stretch). */
  changes: { ply: number; to: Side }[];
  /** Stretches of at least 6 half-moves with the same side better. */
  periods: Period[];
  /** First position where each side was winning outright (90 % or a mate). */
  conclude: { side: Side; ply: number }[];
  /** Moves that threw away a winning position (80 % or more before, under 60 % after). */
  lostWins: { side: Side; ply: number }[];
  /** Single moves after which the other side stood better. */
  reversals: { side: Side; ply: number }[];
}

export function dynamics(curve: Curve, moves: AnalyzedMove[]): Dynamics {
  const pts = curve.points.filter((p) => p.win !== null);
  const sides = pts.map((p) => ({ ply: p.ply, s: sideOf(p.win)! }));
  const n = sides.length;
  const pct = (s: Side | '=') => (n ? Math.round((100 * sides.filter((x) => x.s === s).length) / n) : 0);
  const periods: Period[] = [];
  const runs: Period[] = [];
  for (let i = 0; i < sides.length; i++) {
    const s = sides[i].s, prev = runs[runs.length - 1];
    // a run is broken by any other side, or by a gap of unevaluated positions
    if (s !== '=' && prev && prev.side === s && sides[i - 1].s === s && sides[i - 1].ply === sides[i].ply - 1) prev.to = sides[i].ply;
    else if (s !== '=') runs.push({ side: s, from: sides[i].ply, to: sides[i].ply });
  }
  for (const r of runs) if (r.to - r.from + 1 >= 6) periods.push(r);
  const lasting = runs.find((r) => r.to - r.from + 1 >= 4);
  const changes: Dynamics['changes'] = [];
  let last: Side | null = null;
  for (const x of sides) if (x.s !== '=') { if (last && x.s !== last) changes.push({ ply: x.ply, to: x.s }); last = x.s; }
  const conclude: Dynamics['conclude'] = [];
  for (const side of ['w', 'b'] as const) {
    const p = pts.find((q) => pov(side, q.win!) >= 90 && q.ply > 0);
    if (p) conclude.push({ side, ply: p.ply });
  }
  const lostWins = moves.filter((m) => pov(m.color, m.winBefore) >= 80 && pov(m.color, m.winAfter) < 60 && known(m.after)).map((m) => ({ side: m.color, ply: m.ply }));
  const reversals = moves.filter((m) => known(m.before) && known(m.after)).flatMap((m) => {
    const a = sideOf(m.winBefore), b = sideOf(m.winAfter);
    return a !== '=' && b !== '=' && a !== b ? [{ side: m.color, ply: m.ply }] : [];
  });
  return { share: { w: pct('w'), b: pct('b'), eq: pct('='), n }, initiative: lasting ? { side: lasting.side, ply: lasting.from } : null, changes, periods, conclude, lostWins, reversals };
}

export interface Trait {
  key: 'tactical' | 'positional' | 'aggressive' | 'defensive' | 'balanced' | 'opportunist' | 'errors' | 'chances';
  label: string; met: boolean; value: number; threshold: number; unit: string; criterion: string; side?: Side; plies: number[];
}
export const MIN_PROFILE_PLIES = 16;

/**
 * The style of the game, from measurable criteria only. `outcome` is the winner, 'draw', or null when unknown.
 * Returns null under MIN_PROFILE_PLIES analysed half-moves: too little to say anything.
 */
export function gameProfile(moves: AnalyzedMove[], curve: Curve, outcome: Side | 'draw' | null): Trait[] | null {
  const ms = moves.filter((m) => known(m.before) && known(m.after));
  if (ms.length < MIN_PROFILE_PLIES) return null;
  const pc = (k: number, of: number) => (of ? Math.round((100 * k) / of) : 0);
  const S = { w: 'Blancs', b: 'Noirs' } as const;

  const tactical = ms.filter((m) => (m.gap ?? 0) >= 15 || m.missedTactic || m.missedMate || m.category === 'brilliant' || m.category === 'great');
  const calm = ms.filter((m) => Math.abs(m.winAfter - m.winBefore) < 3);
  const sharp = (['w', 'b'] as const).map((side) => {
    const own = ms.filter((m) => m.color === side), hits = own.filter((m) => /[+#x]/.test(m.san));
    return { side, value: pc(hits.length, own.length), plies: hits.map((m) => m.ply) };
  }).sort((a, b) => b.value - a.value)[0];
  const worse = (['w', 'b'] as const).map((side) => {
    const plies = curve.points.filter((p) => p.win !== null && p.ply > 0 && pov(side, p.win) <= 38).map((p) => p.ply);
    return { side, plies, held: outcome !== null && outcome !== (side === 'w' ? 'b' : 'w') };
  }).sort((a, b) => b.plies.length - a.plies.length)[0];
  const balanced = curve.points.filter((p) => p.win !== null && sideOf(p.win) === '=');
  const evaluated = curve.points.filter((p) => p.win !== null);
  const winner = outcome === 'w' || outcome === 'b' ? outcome : null;
  const low = winner ? evaluated.reduce<{ ply: number; win: number } | null>((a, p) => (!a || pov(winner, p.win!) < a.win ? { ply: p.ply, win: pov(winner, p.win!) } : a), null) : null;
  const bad = ms.filter((m) => m.category === 'mistake' || m.category === 'blunder');
  const missed = ms.filter(isMissed);

  return [
    { key: 'tactical', label: 'Tactique', value: pc(tactical.length, ms.length), threshold: 20, unit: '%', met: tactical.length >= 4 && pc(tactical.length, ms.length) >= 20,
      criterion: 'Coups où un seul coup tenait, où une tactique existait, ou classés brillant ou très bon.', plies: tactical.map((m) => m.ply) },
    { key: 'positional', label: 'Positionnel', value: pc(calm.length, ms.length), threshold: 75, unit: '%', met: pc(calm.length, ms.length) >= 75,
      criterion: 'Coups qui changent les chances de gain de moins de 3 points : une partie de manœuvres plutôt que de coups de force.', plies: [] },
    { key: 'aggressive', label: 'Offensif', value: sharp.value, threshold: 40, unit: '%', side: sharp.side, met: sharp.value >= 40 && sharp.plies.length >= 6,
      criterion: `Échecs et prises parmi les coups des ${S[sharp.side]}.`, plies: sharp.plies },
    { key: 'defensive', label: 'Défensif', value: worse.plies.length, threshold: 10, unit: ' demi-coups', side: worse.side, met: worse.plies.length >= 10 && worse.held,
      criterion: `Positions où les ${S[worse.side]} étaient moins bien (38 % de chances ou moins) sans perdre la partie.`, plies: worse.plies.slice(0, 1) },
    { key: 'balanced', label: 'Équilibré', value: pc(balanced.length, evaluated.length), threshold: 60, unit: '%', met: pc(balanced.length, evaluated.length) >= 60,
      criterion: 'Positions où aucun camp ne dépasse 62 % de chances de gain.', plies: [] },
    { key: 'opportunist', label: 'Opportuniste', value: low ? Math.round(low.win) : 100, threshold: 30, unit: ' %', side: winner ?? undefined, met: !!low && low.win <= 30,
      criterion: winner ? `Le vainqueur (${S[winner]}) est descendu à ce niveau de chances avant de l’emporter (seuil : 30 % ou moins).` : 'Seulement pour une partie gagnée.', plies: low && low.win <= 30 ? [low.ply] : [] },
    { key: 'errors', label: 'Dominée par les erreurs', value: bad.length, threshold: 4, unit: '', met: bad.length >= 4 && pc(bad.length, ms.length) >= 10,
      criterion: 'Erreurs et gaffes des deux camps (au moins 4 et 10 % des coups).', plies: bad.map((m) => m.ply) },
    { key: 'chances', label: 'Dominée par les occasions', value: missed.length, threshold: 3, unit: '', met: missed.length >= 3,
      criterion: 'Tactiques ou mats que le joueur au trait n’a pas joués.', plies: missed.map((m) => m.ply) },
  ];
}

export interface PhaseSide { moves: number; accuracy: number | null; counts: Record<Category, number>; missed: number; }
export interface PhaseReport { phase: Phase; from: number; to: number; plies: number; enough: boolean; w: PhaseSide; b: PhaseSide; winStart: number | null; winEnd: number | null; }
export const MIN_PHASE_PLIES = 6;

export function phaseReport(moves: AnalyzedMove[], curve: Curve): PhaseReport[] {
  return (['opening', 'middlegame', 'endgame'] as const).flatMap((phase) => {
    const ms = moves.filter((m) => m.phase === phase);
    if (!ms.length) return [];
    const from = ms[0].ply, to = ms[ms.length - 1].ply;
    const side = (c: Side): PhaseSide => {
      const own = ms.filter((m) => m.color === c);
      const counts = Object.fromEntries((['brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'] as Category[]).map((k) => [k, own.filter((m) => m.category === k).length])) as Record<Category, number>;
      return { moves: own.length, accuracy: own.length >= 2 ? accuracy(own) : null, counts, missed: own.filter(isMissed).length };
    };
    return [{ phase, from, to, plies: ms.length, enough: ms.length >= MIN_PHASE_PLIES, w: side('w'), b: side('b'), winStart: curve.points[from - 1]?.win ?? null, winEnd: curve.points[to]?.win ?? null }];
  });
}

/** The winner seen from White, from a game result given for the player's colour. */
export const outcomeOf = (result: 'win' | 'loss' | 'draw' | string, color: Side, unfinished?: boolean): Side | 'draw' | null =>
  unfinished ? null : result === 'draw' ? 'draw' : result === 'win' ? color : result === 'loss' ? (color === 'w' ? 'b' : 'w') : null;

/** The readout under the curve, in plain words. */
export function describePoint(p: CurvePoint | undefined): string {
  if (!p) return '';
  if (p.kind === 'pending') return 'Pas encore analysé';
  if (p.kind === 'missing') return 'Position non évaluée';
  if (p.kind === 'end') return `Échec et mat : les ${p.winner === 'w' ? 'Blancs' : 'Noirs'} gagnent`;
  if (p.kind === 'mate') return p.mate === 0 ? 'Mat sur l’échiquier' : `Mat en ${Math.abs(p.mate!)} pour les ${p.mate! > 0 ? 'Blancs' : 'Noirs'}`;
  const v = p.value!, s = sideOf(p.win);
  const where = s === '=' ? 'équilibre' : `${Math.abs(v) >= 4 ? 'avantage décisif' : Math.abs(v) >= 1.5 ? 'net avantage' : 'léger avantage'} ${s === 'w' ? 'blanc' : 'noir'}`;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}${p.clipped ? ' et plus' : ''} · ${where}`;
}

