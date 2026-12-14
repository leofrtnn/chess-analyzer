import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { DEPTHS, isProvisional, type Analysis, type DepthKey } from './analysis/analyze';
import { analyzeProgressive, precompute, type Progress as JobProgress } from './analysis/progressive';
import { ApiError, fetchArchives, fetchMonth, fetchProfile, fetchStats, type Game, type Profile as ChessProfile, type Stats } from './api/chesscom';
import { parsePgn } from './chess/pgn';
import { Mascot } from './components/Mascot';
import { LinkImport, type Linked } from './components/LinkImport';
import { Nav, type NavItem } from './components/Nav';
import { Neuille } from './components/Neuille';
import { publish } from './neuille/bus';
import { ErrorBox, Loading, Progress } from './components/ui';
import { PRIORITY, createScheduler, type Scheduler } from './engine/scheduler';
import { createEngine } from './engine/stockfish';
import { onExplore, type Focus } from './explore';
import * as account from './account/client';
import { LOCAL_OWNER } from './library/import';
import { applyLite, liteChoice, type LiteChoice } from './lite';
import { fingerprint } from './library/pgnfile';
import { hasServer, onServerAnalysis, publishAnalysis, shareGames } from './library/server';
import { matchesGame, rank } from './library/shared';
import { Games } from './pages/Games';
import { Home } from './pages/Home';
import { Profile } from './pages/Profile';
import { Review } from './pages/Review';
import type { Analyzed } from './stats/stats';
import { addGames, better, getResult, loadLibrary, hiddenGames, positionStore, readList, removeGames, saveResult, setStatus, writeList, type Row, type Status } from './storage/db';

interface Player { profile: ChessProfile; stats: Stats; archives: string[]; }
interface Job { game: Game; index: number; count: number; progress: JobProgress; analysis?: Analysis; }
type Background = 'off' | 'fast' | 'standard';
// pages that are not needed at first are downloaded when opened
const Compare = lazy(() => import('./pages/Compare'));
const Training = lazy(() => import('./pages/Training').then((m) => ({ default: m.Training })));
const Import = lazy(() => import('./pages/Import').then((m) => ({ default: m.Import })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const RetroChess = lazy(() => import('./pages/RetroChess').then((m) => ({ default: m.RetroChess })));
const Global = lazy(() => import('./pages/Global').then((m) => ({ default: m.Global })));
const Wrapped = lazy(() => import('./pages/Wrapped').then((m) => ({ default: m.Wrapped })));
const FairPlay = lazy(() => import('./pages/FairPlay').then((m) => ({ default: m.FairPlay })));
const Account = lazy(() => import('./pages/Account').then((m) => ({ default: m.Account })));

/** A function whose identity never changes but which always runs the latest code, so memoized pages do not redraw. */
function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  latest.current = fn;
  return useMemo(() => (...args: A) => latest.current(...args), []);
}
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

/** Pages with no player in the address, and the pages of a player: anything else is a 404. */
const SPECIAL = new Set(['@retro', '@play', '@settings', '@account', '@analyze', '@import', '@global', LOCAL_OWNER]);
const TABS = new Set(['dashboard', 'progress', 'openings', 'compare', 'training', 'fairplay', 'wrapped', 'games', 'review']);

function NotFound() {
  return (
    <div className="mx-auto max-w-xl py-10 text-center" data-testid="not-found">
      <Mascot mood="sad" size={120} />
      <p className="mt-4 text-sm font-semibold uppercase tracking-wider text-gold">Erreur 404</p>
      <h1 className="font-display text-3xl">Cette page n’existe pas</h1>
      <p className="mt-2 text-zinc-400">L’adresse est peut-être incomplète, ou la page a été déplacée.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <a className="btn btn-primary" href="#/">Accueil</a>
        <a className="btn" href="#/@retro">RetroChess</a>
        <a className="btn" href="#/@analyze">Analyser une partie</a>
      </div>
    </div>
  );
}

export function App() {
  const [route = '', tab = 'dashboard', gameId = '', startPly = '0'] = useHash();
  // the old "play against a bot" address now leads to RetroChess
  useEffect(() => { if (route === '@play') location.replace('#/@retro'); }, [route]);
  const unknown = (route.startsWith('@') && !SPECIAL.has(route)) || (!route.startsWith('@') && route !== '' && !TABS.has(tab)) || (route === LOCAL_OWNER && !TABS.has(tab));
  // an unknown page loads nobody
  const username = unknown || (route.startsWith('@') && route !== LOCAL_OWNER) ? '' : route;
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
  const [focus, setFocus] = useState<Focus | null>(null);
  useEffect(() => setFocus(null), [username]);
  onExplore((f) => { setFocus(f); nav(username, 'games'); scrollTo(0, 0); });
  const session = useRef(0);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { const on = () => setVisible(document.visibilityState === 'visible'); document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on); }, []);

  const keep = (fp: string, analysis: Analysis) => setResults((old) => (better(analysis, old.get(fp)) ? new Map(old).set(fp, analysis) : old));
  // background analyses are shown in batches: each one would otherwise recompute every statistic on screen
  const buffer = useRef<[string, Analysis, number][]>([]);
  const flushing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepLater = (fp: string, analysis: Analysis) => {
    buffer.current.push([fp, analysis, session.current]);
    flushing.current ??= setTimeout(() => {
      flushing.current = null;
      const batch = buffer.current.splice(0).filter((x) => x[2] === session.current);
      setResults((old) => { const next = new Map(old); for (const [k, a] of batch) if (better(a, next.get(k))) next.set(k, a); return next; });
    }, 2000);
  };
  const mark = (id: string, status: Status, error?: string) => setRows((old) => old.map((r) => (r.id === id ? { ...r, status, error } : r)));

  /** Public games only: fetch the deeper analyses others already made, and give them ours. */
  const exchange = async (list: Row[], id: number) => {
    const open = list.filter((r) => r.game.source !== 'pgn');
    if (!open.length || !(await hasServer())) return;
    const found = await shareGames(open.map((r) => ({ fp: r.fp, pgn: r.game.pgn })));
    for (const row of open) {
      const theirs = found.get(row.fp), ours = await getResult(row.fp);
      if (theirs && (!ours || rank(theirs) > rank(ours))) {
        if (!matchesGame(theirs, parsePgn(row.game.pgn, row.game.timeControl).moves)) continue;
        await saveResult(row.fp, theirs);
        const status: Status = theirs.stage === 'quick' ? 'quick' : 'done';
        await setStatus(row, status);
        if (id === session.current) { keepLater(row.fp, theirs); mark(row.id, status); }
      } else if (ours && ours.stage !== 'partial' && (!theirs || rank(ours) > rank(theirs))) await publishAnalysis(row.game.pgn, ours);
    }
  };

  /** Registers games in a profile, and asks the central server (when there is one) for analyses it already has. */
  const register = async (owner: string, games: Game[], id: number) => {
    const { rows: all, added } = await addGames(owner, games, { sync: true });
    try { localStorage.setItem(`synced|${owner.toLowerCase()}`, String(Date.now())); } catch { /* ignore */ }
    if (id === session.current && owner.toLowerCase() === username.toLowerCase()) setRows(all);
    // games already analyzed earlier (or under another profile) show their result right away
    const known = (await Promise.all(all.filter((r) => r.status !== 'pending' && r.status !== 'error').map(async (r) => [r.fp, await getResult(r.fp)] as const))).filter((x): x is [string, Analysis] => !!x[1]);
    if (id === session.current && known.length) setResults((old) => new Map([...old, ...known]));
    void exchange(all, id);
    return added;
  };

  const pullLinked = async (owner: string, id: number) => {
    if (!account.hasSession() || !(await account.accountApi())) return;
    try {
      const links = (await account.me()).links;
      if (!links.some((l) => l.username === owner.toLowerCase())) return;
      const games = await account.pullGames(owner);
      if (games.length && id === session.current) await register(owner, games, id);
    } catch { /* the account server is optional: Chess.com is still read directly below */ }
  };

  // once per visit: a linked profile opens by itself, no username to type
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || username || route) return;
    opened.current = true;
    if (!account.hasSession()) return;
    void account.accountApi().then(async (url) => {
      if (!url) return;
      const links = (await account.me().catch(() => null))?.links ?? [];
      const mine = links.find((l) => l.status === 'verified') ?? links[0];
      if (mine && !location.hash.replace(/^#\/?/, '')) nav(mine.username);
    });
  }, [route]);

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
      // a profile linked to a NeuilleChess account: the games the server synchronised arrive without any request to Chess.com
      void pullLinked(username, id);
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
    const hidden = hiddenGames(username);
    for (const g of remote) if (!hidden.has(fingerprint(g.pgn))) map.set(g.id, g);
    return [...map.values()].sort((a, b) => b.endTime - a.endTime);
  }, [rows, remote, username]);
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
    let quickSaved = false, reported = 0, phase = '';
    const store = priority === PRIORITY.background ? keepLater : keep;
    try {
      const final = await analyzeProgressive(scheduler(), parsePgn(game.pgn, game.timeControl), depth, (a, p) => {
        if (signal.aborted || id !== session.current) return;
        if (a.stage === 'quick' && !quickSaved) { quickSaved = true; void saveResult(row.fp, a); store(row.fp, a); }
        // the screen follows the engine a few times per second, not once per position
        if (p.phase !== 'done' && p.phase === phase && Date.now() - reported < 400) return;
        phase = p.phase; reported = Date.now();
        onUpdate?.(a, p);
      }, { signal, priority });
      await saveResult(row.fp, final);
      if (id !== session.current) return final;
      store(row.fp, final);
      const status: Status = final.stage === 'quick' ? 'quick' : 'done';
      mark(row.id, status); await setStatus(row, status);
      if (game.source !== 'pgn') void publishAnalysis(game.pgn, final);
      return final;
    } catch (e) {
      const aborted = (e as Error).name === 'AbortError';
      const status: Status = aborted ? (quickSaved ? 'quick' : 'pending') : 'error';
      if (id === session.current) mark(row.id, status, aborted ? undefined : (e as Error).message);
      await setStatus(row, status, aborted ? undefined : (e as Error).message);
      throw e;
    }
  };

  const analyze = async (list: Game[], depth: DepthKey, owner = username, ownerOf?: Map<string, string>) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setError(''); setToast('');
    const failed: string[] = [];
    let finished = 0;
    const profile = (g: Game) => ownerOf?.get(g.id) ?? owner;
    const libraries = new Map<string, Row[]>();
    for (const o of new Set(list.map(profile))) {
      const own = await addGames(o, list.filter((g) => profile(g) === o));
      libraries.set(o, own.rows);
      if (o.toLowerCase() === username.toLowerCase()) setRows(own.rows);
    }
    for (const [index, game] of list.entries()) {
      if (abort.signal.aborted) break;
      const row = libraries.get(profile(game))?.find((r) => r.fp === fingerprint(game.pgn));
      if (!row) continue;
      const known = await getResult(row.fp);
      if (known && !isProvisional(known) && DEPTHS[known.depth].depth >= DEPTHS[depth].depth) {
        keep(row.fp, known);
        if (list.length === 1) nav(profile(game), 'review', game.id);
        finished++;
        continue;
      }
      setJob({ game, index, count: list.length, progress: { phase: 'quick', done: 0, total: 1, depth: 10 } });
      let opened = false;
      try {
        await run(game, row, depth, abort.signal, PRIORITY.game, (analysis, progress) => {
          setJob({ game, index, count: list.length, progress, analysis });
          if (!opened && list.length === 1) { opened = true; nav(profile(game), 'review', game.id); }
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

  // background queue, several games at once: the game on screen first, then waiting games newest first, then (in
  // complete mode) deeper passes starting with the most eventful games. Paused while you analyze or leave the tab.
  const parallel = touch() ? 1 : Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 2) - 2));
  const current = useRef(new Map<string, AbortController>());
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const active = current.current;
    const stop = !!job || !visible || background === 'off' || route === '@retro';
    for (const [id, abort] of active) if (stop || !rows.some((r) => r.id === id)) { abort.abort(); active.delete(id); }
    if (stop || loading || active.size >= parallel) return;
    const eventful = (r: Row) => results.get(r.fp)?.moves.filter((m) => m.category === 'blunder' || m.category === 'mistake').length ?? 0;
    const waiting = rows.filter((r) => !active.has(r.id) && !r.manual && (r.status === 'pending' || r.status === 'running' || (background === 'standard' && r.status === 'quick')))
      .sort((a, b) => Number(b.game.id === gameId) - Number(a.game.id === gameId) || Number(a.status === 'quick') - Number(b.status === 'quick')
        || (a.status === 'quick' ? eventful(b) - eventful(a) : 0) || b.game.endTime - a.game.endTime);
    for (const row of waiting.slice(0, parallel - active.size)) {
      const abort = new AbortController();
      active.set(row.id, abort);
      void run(row.game, row, background as DepthKey, abort.signal, PRIORITY.background)
        .catch(() => undefined)
        .finally(() => { if (active.get(row.id) === abort) { active.delete(row.id); setTick((t) => t + 1); } });
    }
  }, [rows, !!job, visible, background, loading, tick, route]);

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
  const [pendingImport, setPendingImport] = useState<{ owner: string; games: Game[]; depth: DepthKey; owners?: Map<string, string> } | null>(null);
  /** Games brought in by their link: kept in their profile, analysed only when asked. */
  const fromLinks = async (list: Linked[], depth?: DepthKey) => {
    for (const owner of new Set(list.map((l) => l.owner))) {
      const own = await addGames(owner, list.filter((l) => l.owner === owner).map((l) => l.game), { manual: !depth });
      if (owner.toLowerCase() === username.toLowerCase()) setRows(own.rows);
    }
    if (!depth || !list.length) return;
    const owner = list[0].owner;
    nav(owner, 'games');
    setPendingImport({ owner, games: list.map((l) => l.game), depth, owners: new Map(list.map((l) => [l.game.id, l.owner])) });
  };
  const remove = async (list: Game[]) => {
    const fps = list.map((g) => fingerprint(g.pgn));
    await removeGames(username, fps);
    setRows((old) => old.filter((r) => !fps.includes(r.fp)));
    const ids = new Set(list.map((g) => g.id));
    setRemote((old) => old.filter((g) => !ids.has(g.id)));
  };
  useEffect(() => {
    if (!pendingImport || loadedFor !== username || pendingImport.owner.toLowerCase() !== username.toLowerCase()) return;
    setPendingImport(null);
    void analyze(pendingImport.games, pendingImport.depth, pendingImport.owner, pendingImport.owners);
  }, [pendingImport, loadedFor, username]);

  const fav = username && favorites.some((f) => f.toLowerCase() === username.toLowerCase());
  const toggleFav = () => { const next = fav ? favorites.filter((f) => f.toLowerCase() !== username.toLowerCase()) : [...favorites, username]; setFavorites(next); writeList('favorites', next); };
  // "Revue" without a game reopens the last one looked at, or the newest analyzed one
  const lastReview = useRef('');
  const wanted = gameId || (games.some((g) => g.id === lastReview.current) ? lastReview.current : analyzed[0]?.game.id);
  const reviewing = tab === 'review' ? games.find((g) => g.id === wanted) : undefined;
  if (reviewing) lastReview.current = reviewing.id;
  const live = job && reviewing && job.game.id === reviewing.id && job.analysis?.moves.length ? job : null;
  const saved = reviewing ? analyzed.find((a) => a.game.id === reviewing.id) : undefined;
  const review: Analyzed | undefined = live ? { game: live.game, analysis: live.analysis! } : saved;
  const open = (id: string, ply: number | 'errors' = 0) => nav(username, 'review', id, String(ply));
  const ready = local || !!player;
  const onNeed = useStable(need), onOpen = useStable(open), onAnalyze = useStable(analyze), onBackground = useStable(changeBackground), onRemove = useStable(remove);
  const onMonth = useStable((u: string) => void loadMonths([u]));
  const onCompare = useStable((list: Game[], owner: string) => analyze(list, 'fast', owner));
  const archives = player?.archives;
  // a month counts as loaded when it was fetched now or when its games are already in the library of this device
  const covered = useMemo(() => {
    const have = new Set(games.map((g) => { const d = new Date(g.endTime * 1000); return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; }));
    return (archives ?? []).filter((a) => months.includes(a) || have.has(a.slice(-7)));
  }, [archives, months, games]);
  const sync = loading ? 'Synchronisation avec Chess.com…' : `Synchronisé avec Chess.com · ${covered.length}/${archives?.length ?? 0} mois chargés`;
  const none = useMemo((): string[] => [], []);

  // the menu keeps pointing at your games while you are on a page without a player
  const mineUser = username && !local ? username : lastUser;
  const to = (t: string) => (mineUser ? `#/${encodeURIComponent(mineUser)}/${t}` : '#/');
  const gamesUser = username || lastUser || LOCAL_OWNER;
  const menu: NavItem[] = [
    { key: 'home', label: 'Accueil', href: '#/' },
    { key: 'retro', label: 'RetroChess', href: '#/@retro' },
    { key: 'games', label: 'Mes parties', short: 'Parties', href: `#/${encodeURIComponent(gamesUser)}/games` },
    { key: 'analyze', label: 'Analyser une partie', short: 'Analyser', href: '#/@analyze' },
    { key: 'progress', label: 'Progression', short: 'Progrès', href: to('progress') },
    { key: 'dashboard', label: 'Statistiques', href: to('dashboard') },
    { key: 'compare', label: 'Comparer', href: to('compare') },
    { key: 'training', label: 'Entraînement', href: to('training') },
    { key: 'openings', label: 'Ouvertures', href: to('openings') },
    { key: 'wrapped', label: 'Wrapped', href: to('wrapped') },
  ];
  const where = route === '@analyze' || route === '@import' ? 'analyze' : route.startsWith('@') && !local ? route.slice(1) : !username ? 'home' : tab === 'review' ? 'games' : tab;

  // what Neuille can see of the current screen
  useEffect(() => {
    publish('app', {
      page: route.startsWith('@') && !local ? route.slice(1) : username ? tab : 'accueil', username, games, analyzed,
      search: (fen, signal) => scheduler().search(fen, 'fast', PRIORITY.interactive, signal),
    });
  }, [route, tab, username, games, analyzed]);

  return (
    <div className="shell">
    <Nav items={menu} current={where} />
    <div className={`mx-auto px-2 pb-36 sm:px-6 lg:pb-24 ${review || route === '@retro' || tab === 'training' ? 'max-w-[1900px]' : 'max-w-7xl'}`}>
      <header className={`${review ? 'lg:hidden' : ''} flex flex-wrap items-center justify-between gap-2 py-3`}>
        <a href="#/" className="brand mobile-head"><Mascot mood="logo" size={40} /><span>Neuille<span className="text-violet">Chess</span></span></a>
        {username && !local && (
          <div className="ml-auto flex items-center gap-2 text-sm">
            <b className="truncate">{username}</b>
            <button className="btn !px-2.5 text-amber-300" aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={toggleFav}>{fav ? '★' : '☆'}</button>
            <a href="#/" className="btn !px-2.5" aria-label="Changer de joueur">Changer</a>
          </div>
        )}
      </header>
      {error && <div className="mb-3"><ErrorBox>{error} {username && !ready && !loading && <button className="btn ml-2" onClick={() => setRetry(retry + 1)}>Réessayer</button>}</ErrorBox></div>}
      <Suspense fallback={<Loading label="Un instant…" />}>
        {unknown ? <NotFound />
          : route === '@retro' || route === '@play' ? <RetroChess id={tab === 'dashboard' ? null : tab} onRoute={(id) => (id ? nav('@retro', id) : nav('@retro'))} />
          : route === '@settings' ? <Settings />
          : route === '@account' ? <Account onOpen={(u) => nav(u)} />
          : route === '@analyze' ? <div className="mx-auto max-w-2xl"><LinkImport me={lastUser} busy={!!job} onImport={fromLinks} onOpen={(o, g) => nav(o, 'review', g.id)} /></div>
          : route === '@import' ? <Import defaultName={lastUser} busy={!!job} onAdd={fromImport} />
          : route === '@global' ? <Global username={lastUser} games={games} analyzed={analyzed} />
            : !username ? <Home me={lastUser} busy={!!job} onSearch={(u) => nav(u)} onImport={fromLinks} onOpen={(o, id, ply) => nav(o, 'review', id, String(ply ?? 0))} />
              : !ready ? (loading && <Loading label={`Je cherche ${username} sur Chess.com…`} />)
                : review ? (
                  <Review key={`${review.game.id}-${startPly}`} data={review} job={live?.progress} username={local ? 'Toi' : username} startPly={Number(startPly) || 0} errorsOnly={startPly === 'errors'} busy={!!job}
                    onBack={() => nav(username, 'games')} onReanalyze={(d) => analyze([review.game], d)}
                    search={(fen, depth, signal) => scheduler().search(fen, depth, PRIORITY.interactive, signal)}
                    peek={(fen) => scheduler().peek(fen)} prefetch={(fens, signal) => void precompute(scheduler(), fens, signal)} />
                )
                  : (tab === 'dashboard' || tab === 'progress' || tab === 'openings') && player ? <Profile section={tab} username={username} profile={player.profile} stats={player.stats} games={games} analyzed={analyzed} loading={loading} sync={sync} onNeed={onNeed} onOpen={onOpen} />
                    : tab === 'compare' && player ? <Compare username={username} games={games} analyzed={analyzed} busy={!!job} version={results.size} onAnalyze={onCompare} />
                      : tab === 'training' ? <Training username={username} analyzed={analyzed} onOpen={onOpen} />
                      : tab === 'fairplay' ? <FairPlay username={username} analyzed={analyzed} />
                      : tab === 'wrapped' ? <Wrapped games={games} analyzed={analyzed} username={username} onOpen={onOpen} />
                        : <Games key={focus?.title ?? ''} focus={focus} onClearFocus={() => setFocus(null)} games={games} analyzed={analyzed} archives={archives ?? none} loadedMonths={covered} loading={loading} busy={!!job} statuses={statuses} background={background} onBackground={onBackground} onLoadMonth={onMonth} onAnalyze={onAnalyze} onOpen={onOpen} onRemove={onRemove} owner={username} />}
      </Suspense>
      <Neuille />
      {job && !live && (
        <div className="card fixed bottom-[4.4rem] left-3 right-[4.8rem] z-20 lg:bottom-3 lg:left-[15rem] mx-auto flex max-w-xl items-center gap-3 !p-3 shadow-2xl" role="status">
          <Mascot mood="analysis" size={52} />
          <div className="min-w-0 flex-1">
            <button className="mb-2 block w-full cursor-pointer truncate text-left text-sm" onClick={() => job.analysis?.moves.length && nav(username, 'review', job.game.id)}>Partie {job.index + 1}/{job.count} · vs {job.game.opponent} · {job.progress.phase === 'quick' ? 'rapide' : `approfondie (prof. ${job.progress.depth})`} {job.progress.done}/{job.progress.total}</button>
            <Progress value={(job.index + job.progress.done / job.progress.total) / job.count} />
          </div>
          <button className="btn !py-1" onClick={() => { controller.current?.abort(); setJob(null); }}>Annuler</button>
        </div>
      )}
      {toast && !job && (
        <button className="card pop fixed bottom-[4.4rem] left-3 right-[4.8rem] z-20 lg:bottom-3 lg:left-[15rem] mx-auto flex max-w-md cursor-pointer items-center gap-3 !p-3 text-left shadow-2xl" role="status" onClick={() => setToast('')}><Mascot mood="celebrate" size={52} />{toast}</button>
      )}
      <footer className="pt-10 text-center text-xs text-zinc-600">Non affilié à Chess.com. Parties issues de son API publique. Analyse par Stockfish (GPL-3.0). Ton historique reste sur cet appareil.
        <label className="mt-2 block">Affichage allégé <select className="field !py-0.5 !text-xs" defaultValue={liteChoice()} onChange={(e) => applyLite(e.target.value as LiteChoice)}><option value="auto">Automatique</option><option value="on">Activé</option><option value="off">Désactivé</option></select></label></footer>
    </div>
    </div>
  );
}
