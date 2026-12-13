import type { Game } from '../api/chesscom';
import { accuracy, aggregate, openings, playerMoves, fmt, type Analyzed } from './stats';

export interface Insight { title: string; detail: string; exercise?: string; severity: number; }

/** Rule-based advice. Every sentence quotes the figure and sample size it comes from. */
export function coach(games: Game[], analyzed: Analyzed[]) {
  const a = aggregate(analyzed);
  const weak: Insight[] = [], strong: Insight[] = [];
  if (a.games >= 3 && a.accuracy !== null) {
    for (const p of a.phases) {
      if (p.n < 15 || p.accuracy === null) continue;
      const diff = p.accuracy - a.accuracy;
      const detail = `${fmt(p.accuracy, '%')} accuracy over ${p.n} moves, against ${fmt(a.accuracy, '%')} overall.`;
      if (diff <= -3) weak.push({ title: `Your ${p.phase} play is lagging`, detail, severity: -diff,
        exercise: p.phase === 'endgame' ? 'Drill king-and-pawn and rook endings, then replay your endgames against the engine line.'
          : p.phase === 'opening' ? 'Review the first 10 moves of your two most played openings and note where you leave the best line.'
            : 'Before each middlegame move, list checks, captures and threats for both sides.' });
      if (diff >= 3) strong.push({ title: `Strong ${p.phase}`, detail, severity: diff });
    }
    const judge = (r: { n: number; rate: number | null }, min: number, low: number, high: number, bad: Insight, good: Insight) => {
      if (r.n < min || r.rate === null) return;
      if (r.rate < low) weak.push({ ...bad, severity: (low - r.rate) / 4 + 3 });
      if (r.rate >= high) strong.push({ ...good, severity: (r.rate - high) / 4 + 3 });
    };
    judge(a.conversion, 3, 70, 85,
      { title: 'Winning positions slip away', detail: `You won ${fmt(a.conversion.rate, '%', 0)} of the ${a.conversion.n} games where you were clearly winning.`, exercise: 'When ahead, trade pieces and check your opponent’s forcing replies before every move.', severity: 0 },
      { title: 'Clinical conversion', detail: `You won ${fmt(a.conversion.rate, '%', 0)} of ${a.conversion.n} clearly winning games.`, severity: 0 });
    judge(a.defence, 3, 10, 30,
      { title: 'Hard positions collapse', detail: `You saved ${fmt(a.defence.rate, '%', 0)} of ${a.defence.n} clearly worse games.`, exercise: 'In bad positions, look for perpetual checks, fortresses and the move that keeps the most pieces active.', severity: 0 },
      { title: 'Resilient defender', detail: `You saved ${fmt(a.defence.rate, '%', 0)} of ${a.defence.n} clearly worse games.`, severity: 0 });
    const tactics = a.missedTactics / a.games;
    if (tactics >= 1) weak.push({ title: 'Tactical chances go unnoticed', detail: `${a.missedTactics} missed captures or checks in ${a.games} games.`, exercise: 'Solve 10–15 tactics puzzles a day, calculating to the end before moving.', severity: tactics * 3 });
    else if (tactics <= 0.3 && a.games >= 5) strong.push({ title: 'Sharp tactical eye', detail: `Only ${a.missedTactics} missed tactics in ${a.games} games.`, severity: 3 });
    if (a.missedMates) weak.push({ title: 'Missed checkmates', detail: `${a.missedMates} forced mate(s) not played.`, exercise: 'Practise mate-in-2 and mate-in-3 puzzles.', severity: a.missedMates * 2 });
    if (a.fast.n >= 20 && a.slow.n >= 10 && a.fast.errorRate! - a.slow.errorRate! >= 4)
      weak.push({ title: 'Fast moves cost you', detail: `${fmt(a.fast.errorRate, '%')} errors on moves under 5s (${a.fast.n}), ${fmt(a.slow.errorRate, '%')} above 15s (${a.slow.n}).`, exercise: 'Play a slower time control and take one safety check before moving.', severity: a.fast.errorRate! - a.slow.errorRate! });
    for (const [c, s, other] of [['White', a.white, a.black], ['Black', a.black, a.white]] as const)
      if (s.n >= 30 && other.n >= 30 && s.accuracy! - other.accuracy! >= 4)
        strong.push({ title: `Comfortable with ${c}`, detail: `${fmt(s.accuracy, '%')} accuracy with ${c}, ${fmt(other.accuracy, '%')} with the other colour.`, severity: s.accuracy! - other.accuracy! });
  }
  for (const o of openings(games, analyzed)) {
    if (o.total < 4 || o.score === null) continue;
    const detail = `${o.win}W ${o.draw}D ${o.loss}L in ${o.total} loaded games.`;
    if (o.score >= 60) strong.push({ title: `The ${o.name} works for you`, detail, severity: (o.score - 50) / 8 });
    if (o.score <= 38) weak.push({ title: `The ${o.name} is costing points`, detail, exercise: `Study the main plans of the ${o.name} and analyze your last losses in it.`, severity: (50 - o.score) / 8 });
  }
  const top = (l: Insight[]) => l.sort((x, y) => y.severity - x.severity).slice(0, 3);
  const review = [...analyzed]
    .map((x) => ({ ...x, blunders: playerMoves(x).filter((m) => m.category === 'blunder').length, acc: accuracy(playerMoves(x)) ?? 100 }))
    .filter((x) => x.blunders > 0 || x.game.result === 'loss')
    .sort((x, y) => y.blunders - x.blunders || x.acc - y.acc).slice(0, 4);
  return { weaknesses: top(weak), strengths: top(strong), review, enough: a.games >= 3 };
}
