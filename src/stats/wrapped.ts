/**
 * NeuilleChess Wrapped: the year (or another period) told in a few screens. Every number comes from the loaded games
 * and their stored analyses; a screen without the data it needs is left out, and says why in the list of screens.
 * The same function will take centralised data later: it only needs games and analyses.
 */
import type { AnalyzedMove, Phase } from '../analysis/analyze';
import { openingFamily, type Game } from '../api/chesscom';
import type { Spot } from '../explore';
import { cellFor, type ReferenceFile } from '../references/model';
import { archetypes, type Archetype } from './archetypes';
import { activity, findings, ratedCadences, ratingHistory, vsOpponents, type Finding } from './progress';
import { factOf } from './series';
import { accuracy, groupBy, isError, mean, playerMoves, rate, record, type Analyzed } from './stats';
import { pov } from './style';
import { comparableGroup } from './comparable';

const DAY = 86400;
export interface Period { key: string; label: string; from: number; to: number; }
/** Calendar years that have games, plus "the last 12 months" and "everything", newest first. */
export function periods(games: Game[], now = Date.now() / 1000): Period[] {
  const years = [...new Set(games.map((g) => new Date(g.endTime * 1000).getFullYear()))].sort((a, b) => b - a);
  const first = games.length ? Math.min(...games.map((g) => g.endTime)) : now;
  return [
    ...years.map((y) => ({ key: String(y), label: String(y), from: new Date(y, 0, 1).getTime() / 1000, to: Math.min(now, new Date(y + 1, 0, 1).getTime() / 1000 - 1) })),
    { key: '365', label: '12 derniers mois', from: now - 365 * DAY, to: now },
    { key: 'all', label: 'Tout l’historique', from: first, to: now },
  ];
}
/** The current year when it has at least 10 games, otherwise the last 12 months. */
export function defaultPeriod(list: Period[], games: Game[]) {
  const year = list[0];
  return year && /^\d{4}$/.test(year.key) && games.filter((g) => g.endTime >= year.from && g.endTime <= year.to).length >= 10 ? year : list.find((p) => p.key === '365')!;
}

export interface Evidence { ids?: string[]; spots?: Spot[]; }
export interface Monthly { label: string; time: number; n: number; value: number | null; }
const monthKey = (t: number) => { const d = new Date(t * 1000); return new Date(d.getFullYear(), d.getMonth(), 1).getTime() / 1000; };
const monthLabel = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR', { month: 'short' });
function monthly<T>(items: T[], time: (x: T) => number, value: (l: T[]) => number | null): Monthly[] {
  const m = new Map<number, T[]>();
  for (const x of items) { const k = monthKey(time(x)); m.set(k, [...(m.get(k) ?? []), x]); }
  return [...m].sort((a, b) => a[0] - b[0]).map(([t, l]) => ({ time: t, label: monthLabel(t), n: l.length, value: value(l) }));
}
const score = (gs: Game[]) => rate(gs.reduce((s, g) => s + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0), gs.length);
const spot = (a: Analyzed, m: AnalyzedMove, what: string): Spot => ({ gameId: a.game.id, ply: m.ply, label: `${what} · vs ${a.game.opponent}, coup ${Math.ceil(m.ply / 2)}` });

export interface Wrapped {
  period: Period; games: number; analysed: number; finished: number;
  volume: { activeDays: number; spanDays: number; longestStreak: number; perWeek: number | null; busiest: { time: number; n: number; ids: string[] } | null; thinking: { hours: number; games: number } | null; grid: number[][]; topHour: number | null };
  results: { win: number; draw: number; loss: number; winRate: number | null; months: Monthly[]; halves: [number | null, number | null] | null; ids: Record<'win' | 'draw' | 'loss', string[]> };
  rating: { cadence: string; start: number; end: number; change: number | null; peak: { rating: number; time: number; id: string }; low: number; games: number; months: Monthly[] } | null;
  quality: { accuracy: number | null; cpLoss: number | null; months: Monthly[]; cpMonths: Monthly[]; record: { id: string; accuracy: number; opponent: string; result: Game['result'] } | null } | null;
  errors: { blunders: number; mistakes: number; inaccuracies: number; perGame: number; costliest: { spot: Spot; drop: number } | null; worstPhase: { phase: Phase; rate: number } | null } | null;
  games3: { best: { id: string; accuracy: number; opponent: string } | null; comeback: { id: string; low: number; result: Game['result']; opponent: string } | null; strongestWin: { id: string; opponentRating: number; opponent: string } | null; toughest: { id: string; accuracy: number; opponent: string } | null } | null;
  openings: { name: string; n: number; score: number | null; win: number; draw: number; loss: number; ids: string[] }[];
  colors: { w: { n: number; score: number | null; accuracy: number | null; ids: string[] }; b: { n: number; score: number | null; accuracy: number | null; ids: string[] } };
  phases: { phase: Phase; accuracy: number | null; errorRate: number | null; moves: number; spots: Spot[] }[] | null;
  findings: Finding[] | null;
  progression: { early: { accuracy: number | null; cpLoss: number | null; n: number }; late: { accuracy: number | null; cpLoss: number | null; n: number } } | null;
  habits: { cadences: { cadence: string; n: number }[]; weekdays: number[] };
  archetypes: Archetype[];
  comparison: { previous: { period: Period; games: number; analysed: number; winRate: number | null; accuracy: number | null; nowAccuracy: number | null; method: string | null } | null; opponents: ReturnType<typeof vsOpponents>; band: { cell: unknown } | { missing: string } };
}

export const MIN_ANALYSED = 5;

export function wrapped(allGames: Game[], allAnalyzed: Analyzed[], period: Period, reference: ReferenceFile | null = null): Wrapped {
  const inside = (t: number) => t >= period.from && t <= period.to;
  const games = allGames.filter((g) => inside(g.endTime)).sort((a, b) => a.endTime - b.endTime);
  const analysed = allAnalyzed.filter((a) => inside(a.game.endTime)).sort((a, b) => a.game.endTime - b.game.endTime);
  const finished = games.filter((g) => !g.unfinished);
  const enough = analysed.length >= MIN_ANALYSED;

  // volume and habits
  const act = activity(games, Math.max(period.from, games[0]?.endTime ?? period.from), Math.min(period.to, Date.now() / 1000));
  const busiest = act.days.reduce<{ time: number; n: number; ids: string[] } | null>((b, d) => (d.n && (!b || d.n > b.n) ? d : b), null);
  const spent = analysed.map((a) => playerMoves(a).map((m) => m.spent).filter((s): s is number => typeof s === 'number'));
  const clocked = spent.filter((l) => l.length > 0);
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const g of games) { const d = new Date(g.endTime * 1000); grid[(d.getDay() + 6) % 7][d.getHours()]++; }
  const hours = grid.reduce((h, row) => h.map((v, i) => v + row[i]), Array(24).fill(0) as number[]);
  const topHour = games.length >= 10 ? hours.indexOf(Math.max(...hours)) : null;

  // results
  const r = record(finished);
  const half = Math.floor(finished.length / 2);
  const ids = { win: finished.filter((g) => g.result === 'win').map((g) => g.id), draw: finished.filter((g) => g.result === 'draw').map((g) => g.id), loss: finished.filter((g) => g.result === 'loss').map((g) => g.id) };

  // rating: the most played rated cadence
  const main = ratedCadences(games)[0]?.cadence;
  const h = main ? ratingHistory(games, main) : null;
  const rating = h && h.points.length >= 2 ? {
    cadence: main!, start: h.first!, end: h.last!, change: h.change, peak: { rating: h.best!.rating, time: h.best!.time, id: h.best!.id }, low: h.worst!.rating, games: h.points.length,
    months: monthly(h.points, (p) => p.time, (l) => l.at(-1)!.rating),
  } : null;

  // quality
  const acc = (a: Analyzed) => factOf(a).accuracy;
  const scored = analysed.map((a) => ({ a, acc: acc(a), own: playerMoves(a).length })).filter((x) => x.acc !== null && x.own >= 20);
  const best = [...scored].filter((x) => x.a.game.result === 'win').sort((x, y) => y.acc! - x.acc!)[0];
  const quality = enough ? {
    accuracy: mean(analysed.map(acc).filter((x): x is number => x !== null)), cpLoss: mean(analysed.map((a) => factOf(a).cpLoss).filter((x): x is number => x !== null)),
    months: monthly(analysed, (a) => a.game.endTime, (l) => mean(l.map(acc).filter((x): x is number => x !== null))),
    cpMonths: monthly(analysed, (a) => a.game.endTime, (l) => mean(l.map((a) => factOf(a).cpLoss).filter((x): x is number => x !== null))),
    record: (() => { const top = [...scored].sort((x, y) => y.acc! - x.acc!)[0]; return top ? { id: top.a.game.id, accuracy: top.acc!, opponent: top.a.game.opponent, result: top.a.game.result } : null; })(),
  } : null;

  // errors
  const own = analysed.flatMap((a) => playerMoves(a).map((m) => ({ a, m })));
  const drop = (m: AnalyzedMove) => pov(m, m.winBefore) - pov(m, m.winAfter);
  const worst = own.filter((x) => x.m.category === 'blunder').sort((x, y) => drop(y.m) - drop(x.m))[0];
  const phaseRates = (['opening', 'middlegame', 'endgame'] as const).map((p) => { const l = own.filter((x) => x.m.phase === p); return { phase: p, l, rate: l.length >= 30 ? rate(l.filter((x) => isError(x.m)).length, l.length) : null }; });
  const worstPhase = phaseRates.filter((p) => p.rate !== null).sort((a, b) => b.rate! - a.rate!)[0];
  const count = (c: string) => own.filter((x) => x.m.category === c).length;
  const errors = enough ? {
    blunders: count('blunder'), mistakes: count('mistake'), inaccuracies: count('inaccuracy'), perGame: (count('blunder') + count('mistake')) / analysed.length,
    costliest: worst ? { spot: spot(worst.a, worst.m, 'Ta gaffe la plus chère'), drop: drop(worst.m) } : null,
    worstPhase: worstPhase ? { phase: worstPhase.phase, rate: worstPhase.rate! } : null,
  } : null;

  // memorable games
  const lows = analysed.filter((a) => !a.game.unfinished).map((a) => ({ a, low: Math.min(...playerMoves(a).map((m) => pov(m, m.winAfter))) })).filter((x) => Number.isFinite(x.low));
  const comeback = lows.filter((x) => x.a.game.result !== 'loss' && x.low <= 25).sort((x, y) => x.low - y.low)[0];
  const wins = finished.filter((g) => g.result === 'win' && g.opponentRating > 0).sort((a, b) => b.opponentRating - a.opponentRating)[0];
  const toughest = [...scored].sort((x, y) => x.acc! - y.acc!)[0];
  const games3 = games.length ? {
    best: best ? { id: best.a.game.id, accuracy: best.acc!, opponent: best.a.game.opponent } : null,
    comeback: comeback ? { id: comeback.a.game.id, low: comeback.low, result: comeback.a.game.result, opponent: comeback.a.game.opponent } : null,
    strongestWin: wins ? { id: wins.id, opponentRating: wins.opponentRating, opponent: wins.opponent } : null,
    toughest: enough && toughest ? { id: toughest.a.game.id, accuracy: toughest.acc!, opponent: toughest.a.game.opponent } : null,
  } : null;

  // openings, colours, phases
  const op = groupBy(games, (g) => openingFamily(g.opening)).filter(([, gs]) => gs.length >= 3).slice(0, 3).map(([name, gs]) =>
    ({ name, n: gs.length, score: score(gs.filter((g) => !g.unfinished)), win: gs.filter((g) => g.result === 'win').length, draw: gs.filter((g) => g.result === 'draw').length, loss: gs.filter((g) => g.result === 'loss').length, ids: gs.map((g) => g.id) }));
  const side = (c: 'w' | 'b') => { const gs = finished.filter((g) => g.color === c), an = analysed.filter((a) => a.game.color === c); return { n: gs.length, score: score(gs), accuracy: an.length >= 3 ? mean(an.map(acc).filter((x): x is number => x !== null)) : null, ids: gs.map((g) => g.id) }; };
  const phases = enough ? phaseRates.map((p) => ({ phase: p.phase, accuracy: p.l.length >= 30 ? accuracy(p.l.map((x) => x.m)) : null, errorRate: p.rate, moves: p.l.length, spots: p.l.filter((x) => isError(x.m)).slice(-30).map((x) => spot(x.a, x.m, 'Erreur')) })) : null;

  // progression inside the period: first third against last third of the analysed games
  // over time, only analyses made the same way (same engine, same depth, final) are compared
  const same = comparableGroup([...analysed, ...allAnalyzed.filter((a) => a.game.endTime >= period.from - (period.to - period.from) && a.game.endTime < period.from)]);
  const timeline = same.keep(analysed);
  const third = Math.floor(timeline.length / 3);
  const part = (l: Analyzed[]) => ({ accuracy: mean(l.map(acc).filter((x): x is number => x !== null)), cpLoss: mean(l.map((a) => factOf(a).cpLoss).filter((x): x is number => x !== null)), n: l.length });
  const progression = third >= MIN_ANALYSED ? { early: part(timeline.slice(0, third)), late: part(timeline.slice(-third)) } : null;

  // comparison: the period of the same length just before, my opponents, the rating band (only once validated)
  const len = period.to - period.from;
  const prevPeriod: Period = { key: 'prev', label: 'période précédente', from: period.from - len, to: period.from - 1 };
  const prevGames = allGames.filter((g) => g.endTime >= prevPeriod.from && g.endTime <= prevPeriod.to && !g.unfinished);
  const prevAn = same.keep(allAnalyzed.filter((a) => a.game.endTime >= prevPeriod.from && a.game.endTime <= prevPeriod.to));
  const nowAn = same.keep(analysed);
  const previous = period.key !== 'all' && prevGames.length >= 10 ? { period: prevPeriod, games: prevGames.length, analysed: prevAn.length, winRate: record(prevGames).winRate, accuracy: prevAn.length >= MIN_ANALYSED ? mean(prevAn.map(acc).filter((x): x is number => x !== null)) : null, nowAccuracy: nowAn.length >= MIN_ANALYSED ? mean(nowAn.map(acc).filter((x): x is number => x !== null)) : null, method: same.key } : null;

  return {
    period, games: games.length, analysed: analysed.length, finished: finished.length,
    volume: { activeDays: act.activeDays, spanDays: act.spanDays, longestStreak: act.longestStreak, perWeek: act.perWeek, busiest, thinking: clocked.length >= 3 ? { hours: clocked.flat().reduce((s, x) => s + x, 0) / 3600, games: clocked.length } : null, grid, topHour },
    results: { win: r.win, draw: r.draw, loss: r.loss, winRate: r.winRate, months: monthly(finished, (g) => g.endTime, (l) => record(l).winRate), halves: half >= 10 ? [record(finished.slice(0, half)).winRate, record(finished.slice(half)).winRate] : null, ids },
    rating, quality, errors, games3, openings: op, colors: { w: side('w'), b: side('b') }, phases,
    findings: findings(games, analysed), progression,
    habits: { cadences: act.cadences, weekdays: grid.map((row) => row.reduce((s, x) => s + x, 0)) },
    archetypes: archetypes(analysed),
    comparison: { previous, opponents: vsOpponents(analysed), band: cellFor(reference, rating?.end ?? null, rating?.cadence ?? '') },
  };
}
