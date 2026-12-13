import { useState } from 'react';
import { CATEGORIES } from '../analysis/analyze';
import type { Game, Stats } from '../api/chesscom';
import { Bars, Heatmap, LineChart } from '../components/charts';
import { CAT, Card, Empty, Select, Stat } from '../components/ui';
import { coach, type Insight } from '../stats/coach';
import { accuracy, aggregate, fmt, groupBy, mean, openings, playerMoves, record, summarize, within, type Analyzed } from '../stats/stats';
import { date } from './Games';

export type Period = 'all' | '7' | '30' | '90' | '365';
const COLORS = ['#8b5cf6', '#3b82f6', '#34d399', '#f59e0b'];

export function Dashboard({ stats, games: allGames, analyzed: allAnalyzed, onOpen }: { stats: Stats; games: Game[]; analyzed: Analyzed[]; onOpen: (id: string) => void }) {
  const [period, setPeriod] = useState<Period>('all');
  const [cadence, setCadence] = useState('all');
  const games = (period === 'all' ? allGames : within(allGames, (g) => g.endTime, Number(period))).filter((g) => cadence === 'all' || g.timeClass === cadence);
  const ids = new Set(games.map((g) => g.id));
  const analyzed = allAnalyzed.filter((a) => ids.has(a.game.id)).sort((a, b) => a.game.endTime - b.game.endTime);
  const a = aggregate(analyzed), r = record(games), tips = coach(games, analyzed);
  const official = Object.entries(stats).filter(([k, v]) => k.startsWith('chess_') && v?.record);
  const totals = official.reduce((s, [, v]) => ({ w: s.w + v!.record!.win, l: s.l + v!.record!.loss, d: s.d + v!.record!.draw }), { w: 0, l: 0, d: 0 });
  const total = totals.w + totals.l + totals.d;
  const chrono = [...games].sort((x, y) => x.endTime - y.endTime);
  const classes = groupBy(chrono.filter((g) => g.rated), (g) => g.timeClass);
  const ops = openings(games, analyzed);
  const best = ops.filter((o) => o.total >= 3).sort((x, y) => y.score! - x.score!).slice(0, 5);
  const span = (from: number, to: number) => {
    const gs = within(allGames, (g) => g.endTime, from, to), an = within(allAnalyzed, (x) => x.game.endTime, from, to);
    const s = summarize(an.flatMap(playerMoves));
    return { games: gs.length, winRate: record(gs).winRate, analyzed: an.length, accuracy: s.accuracy, errorRate: s.errorRate };
  };
  const now = span(30, 0), prev = span(60, 30);
  const labels = analyzed.map((x) => date(x.game.endTime));

  const insights = (title: string, list: Insight[], color: string) => (
    <Card title={title}>
      {!list.length && <p className="text-sm text-zinc-500">Nothing stands out yet with enough evidence.</p>}
      <ul className="space-y-3">{list.map((i) => <li key={i.title} className="border-l-2 pl-3" style={{ borderColor: color }}><b className="text-sm">{i.title}</b><p className="text-xs text-zinc-400">{i.detail}</p>{i.exercise && <p className="mt-1 text-xs text-electric">Exercise: {i.exercise}</p>}</li>)}</ul>
    </Card>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Select label="Period" value={period} onChange={setPeriod} options={[['all', 'All loaded'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last year']]} />
        <Select label="Cadence" value={cadence} onChange={setCadence} options={[['all', 'All cadences'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily']]} />
        <p className="self-center text-xs text-zinc-500">{games.length} loaded games, {analyzed.length} analyzed. Load more months in Games to widen the sample.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Games on Chess.com (all time)" value={total || '—'} hint={total ? `${totals.w}W · ${totals.d}D · ${totals.l}L` : undefined} />
        <Stat label="All-time win rate" value={total ? fmt((100 * totals.w) / total, '%') : '—'} />
        <Stat label="Win rate (selection)" value={fmt(r.winRate, '%')} hint={`${r.win}W · ${r.draw}D · ${r.loss}L`} color="#34d399" />
        <Stat label="Average accuracy per game" value={fmt(mean(analyzed.map((x) => accuracy(playerMoves(x))).filter((v): v is number => v !== null)), '%')} hint={`${analyzed.length} analyzed games`} color="#8b5cf6" />
      </div>
      <Card title="Rating evolution" note="Post-game ratings from the loaded games.">
        <div className="grid gap-4 md:grid-cols-2">
          {classes.filter(([, g]) => g.length > 1).map(([k, g], i) => <LineChart key={k} series={[{ name: k, color: COLORS[i % 4], values: g.map((x) => x.rating) }]} labels={g.map((x) => date(x.endTime))} />)}
        </div>
        {!classes.some(([, g]) => g.length > 1) && <Empty>Need at least two rated games of one cadence.</Empty>}
      </Card>
      <Card title="Last 30 days vs the 30 before" note="Only loaded and analyzed games count.">
        <table className="w-full text-sm tabular-nums"><thead><tr className="text-zinc-500"><th /><th className="text-right">Last 30d</th><th className="text-right">Previous</th></tr></thead><tbody>
          {([['Games', now.games, prev.games, 0, ''], ['Win rate', now.winRate, prev.winRate, 1, '%'], ['Analyzed games', now.analyzed, prev.analyzed, 0, ''], ['Accuracy', now.accuracy, prev.accuracy, 1, '%'], ['Error rate', now.errorRate, prev.errorRate, 1, '%']] as const)
            .map(([l, x, y, d, u]) => <tr key={l}><td>{l}</td><td className="text-right">{fmt(x, u, d)}</td><td className="text-right text-zinc-400">{fmt(y, u, d)}</td></tr>)}
        </tbody></table>
      </Card>

      <h2 className="pt-4 text-2xl font-bold">Your Chess Coach</h2>
      {!tips.enough ? <Empty>Analyze at least 3 games to get reliable advice. Opening results below already use every loaded game.</Empty> : null}
      <div className="grid gap-4 md:grid-cols-2">{insights('Main weaknesses', tips.weaknesses, '#f43f5e')}{insights('Main strengths', tips.strengths, '#34d399')}</div>
      {tips.review.length > 0 && <Card title="Games to review first"><div className="space-y-2">{tips.review.map((x) => <button key={x.game.id} className="btn flex w-full justify-between" onClick={() => onOpen(x.game.id)}><span className="truncate">vs {x.game.opponent} · {date(x.game.endTime)}</span><span className="text-rose-300">{x.blunders} blunder(s) · {x.acc.toFixed(0)}%</span></button>)}</div></Card>}

      <h2 className="pt-4 text-2xl font-bold">Engine statistics</h2>
      {!analyzed.length ? <Empty>No analyzed game in this selection. Go to Games, select some and run the analysis.</Empty> : (
        <>
          {analyzed.length < 5 && <p className="text-sm text-amber-300">Small sample ({analyzed.length} game(s)): read these figures with caution.</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Accuracy (all moves)" value={fmt(a.accuracy, '%')} />
            <Stat label="With White" value={fmt(a.white.accuracy, '%')} hint={`${a.white.n} moves`} />
            <Stat label="With Black" value={fmt(a.black.accuracy, '%')} hint={`${a.black.n} moves`} />
            <Stat label="Avg. centipawn loss" value={fmt(a.acpl, '', 0)} />
            <Stat label="Optimal move rate" value={fmt(a.optimalRate, '%')} />
            <Stat label="Winning games converted" value={fmt(a.conversion.rate, '%', 0)} hint={`${a.conversion.n} games reached 80%+`} />
            <Stat label="Difficult games saved" value={fmt(a.defence.rate, '%', 0)} hint={`${a.defence.n} games fell to 20% or less`} />
            <Stat label="Endgame win rate" value={fmt(a.endgame.rate, '%', 0)} hint={`${a.endgame.n} games reached an endgame`} />
            <Stat label="Missed tactics" value={a.missedTactics} />
            <Stat label="Missed mates" value={a.missedMates} />
            <Stat label="Errors when winning" value={fmt(a.winningPositions.rate, '%')} hint={`${a.winningPositions.errors}/${a.winningPositions.n} moves`} />
            <Stat label="Errors when equal" value={fmt(a.equalPositions.rate, '%')} hint={`${a.equalPositions.errors}/${a.equalPositions.n} moves`} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Move categories"><Bars rows={[{ label: '', values: CATEGORIES.map((c) => ({ value: a.counts[c], color: CAT[c].color, name: CAT[c].label })) }]} /></Card>
            <Card title="By game phase" note="Advantage = average change in winning chances per move.">
              <div className="overflow-x-auto"><table className="w-full text-xs tabular-nums"><thead><tr className="text-zinc-500"><th /><th>Acc.</th><th>Errors</th><th>Optimal</th><th>CPL</th><th>Adv.</th></tr></thead><tbody>
                {a.phases.map((p) => <tr key={p.phase} className="text-center"><td className="py-1 text-left capitalize">{p.phase}</td><td>{fmt(p.accuracy, '%')}</td><td>{p.n ? p.errors : '—'}</td><td>{fmt(p.optimalRate, '%', 0)}</td><td>{fmt(p.acpl, '', 0)}</td><td>{fmt(p.advantage)}</td></tr>)}
              </tbody></table></div>
            </Card>
            <Card title="Accuracy over time"><LineChart series={[{ name: 'Accuracy', color: '#8b5cf6', values: analyzed.map((x) => accuracy(playerMoves(x))) }]} labels={labels} min={0} max={100} unit="%" /></Card>
            <Card title="Mistakes and blunders per game"><LineChart series={[{ name: 'Errors', color: '#f43f5e', values: analyzed.map((x) => summarize(playerMoves(x)).errors) }]} labels={labels} min={0} /></Card>
            <Card title="White vs Black"><Bars max={100} unit="%" rows={[{ label: 'Accuracy', values: [{ value: a.white.accuracy, color: '#e5e7eb', name: 'White' }, { value: a.black.accuracy, color: '#8b5cf6', name: 'Black' }] }, { label: 'Optimal moves', values: [{ value: a.white.optimalRate, color: '#e5e7eb', name: 'White' }, { value: a.black.optimalRate, color: '#8b5cf6', name: 'Black' }] }]} /></Card>
            <Card title="Error heatmap (destination squares)"><Heatmap values={a.heat} /></Card>
            <Card title="Performance by cadence" note="Accuracy uses analyzed games only."><Bars max={100} unit="%" rows={groupBy(games, (g) => g.timeClass).map(([k, gs]) => ({ label: `${k} (${gs.length} games)`, values: [{ value: record(gs).winRate, color: '#34d399', name: 'wins' }, { value: summarize(analyzed.filter((x) => x.game.timeClass === k).flatMap(playerMoves)).accuracy, color: '#8b5cf6', name: 'acc.' }] }))} /></Card>
            <Card title="Fast vs considered moves" note="Based on PGN clock times. Fast: under 5s. Considered: 15s or more.">
              {a.fast.n + a.slow.n === 0 ? <Empty>No clock data in these games.</Empty> : <Bars max={100} unit="%" rows={[{ label: `Fast (${a.fast.n} moves)`, values: [{ value: a.fast.accuracy, color: '#3b82f6', name: 'acc.' }, { value: a.fast.errorRate, color: '#f43f5e', name: 'errors' }] }, { label: `Considered (${a.slow.n} moves)`, values: [{ value: a.slow.accuracy, color: '#3b82f6', name: 'acc.' }, { value: a.slow.errorRate, color: '#f43f5e', name: 'errors' }] }]} />}
            </Card>
          </div>
        </>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {([['Favorite openings', ops.slice(0, 5)], ['Best performing openings (3+ games)', best]] as const).map(([title, list]) => (
          <Card key={title} title={title}>
            {!list.length ? <Empty>Not enough games.</Empty> : <table className="w-full text-sm tabular-nums"><thead><tr className="text-xs text-zinc-500"><th className="text-left">Opening</th><th>Games</th><th>Score</th><th>Acc.</th></tr></thead><tbody>
              {list.map((o) => <tr key={o.name} className="text-center"><td className="py-1 text-left">{o.name}</td><td>{o.total}</td><td>{fmt(o.score, '%', 0)}</td><td>{fmt(o.accuracy, '%', 0)}</td></tr>)}
            </tbody></table>}
          </Card>
        ))}
      </div>
    </div>
  );
}
