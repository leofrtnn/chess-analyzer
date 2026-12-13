import { useEffect, useRef, useState } from 'react';
import { analyzeGame, type DepthKey } from './analysis/analyze';
import { ApiError, fetchArchives, fetchMonth, fetchProfile, fetchStats, type Game, type Profile, type Stats } from './api/chesscom';
import { parsePgn } from './chess/pgn';
import { ErrorBox, Progress, Spinner } from './components/ui';
import { createEngine, type Engine } from './engine/stockfish';
import { Compare } from './pages/Compare';
import { Dashboard } from './pages/Dashboard';
import { Games } from './pages/Games';
import { Home } from './pages/Home';
import { Review } from './pages/Review';
import type { Analyzed } from './stats/stats';
import { loadAnalyses, readList, saveAnalysis, writeList } from './storage/db';

interface Player { profile: Profile; stats: Stats; archives: string[]; }
interface Job { index: number; count: number; done: number; total: number; label: string; }
const TABS = ['games', 'dashboard', 'compare'] as const;

function useHash() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const [parts, setParts] = useState(read);
  useEffect(() => { const on = () => { setParts(read()); scrollTo(0, 0); }; addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return parts;
}
const nav = (...p: string[]) => { location.hash = '/' + p.map(encodeURIComponent).join('/'); };

export function App() {
  const [, username = '', tab = 'games', gameId = ''] = ['', ...useHash()].slice(0, 4);
  const [player, setPlayer] = useState<Player | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [months, setMonths] = useState<string[]>([]);
  const [analyzed, setAnalyzed] = useState<Analyzed[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [favorites, setFavorites] = useState(() => readList('favorites'));
  const [retry, setRetry] = useState(0);
  const session = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const addGames = (more: Game[]) => setGames((old) => [...new Map([...old, ...more].map((g) => [g.id, g])).values()].sort((a, b) => b.endTime - a.endTime));

  useEffect(() => {
    const id = ++session.current;
    controller.current?.abort();
    setPlayer(null); setGames([]); setMonths([]); setAnalyzed([]); setError('');
    if (!username) return;
    setLoading(true);
    (async () => {
      const profile = await fetchProfile(username);
      const stats = await fetchStats(username);
      const archives = await fetchArchives(username);
      const saved = await loadAnalyses(username);
      if (id !== session.current) return;
      setPlayer({ profile, stats, archives });
      setAnalyzed(saved.map(({ game, analysis }) => ({ game, analysis })));
      addGames(saved.map((s) => s.game));
      writeList('recent', [username, ...readList('recent').filter((u) => u.toLowerCase() !== username.toLowerCase())].slice(0, 6));
      // three months are enough to compare the last 30 days with the 30 before
      for (const url of archives.slice(0, 3)) {
        const month = await fetchMonth(url, username);
        if (id !== session.current) return;
        addGames(month); setMonths((m) => [...m, url]);
      }
    })().catch((e) => id === session.current && setError(e instanceof ApiError ? e.message : 'Unexpected error while loading this player.'))
      .finally(() => id === session.current && setLoading(false));
  }, [username, retry]);

  const loadMonth = async (url: string) => {
    const id = session.current;
    setLoading(true); setError('');
    try {
      const more = await fetchMonth(url, username);
      if (id === session.current) { addGames(more); setMonths((m) => [...new Set([...m, url])]); }
    } catch (e) { if (id === session.current) setError((e as Error).message); }
    finally { if (id === session.current) setLoading(false); }
  };

  const analyze = async (list: Game[], depth: DepthKey) => {
    const abort = new AbortController();
    controller.current = abort;
    let engine: Engine | undefined;
    setError(''); setJob({ index: 0, count: list.length, done: 0, total: 1, label: 'Loading Stockfish…' });
    const failed: string[] = [];
    try {
      engine = await createEngine();
      for (const [index, game] of list.entries()) {
        if (abort.signal.aborted) break;
        try {
          const analysis = await analyzeGame(engine, parsePgn(game.pgn, game.timeControl), depth,
            (done, total) => setJob({ index, count: list.length, done, total, label: `vs ${game.opponent}` }), abort.signal);
          await saveAnalysis(username, game, analysis);
          if (abort.signal.aborted) break;
          setAnalyzed((old) => [...old.filter((a) => a.game.id !== game.id), { game, analysis }]);
          if (list.length === 1) nav(username, 'review', game.id);
        } catch (e) {
          if ((e as Error).name === 'AbortError') break;
          failed.push(`vs ${game.opponent}: ${(e as Error).message}`);
          engine.quit(); engine = await createEngine();
        }
      }
    } catch (e) { setError((e as Error).message); }
    finally { engine?.quit(); if (controller.current === abort) setJob(null); if (failed.length) setError(failed.join(' · ')); }
  };

  const fav = username && favorites.some((f) => f.toLowerCase() === username.toLowerCase());
  const toggleFav = () => { const next = fav ? favorites.filter((f) => f.toLowerCase() !== username.toLowerCase()) : [...favorites, username]; setFavorites(next); writeList('favorites', next); };
  const review = tab === 'review' ? analyzed.find((a) => a.game.id === gameId) : undefined;

  return (
    <div className="mx-auto max-w-6xl px-3 pb-24 sm:px-6">
      <header className="flex items-center justify-between py-4">
        <a href="#/" className="flex items-center gap-2 font-black tracking-tight">
          <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#8b5cf6" /><path d="M6 23l6-8 5 4 8-11" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /><circle cx="25" cy="8" r="3.5" fill="#34d399" /></svg>
          Ply<span className="text-violet">Scope</span>
        </a>
        {username && <a href="#/" className="btn">New search</a>}
      </header>
      {error && <div className="mb-3"><ErrorBox>{error} {username && !player && !loading && <button className="btn ml-2" onClick={() => setRetry(retry + 1)}>Retry</button>}</ErrorBox></div>}
      {!username ? <Home onSearch={(u) => nav(u)} /> : !player ? (loading && <Spinner label={`Looking up ${username} on Chess.com…`} />) : (
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center gap-4">
            {player.profile.avatar ? <img src={player.profile.avatar} alt="" className="size-16 rounded-2xl object-cover" /> : <div className="flex size-16 items-center justify-center rounded-2xl bg-edge text-2xl font-bold">{username[0]?.toUpperCase()}</div>}
            <div className="mr-auto min-w-0"><a href={player.profile.url} target="_blank" rel="noreferrer" className="text-xl font-bold">{player.profile.title && <span className="text-amber-400">{player.profile.title} </span>}{player.profile.url.split('/').pop() || username}</a>
              <button className="ml-2 text-xl text-amber-300" aria-label={fav ? 'Remove from favorites' : 'Add to favorites'} onClick={toggleFav}>{fav ? '★' : '☆'}</button></div>
            <div className="grid w-full grid-cols-4 gap-4 sm:w-auto">{(['chess_bullet', 'chess_blitz', 'chess_rapid', 'chess_daily'] as const).map((k) => (
              <div key={k} className="text-center"><div className="text-xs capitalize text-zinc-500">{k.slice(6)}</div><div className="text-lg font-bold tabular-nums">{player.stats[k]?.last?.rating ?? '—'}</div></div>
            ))}</div>
          </div>
          <nav className="flex gap-2">{TABS.map((t) => <button key={t} className={`btn capitalize ${tab === t ? 'btn-primary' : ''}`} onClick={() => nav(username, t)}>{t}</button>)}</nav>
          {tab === 'dashboard' ? <Dashboard stats={player.stats} games={games} analyzed={analyzed} onOpen={(id) => nav(username, 'review', id)} />
            : tab === 'compare' ? <Compare games={games} analyzed={analyzed} />
              : review ? <Review key={review.game.id + review.analysis.date} data={review} username={username} busy={!!job} onBack={() => nav(username, 'games')} onReanalyze={(d) => analyze([review.game], d)} />
                : <Games games={games} analyzed={analyzed} archives={player.archives} loadedMonths={months} loading={loading} busy={!!job} onLoadMonth={loadMonth} onAnalyze={analyze} onOpen={(id) => nav(username, 'review', id)} />}
        </div>
      )}
      {job && (
        <div className="fixed inset-x-3 bottom-3 z-10 mx-auto max-w-xl card shadow-2xl" role="status">
          <div className="mb-2 flex items-center justify-between gap-2 text-sm"><span className="truncate">Game {job.index + 1}/{job.count} · {job.label}{job.total > 1 && ` · position ${job.done}/${job.total}`}</span><button className="btn !py-1" onClick={() => { controller.current?.abort(); setJob(null); }}>Cancel</button></div>
          <Progress value={(job.index + job.done / job.total) / job.count} />
        </div>
      )}
      <footer className="pt-10 text-center text-xs text-zinc-600">Not affiliated with Chess.com. Games come from its public API. Analysis by Stockfish (GPL-3.0).</footer>
    </div>
  );
}
