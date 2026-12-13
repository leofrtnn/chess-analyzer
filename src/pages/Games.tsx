import { useMemo, useState } from 'react';
import { DEPTHS, type DepthKey } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import { Card, Empty, Select, Spinner } from '../components/ui';
import { accuracy, playerMoves, type Analyzed } from '../stats/stats';

const PAGE = 20;
const monthLabel = (url: string) => { const [y, m] = url.split('/').slice(-2); return new Date(Number(y), Number(m) - 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
export const date = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });

export function Games({ games, analyzed, archives, loadedMonths, loading, onLoadMonth, onAnalyze, onOpen, busy }: {
  games: Game[]; analyzed: Analyzed[]; archives: string[]; loadedMonths: string[]; loading: boolean; busy: boolean;
  onLoadMonth: (url: string) => void; onAnalyze: (g: Game[], d: DepthKey) => void; onOpen: (id: string) => void;
}) {
  const [month, setMonth] = useState('all');
  const [cadence, setCadence] = useState('all');
  const [result, setResult] = useState('all');
  const [color, setColor] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [depth, setDepth] = useState<DepthKey>('standard');
  const done = useMemo(() => new Map(analyzed.map((a) => [a.game.id, a])), [analyzed]);
  const list = games.filter((g) => {
    const d = new Date(g.endTime * 1000).toISOString().slice(0, 10);
    const [y, m] = d.split('-');
    return (month === 'all' || month.endsWith(`${y}/${m}`)) && (cadence === 'all' || g.timeClass === cadence) && (result === 'all' || g.result === result)
      && (color === 'all' || g.color === color) && (!from || d >= from) && (!to || d <= to);
  });
  const pages = Math.max(1, Math.ceil(list.length / PAGE)), current = Math.min(page, pages - 1);
  const next = archives.find((a) => !loadedMonths.includes(a));
  const chosen = games.filter((g) => selected.includes(g.id));
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(0); };

  return (
    <Card title={`Games (${list.length} shown, ${loadedMonths.length}/${archives.length} months loaded)`}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Select label="Month" value={month} onChange={(v) => { set(setMonth)(v); if (v !== 'all' && !loadedMonths.includes(v)) onLoadMonth(v); }} options={[['all', 'All loaded months'], ...archives.map((a): [string, string] => [a, monthLabel(a)])]} />
        <Select label="Time control" value={cadence} onChange={set(setCadence)} options={[['all', 'All cadences'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily']]} />
        <Select label="Result" value={result} onChange={set(setResult)} options={[['all', 'All results'], ['win', 'Wins'], ['loss', 'Losses'], ['draw', 'Draws']]} />
        <Select label="Color" value={color} onChange={set(setColor)} options={[['all', 'Both colors'], ['w', 'White'], ['b', 'Black']]} />
        <label className="flex items-center gap-1 text-xs text-zinc-500">From<input type="date" className="field !text-sm" value={from} onChange={(e) => set(setFrom)(e.target.value)} /></label>
        <label className="flex items-center gap-1 text-xs text-zinc-500">To<input type="date" className="field !text-sm" value={to} onChange={(e) => set(setTo)(e.target.value)} /></label>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select label="Analysis depth" value={depth} onChange={setDepth} options={Object.entries(DEPTHS).map(([k, v]): [DepthKey, string] => [k as DepthKey, `${v.label} (depth ${v.depth})`])} />
        <button className="btn btn-primary" disabled={!chosen.length || busy} onClick={() => { onAnalyze(chosen, depth); setSelected([]); }}>Analyze {chosen.length || ''} selected</button>
        <button className="btn" onClick={() => setSelected(list.filter((g) => !done.has(g.id)).slice(0, 10).map((g) => g.id))}>Select 10 latest unanalyzed</button>
        {selected.length > 0 && <button className="btn" onClick={() => setSelected([])}>Clear</button>}
      </div>
      {!list.length && !loading && <Empty>No game matches these filters in the loaded months.</Empty>}
      <ul className="space-y-2">
        {list.slice(current * PAGE, (current + 1) * PAGE).map((g) => {
          const a = done.get(g.id);
          return (
            <li key={g.id} className="flex items-center gap-3 rounded-xl border border-edge p-3 hover:border-violet/60">
              <input type="checkbox" className="size-5 accent-violet" aria-label={`Select game against ${g.opponent}`} checked={selected.includes(g.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, g.id] : selected.filter((x) => x !== g.id))} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                  <span title={g.color === 'w' ? 'You played White' : 'You played Black'} className={`size-3 rounded-sm border border-zinc-500 ${g.color === 'w' ? 'bg-white' : 'bg-black'}`} />
                  <span className="truncate">{g.opponent}</span><span className="font-normal text-zinc-500">({g.opponentRating})</span>
                  <span className={g.result === 'win' ? 'text-mint' : g.result === 'loss' ? 'text-rose-400' : 'text-zinc-400'}>{g.result.toUpperCase()}</span>
                </div>
                <div className="truncate text-xs text-zinc-500">{date(g.endTime)} · {g.timeClass} {g.timeControl} · you before: {g.ratingBefore ?? '—'} · {g.opening}</div>
              </div>
              {a ? <button className="btn" onClick={() => onOpen(g.id)}>Review {accuracy(playerMoves(a))?.toFixed(0)}%</button>
                : <button className="btn" disabled={busy} onClick={() => onAnalyze([g], depth)}>Analyze</button>}
            </li>
          );
        })}
      </ul>
      {loading && <Spinner label="Loading games from Chess.com…" />}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <button className="btn" disabled={current === 0} onClick={() => setPage(current - 1)}>‹</button>{current + 1} / {pages}
          <button className="btn" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>›</button>
        </div>
        {next && <button className="btn" disabled={loading} onClick={() => onLoadMonth(next)}>Load {monthLabel(next)}</button>}
      </div>
    </Card>
  );
}
