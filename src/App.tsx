import { useEffect, useMemo, useRef, useState } from 'react';
import type { Analysis, DepthKey } from './analysis/analyze';
import { analyzeProgressive, precompute, type Progress as JobProgress } from './analysis/progressive';
import { ApiError, fetchArchives, fetchMonth, fetchProfile, fetchStats, type Game, type Profile as ChessProfile, type Stats } from './api/chesscom';
import { parsePgn } from './chess/pgn';
import { Mascot } from './components/Mascot';
import { ErrorBox, Loading, Progress } from './components/ui';
import { PRIORITY, createScheduler, type Scheduler } from './engine/scheduler';
import { createEngine } from './engine/stockfish';
import { LOCAL_OWNER } from './library/import';
import { fingerprint } from './library/pgnfile';
import { onServerAnalysis, shareGames } from './library/server';
import { Compare } from './pages/Compare';
import { Games } from './pages/Games';
import { Global } from './pages/Global';
import { Home } from './pages/Home';
import { Import } from './pages/Import';
import { Profile } from './pages/Profile';
import { Review } from './pages/Review';
import type { Analyzed } from './stats/stats';
import { addGames, better, loadLibrary, positionStore, readList, saveResult, setStatus, writeList, type Row, type Status } from './storage/db';

interface Player { profile: ChessProfile; stats: Stats; archives: string[]; }
interface Job { game: Game; index: number; count: number; progress: JobProgress; analysis?: Analysis; }
type Background = 'off' | 'fast' | 'standard';
const TABS = [['games', 'Parties'], ['profile', 'Profil'], ['compare', 'Comparer']] as const;
/** End of the month an archive URL covers, in seconds. */
const monthEnd = (url: string) => { const [y, m] = url.split('/').slice(-2).map(Number); return Date.UTC(y, m, 1) / 1000; };

const touch = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
let shared: Scheduler | null = null;
const scheduler = () => (shared ??= createScheduler(createEngine, Math.min(touch() ? 2 : 3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)), positionStore));
const storedBackground = (): Background => { try { const v = localStorage.getItem('background'); if (v === 'off' || v === 'fast' || v === 'standard') return v; } catch { /* ignore */ } return touch() ? 'off' : 'fast'; };

function useHash() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const [parts, setParts] = useState(read);
  useEffect(() => { const on = () => { setParts(read()); scrollTo(0, 0); }; addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return parts;
}
const nav = (...p: string[]) => { location.hash = '/' + p.map(encodeURIComponent).join('/'); };

export function App() {
  const [route = '', tab = 'games', gameId = '', startPly = '0'] = useHash();
  const username = route === '@import' || route === '@global' ? '' : route;
  const local = username === LOCAL_OWNER;
  const [lastUser, setLastUser] = useState(() => readList('recent')[0] ?? '');
  const [player, setPlayer] = useState<Player | null>(null);
  const [remote, setRemote] = useState<Game[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [results, setResults] = useState<Map<string, Analysis>>(new Map());
  const [months, setMonths] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [background, setBackground] = useState<Background>(storedBackground);
  const [visible, setVisible] = useState(true);
  const [favorites, setFavorites] = useState(() => readList('favorites'));
  const [retry, setRetry] = useState(0);
  const [loadedFor, setLoadedFor] = useState('');
  const session = useRef(0);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { const on = () => setVisible(document.visibilityState === 'visible'); document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on); }, []);

  const keep = (fp: string, analysis: Analysis) => setResults((old) => (better(analysis, old.get(fp)) ? new Map(old).set(fp, analysis) : old));
  const mark = (id: string, status: Status, error?: string) => setRows((old) => old.map((r) => (r.id === id ? { ...r, status, error } : r)));

  /** Registers games in a profile, and asks the central server (when there is one) for analyses it already has. */
  const register = async (owner: string, games: Game[], id: number) => {
    const { rows: all, added } = await addGames(owner, games);
    if (id === session.current && owner.toLowerCase() === username.toLowerCase()) setRows(all);
    const missing = all.filter((r) => r.status === 'pending' && r.game.source !== 'pgn');
    void shareGames(missing.map((r) => ({ fp: r.fp, pgn: r.game.pgn }))).then(async (found) => {
      for (const [fp, analysis] of found) { await saveResult(fp, analysis); if (id === session.current) keep(fp, analysis); }
    });
    return added;
  };

  useEffect(() => {
    const id = ++session.current;
    controller.current?.abort();
    setPlayer(null); setRemote([]); setRows([]); setResults(new Map()); setMonths([]); setError(''); setJob(null); setLoadedFor('');
    if (!username) return;
    setLoading(true);
    (async () => {
      const saved = await loadLibrary(username);
      if (id !== session.current) return;
      setRows(saved.rows); setResults(saved.results);
      if (local) return;
      const profile = await fetchProfile(username);
      const stats = await fetchStats(username);
      const archives = await fetchArchives(username);
      if (id !== session.current) return;
      setPlayer({ profile, stats, archives });
      writeList('recent', [username, ...readList('recent').filter((u) => u.toLowerCase() !== username.toLowerCase())].slice(0, 6));
      setLastUser(username);
      // three months are enough to compare the last 30 days with the 30 before
      for (const url of archives.slice(0, 3)) {
        const month = await fetchMonth(url, username);
        if (id !== session.current) return;
        setRemote((old) => [...old, ...month]); setMonths((m) => [...m, url]);
        await register(username, month, id);
      }
    })().catch((e) => id === session.current && setError(e instanceof ApiError ? e.message : 'Erreur inattendue pendant le chargement de ce joueur.'))
      .finally(() => { if (id === session.current) { setLoading(false); setLoadedFor(username); } });
  }, [username, retry]);

  useEffect(() => {
    let stop = () => {}, over = false;
    void onServerAnalysis((fp, a) => { void saveResult(fp, a); keep(fp, a); }).then((f) => (over ? f() : (stop = f)));
    return () => { over = true; stop(); };
  }, []);

  // one entry per game: what Chess.com returned, plus everything already saved in this profile
  const games = useMemo(() => {
    const map = new Map<string, Game>();
    for (const r of rows) map.set(r.game.id, r.game);
    for (const g of remote) map.set(g.id, g);
    return [...map.values()].sort((a, b) => b.endTime - a.endTime);
  }, [rows, remote]);
  const rowOf = useMemo(() => new Map(rows.map((r) => [r.game.id, r])), [rows]);
  const analyzed = useMemo(() => games.flatMap((game): Analyzed[] => {
    const analysis = results.get(rowOf.get(game.id)?.fp ?? '');
    return analysis ? [{ game, analysis }] : [];
  }), [games, rowOf, results]);
  const statuses = useMemo(() => new Map(rows.map((r) => [r.game.id, { status: r.status, error: r.error }])), [rows]);

  const loadMonths = async (urls: string[]) => {
    const id = session.current;
    if (!urls.length) return;
    setLoading(true); setError('');
    try {
      for (const url of urls) {
        const more = await fetchMonth(url, username);
        if (id !== session.current) return;
        setRemote((old) => [...old, ...more]); setMonths((m) => [...new Set([...m, url])]);
        await register(username, more, id);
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

  /** Analyzes one game and records the outcome. Shared by the foreground and background queues. */
  const run = async (game: Game, row: Row, depth: DepthKey, signal: AbortSignal, priority: typeof PRIORITY.game | typeof PRIORITY.background, onUpdate?: (a: Analysis, p: JobProgress) => void) => {
    const id = session.current;
    mark(row.id, 'running');
    let quickSaved = false;
    try {
      const final = await analyzeProgressive(scheduler(), parsePgn(game.pgn, game.timeControl), depth, (a, p) => {
        if (signal.aborted || id !== session.current) return;
        if (a.stage === 'quick' && !quickSaved) { quickSaved = true; void saveResult(row.fp, a); keep(row.fp, a); }
        onUpdate?.(a, p);
      }, { signal, priority });
      await saveResult(row.fp, final);
      if (id !== session.current) return final;
      keep(row.fp, final);
      const status: Status = final.stage === 'quick' ? 'quick' : 'done';
      mark(row.id, status); await setStatus(row, status);
      return final;
    } catch (e) {
      const aborted = (e as Error).name === 'AbortError';
      const status: Status = aborted ? (quickSaved ? 'quick' : 'pending') : 'error';
      if (id === session.current) mark(row.id, status, aborted ? undefined : (e as Error).message);
      await setStatus(row, status, aborted ? undefined : (e as Error).message);
      throw e;
    }
  };

  const analyze = async (list: Game[], depth: DepthKey, owner = username) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setError(''); setToast('');
    const failed: string[] = [];
    let finished = 0;
    const own = await addGames(owner, list);
    if (owner.toLowerCase() === username.toLowerCase()) setRows(own.rows);
    for (const [index, game] of list.entries()) {
      if (abort.signal.aborted) break;
      const row = own.rows.find((r) => r.fp === fingerprint(game.pgn));
      if (!row) continue;
      setJob({ game, index, count: list.length, progress: { phase: 'quick', done: 0, total: 1, depth: 10 } });
      let opened = false;
      try {
        await run(game, row, depth, abort.signal, PRIORITY.game, (analysis, progress) => {
          setJob({ game, index, count: list.length, progress, analysis });
          if (!opened && list.length === 1) { opened = true; nav(owner, 'review', game.id); }
        });
        finished++;
      } catch (e) {
        if ((e as Error).name === 'AbortError') break;
        failed.push(`vs ${game.opponent} : ${(e as Error).message}`);
      }
    }
    if (controller.current !== abort) return;
    setJob(null);
    if (finished && !abort.signal.aborted && list.length > 1) setToast(`${finished} partie(s) analysée(s). On regarde ?`);
    if (failed.length) setError(failed.join(' · '));
  };

  // background queue: newest waiting game first, paused while you analyze something or leave the tab
  const waiting = background === 'off' || job || loading || !visible ? undefined
    : rows.filter((r) => r.status === 'pending' || r.status === 'running' || (background === 'standard' && r.status === 'quick'))
      .sort((a, b) => Number(a.status === 'quick') - Number(b.status === 'quick') || b.game.endTime - a.game.endTime)[0];
  const current = useRef<{ id: string; abort: AbortController } | null>(null);
  useEffect(() => {
    const active = current.current;
    if (active && (job || !visible || background === 'off' || !rows.some((r) => r.id === active.id))) { active.abort.abort(); current.current = null; }
    if (current.current || !waiting) return;
    const abort = new AbortController();
    current.current = { id: waiting.id, abort };
    void run(waiting.game, waiting, background as DepthKey, abort.signal, PRIORITY.background)
      .catch(() => undefined)
      .finally(() => { if (current.current?.abort === abort) current.current = null; });
  }, [waiting?.id, !!job, visible, background, rows]);

  const changeBackground = (v: Background) => { setBackground(v); try { localStorage.setItem('background', v); } catch { /* ignore */ } };
  const fromImport = async (owner: string, list: Game[], depth?: DepthKey) => {
    const { added } = await addGames(owner, list);
    if (depth) {
      nav(owner, 'games');
      // the profile loads first, then the analysis opens its review
      setPendingImport({ owner, games: list, depth });
    }
    return added;
  };
  const [pendingImport, setPendingImport] = useState<{ owner: string; games: Game[]; depth: DepthKey } | null>(null);
  useEffect(() => {
    if (!pendingImport || loadedFor !== username || pendingImport.owner.toLowerCase() !== username.toLowerCase()) return;
    setPendingImport(null);
    void analyze(pendingImport.games, pendingImport.depth, pendingImport.owner);
  }, [pendingImport, loadedFor, username]);

  const fav = username && favorites.some((f) => f.toLowerCase() === username.toLowerCase());
  const toggleFav = () => { const next = fav ? favorites.filter((f) => f.toLowerCase() !== username.toLowerCase()) : [...favorites, username]; setFavorites(next); writeList('favorites', next); };
  const reviewing = tab === 'review' ? games.find((g) => g.id === gameId) : undefined;
  const live = job && reviewing && job.game.id === reviewing.id && job.analysis?.moves.length ? job : null;
  const saved = reviewing ? analyzed.find((a) => a.game.id === reviewing.id) : undefined;
  const review: Analyzed | undefined = live ? { game: live.game, analysis: live.analysis! } : saved;
  const open = (id: string, ply = 0) => nav(username, 'review', id, String(ply));
  const ready = local || !!player;
  const personal = analyzed;

  return (
    <div className="mx-auto max-w-7xl px-3 pb-28 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2 py-3">
        <a href="#/" className="flex items-center gap-2 text-lg font-black tracking-tight"><Mascot mood="logo" size={40} /><span>Neuille<span className="text-violet">Chess</span></span></a>
        <div className="flex gap-1.5">
          {username && !local && <button className="btn !px-2.5 text-amber-300" aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={toggleFav}>{fav ? '★' : '☆'}</button>}
          <a href="#/@import" className="btn !px-2.5">Importer</a>
          <a href="#/@global" className="btn !px-2.5">Global</a>
          {username && <a href="#/" className="btn !px-2.5" aria-label="Changer de joueur">Changer</a>}
        </div>
      </header>
      {username && ready && !local && <nav className="mb-4 flex border-b border-edge">{TABS.map(([t, l]) => <button key={t} className="tab" aria-selected={tab === t || (t === 'games' && tab === 'review')} onClick={() => nav(username, t)}>{l}</button>)}</nav>}
      {error && <div className="mb-3"><ErrorBox>{error} {username && !ready && !loading && <button className="btn ml-2" onClick={() => setRetry(retry + 1)}>Réessayer</button>}</ErrorBox></div>}
      {route === '@import' ? <Import defaultName={lastUser} busy={!!job} onAdd={fromImport} />
        : route === '@global' ? <Global username={lastUser} games={games} analyzed={personal} />
          : !username ? <Home onSearch={(u) => nav(u)} />
            : !ready ? (loading && <Loading label={`Je cherche ${username} sur Chess.com…`} />)
              : review ? (
                <Review key={`${review.game.id}-${startPly}`} data={review} job={live?.progress} username={local ? 'Toi' : username} startPly={Number(startPly) || 0} busy={!!job}
                  onBack={() => nav(username, 'games')} onReanalyze={(d) => analyze([review.game], d)}
                  search={(fen, depth, signal) => scheduler().search(fen, depth, PRIORITY.interactive, signal)}
                  peek={(fen) => scheduler().peek(fen)} prefetch={(fens, signal) => void precompute(scheduler(), fens, signal)} />
              )
                : tab === 'profile' && player ? <Profile username={username} profile={player.profile} stats={player.stats} games={games} analyzed={analyzed} loading={loading} onNeed={need} onOpen={open} />
                  : tab === 'compare' && player ? <Compare games={games} analyzed={analyzed} />
                    : <Games games={games} analyzed={analyzed} archives={player?.archives ?? []} loadedMonths={months} loading={loading} busy={!!job} statuses={statuses} background={background} onBackground={changeBackground} onLoadMonth={(u) => loadMonths([u])} onAnalyze={analyze} onOpen={open} />}
      {job && !live && (
        <div className="card fixed inset-x-3 bottom-3 z-20 mx-auto flex max-w-xl items-center gap-3 !p-3 shadow-2xl" role="status">
          <Mascot mood="analysis" size={52} />
          <div className="min-w-0 flex-1">
            <button className="mb-2 block w-full cursor-pointer truncate text-left text-sm" onClick={() => job.analysis?.moves.length && nav(username, 'review', job.game.id)}>Partie {job.index + 1}/{job.count} · vs {job.game.opponent} · {job.progress.phase === 'quick' ? 'rapide' : `approfondie (prof. ${job.progress.depth})`} {job.progress.done}/{job.progress.total}</button>
            <Progress value={(job.index + job.progress.done / job.progress.total) / job.count} />
          </div>
          <button className="btn !py-1" onClick={() => { controller.current?.abort(); setJob(null); }}>Annuler</button>
        </div>
      )}
      {toast && !job && (
        <button className="card pop fixed inset-x-3 bottom-3 z-20 mx-auto flex max-w-md cursor-pointer items-center gap-3 !p-3 text-left shadow-2xl" role="status" onClick={() => setToast('')}><Mascot mood="celebrate" size={52} />{toast}</button>
      )}
      <footer className="pt-10 text-center text-xs text-zinc-600">Non affilié à Chess.com. Parties issues de son API publique. Analyse par Stockfish (GPL-3.0).</footer>
    </div>
  );
}
