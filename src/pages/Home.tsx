import { useEffect, useState } from 'react';
import { Board } from '../components/Board';
import { Card, CAT } from '../components/ui';
import { readList, recentAnalyses, type Saved } from '../storage/db';

const FEATURES = [
  ['Move-by-move engine review', 'Stockfish runs in your browser and grades every move, with best lines and arrows.'],
  ['Deep statistics', 'Phases, conversion, defence, missed mates, openings, time usage and an error heatmap.'],
  ['Your Chess Coach', 'Three weaknesses and three strengths, each backed by a number from your own games.'],
  ['Compare anything', 'Two games, two periods, or White against Black.'],
];

export function Home({ onSearch }: { onSearch: (u: string) => void }) {
  const [name, setName] = useState('');
  const [past, setPast] = useState<Saved[]>([]);
  useEffect(() => { recentAnalyses().then(setPast); }, []);
  const recent = readList('recent'), favorites = readList('favorites');
  return (
    <div className="space-y-10">
      <div className="grid items-center gap-8 pt-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="rise">
          <h1 className="text-4xl font-black tracking-tight sm:text-6xl">Understand Every Move.<br /><span className="bg-gradient-to-r from-violet via-electric to-mint bg-clip-text text-transparent">Master Every Game.</span></h1>
          <p className="mt-4 max-w-xl text-zinc-400">Enter a Chess.com username to load real games and analyze them with Stockfish, on your own device. No account needed.</p>
          <form className="mt-6 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSearch(name.trim()); }}>
            <input className="field flex-1" placeholder="Chess.com username" aria-label="Chess.com username" autoCapitalize="none" autoCorrect="off" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-primary !py-3" disabled={!name.trim()}>Analyze my games</button>
          </form>
          {[['★ Favorites', favorites], ['Recent', recent]].map(([label, list]) => (list as string[]).length > 0 && (
            <div key={label as string} className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">{label as string}
              {(list as string[]).map((u) => <button key={u} className="btn !py-1 !text-xs" onClick={() => onSearch(u)}>{u}</button>)}
            </div>
          ))}
        </div>
        <Card title="Example of a move review (illustration, not your data)">
          <div className="mx-auto max-w-sm"><Board fen="r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4" flipped={false} arrows={[{ uci: 'h5f7', color: '#34d399' }]} /></div>
          <div className="mt-3 flex items-center justify-between text-sm"><span style={{ color: CAT.best.color }}>★ Qxf7# is the best move</span><span className="text-zinc-500">mate in 1</span></div>
        </Card>
      </div>
      {past.length > 0 && (
        <Card title="Recent analyses on this device">
          <div className="space-y-2">{past.map((p) => <a key={p.id} className="btn flex justify-between gap-2" href={`#/${encodeURIComponent(p.username)}/review/${encodeURIComponent(p.game.id)}`}><span className="truncate">{p.username} vs {p.game.opponent}</span><span className="text-zinc-500">{new Date(p.analysis.date).toLocaleDateString('en-GB')}</span></a>)}</div>
        </Card>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{FEATURES.map(([t, d]) => <Card key={t}><h3 className="font-semibold">{t}</h3><p className="mt-1 text-sm text-zinc-400">{d}</p></Card>)}</div>
    </div>
  );
}
