import { useEffect, useRef, useState } from 'react';
import { DEPTHS, analyzeGame, formatScore, type DepthKey } from './analysis/analyze';
import { ApiError, fetchArchives, fetchMonth, fetchProfile, fetchStats, type Game, type Profile as ChessProfile, type Stats } from './api/chesscom';
import { parseFen } from './chess/chess';
import { parsePgn } from './chess/pgn';
import { Mascot } from './components/Mascot';
import { ErrorBox, Loading, Progress } from './components/ui';
import { createEngine, type Engine } from './engine/stockfish';
import { Compare } from './pages/Compare';
import { Games } from './pages/Games';
import { Home } from './pages/Home';
import { Profile } from './pages/Profile';
import { Review } from './pages/Review';
import type { Analyzed } from './stats/stats';
import { loadAnalyses, readList, saveAnalysis, writeList } from './storage/db';

interface Player { profile: ChessProfile; stats: Stats; archives: string[]; }
interface Job { index: number; count: number; done: number; total: number; label: string; }
const TABS = [['games', 'Parties'], ['profile', 'Profil'], ['compare', 'Comparer']] as const;
/** End of the month an archive URL covers, in seconds. */
const monthEnd = (url: string) => { const [y, m] = url.split('/').slice(-2).map(Number); return Date.UTC(y, m, 1) / 1000; };

function useHash() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const [parts, setParts] = useState(read);
  useEffect(() => { const on = () => { setParts(read()); scrollTo(0, 0); }; addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return parts;
}
const nav = (...p: string[]) => { location.hash = '/' + p.map(encodeURIComponent).join('/'); };

export function App() {
  const [username = '', tab = 'games', gameId = '', startPly = '0'] = useHash();
  const [player, setPlayer] = useState<Player | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [months, setMonths] = useState<string[]>([]);
  const [analyzed, setAnalyzed] = useState<Analyzed[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [favorites, setFavorites] = useState(() => readList('favorites'));
  const [retry, setRetry] = useState(0);
  const session = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const explorer = useRef<Promise<Engine> | null>(null);
  const searches = useRef<Promise<unknown>>(Promise.resolve());

  const addGames = (more: Game[]) => setGames((old) => [...new Map([...old, ...more].map((g) => [g.id, g])).values()].sort((a, b) => b.endTime - a.endTime));
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t); }, [toast]);

  useEffect(() => {
    const id = ++session.current;
    controller.current?.abort();
    setPlayer(null); setGames([]); setMonths([]); setAnalyzed([]); setError(''); setJob(null);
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
    })().catch((e) => id === session.current && setError(e instanceof ApiError ? e.message : 'Erreur inattendue pendant le chargement de ce joueur.'))
      .finally(() => id === session.current && setLoading(false));
  }, [username, retry]);

  const loadMonths = async (urls: string[]) => {
    const id = session.current;
    if (!urls.length) return;
    setLoading(true); setError('');
    try {
      for (const url of urls) {
        const more = await fetchMonth(url, username);
        if (id !== session.current) return;
        addGames(more); setMonths((m) => [...new Set([...m, url])]);
      }
    } catch (e) { if (id === session.current) setError((e as Error).message); }
    finally { if (id === session.current) setLoading(false); }
  };
  /** Loads the months covering the last `days` days, or six more months when null. */
  const need = (days: number | null) => {
    if (!player || loading) return;
    const missing = player.archives.filter((a) => !months.includes(a));
    void loadMonths(days === null ? missing.slice(0, 6) : missing.filter((a) => monthEnd(a) > Date.now() / 1000 - days * 86400));
  };

  const evaluate = async (fen: string) => {
    explorer.current ??= createEngine();
    let engine: Engine;
    try { engine = await explorer.current; } catch (e) { explorer.current = null; throw e; }
    // one search at a time on the shared exploration engine
    const run = () => engine.search(fen, DEPTHS.standard.depth, DEPTHS.standard.maxMs);
    const next = searches.current.then(run, run);
    searches.current = next.catch(() => undefined);
    const { lines, best } = await next;
    const sign = parseFen(fen).turn === 'w' ? 1 : -1, top = lines[0];
    if (!top) return { score: 'partie terminée', best: '' };
    return { score: formatScore(top.mate !== undefined ? { mate: top.mate * sign } : { cp: (top.cp ?? 0) * sign }), best };
  };

  const analyze = async (list: Game[], depth: DepthKey) => {
    const abort = new AbortController();
    controller.current = abort;
    let engine: Engine | undefined, finished = 0;
    setError(''); setToast(''); setJob({ index: 0, count: list.length, done: 0, total: 1, label: 'Je réveille Stockfish…' });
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
          finished++;
          setAnalyzed((old) => [...old.filter((a) => a.game.id !== game.id), { game, analysis }]);
          if (list.length === 1) nav(username, 'review', game.id);
        } catch (e) {
          if ((e as Error).name === 'AbortError') break;
          failed.push(`vs ${game.opponent} : ${(e as Error).message}`);
          engine.quit(); engine = await createEngine();
        }
      }
    } catch (e) { setError((e as Error).message); }
    finally {
      engine?.quit();
      if (controller.current === abort && !abort.signal.aborted) { setJob(null); if (finished) setToast(`${finished} partie(s) analysée(s). On regarde ?`); }
      if (failed.length) setError(failed.join(' · '));
    }
  };

  const fav = username && favorites.some((f) => f.toLowerCase() === username.toLowerCase());
  const toggleFav = () => { const next = fav ? favorites.filter((f) => f.toLowerCase() !== username.toLowerCase()) : [...favorites, username]; setFavorites(next); writeList('favorites', next); };
  const review = tab === 'review' ? analyzed.find((a) => a.game.id === gameId) : undefined;
  const open = (id: string, ply = 0) => nav(username, 'review', id, String(ply));

  return (
    <div className="mx-auto max-w-7xl px-3 pb-28 sm:px-6">
      <header className="flex items-center justify-between gap-2 py-3">
        <a href="#/" className="flex items-center gap-2 text-lg font-black tracking-tight"><Mascot mood="happy" head size={40} /><span>Chess<span className="text-violet">Scope</span></span></a>
        {username && <div className="flex gap-2"><button className="btn text-amber-300" aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={toggleFav}>{fav ? '★' : '☆'}</button><a href="#/" className="btn" aria-label="Changer de joueur">Changer</a></div>}
      </header>
      {username && player && <nav className="mb-4 flex border-b border-edge">{TABS.map(([t, l]) => <button key={t} className="tab" aria-selected={tab === t || (t === 'games' && tab === 'review')} onClick={() => nav(username, t)}>{l}</button>)}</nav>}
      {error && <div className="mb-3"><ErrorBox>{error} {username && !player && !loading && <button className="btn ml-2" onClick={() => setRetry(retry + 1)}>Réessayer</button>}</ErrorBox></div>}
      {!username ? <Home onSearch={(u) => nav(u)} /> : !player ? (loading && <Loading label={`Je cherche ${username} sur Chess.com…`} />) : (
        tab === 'profile' ? <Profile username={username} profile={player.profile} stats={player.stats} games={games} analyzed={analyzed} loading={loading} onNeed={need} onOpen={open} />
          : tab === 'compare' ? <Compare games={games} analyzed={analyzed} />
            : review ? <Review key={`${review.game.id}-${review.analysis.date}-${startPly}`} data={review} username={username} startPly={Number(startPly) || 0} busy={!!job} onBack={() => nav(username, 'games')} onReanalyze={(d) => analyze([review.game], d)} onEvaluate={evaluate} />
              : <Games games={games} analyzed={analyzed} archives={player.archives} loadedMonths={months} loading={loading} busy={!!job} onLoadMonth={(u) => loadMonths([u])} onAnalyze={analyze} onOpen={open} />
      )}
      {job && (
        <div className="card fixed inset-x-3 bottom-3 z-20 mx-auto flex max-w-xl items-center gap-3 !p-3 shadow-2xl" role="status">
          <Mascot mood="focused" size={52} />
          <div className="min-w-0 flex-1"><div className="mb-2 truncate text-sm">Partie {job.index + 1}/{job.count} · {job.label}{job.total > 1 && ` · ${job.done}/${job.total}`}</div><Progress value={(job.index + job.done / job.total) / job.count} /></div>
          <button className="btn !py-1" onClick={() => { controller.current?.abort(); setJob(null); }}>Annuler</button>
        </div>
      )}
      {toast && !job && (
        <button className="card pop fixed inset-x-3 bottom-3 z-20 mx-auto flex max-w-md cursor-pointer items-center gap-3 !p-3 text-left shadow-2xl" role="status" onClick={() => setToast('')}><Mascot mood="happy" size={52} />{toast}</button>
      )}
      <footer className="pt-10 text-center text-xs text-zinc-600">Non affilié à Chess.com. Parties issues de son API publique. Analyse par Stockfish (GPL-3.0).</footer>
    </div>
  );
}
