/** « Mes parties » : every game of the profile, filtered, sorted, selected. Thirty cards are drawn at a time. */
import { QualityBar, grade } from '../components/visual';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { DEPTHS, isProvisional, type DepthKey } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import { GameSummary } from '../components/GameSummary';
import { Insights, SelectionReport } from '../components/Insights';
import { Avatar, publicProfile } from '../components/Players';
import { CADENCE_FR, Card, Empty, Loading, PageHead, RESULT_COLOR, RESULT_FR, Progress, Select } from '../components/ui';
import type { Focus } from '../explore';
import { LOCAL_OWNER } from '../library/import';
import { headersOf } from '../library/pgnfile';
import { accuracy, isError, playerMoves, type Analyzed } from '../stats/stats';
import type { Status } from '../storage/db';

type Shown = Status | 'queued';
const STATUS_FR: Record<Shown, string> = { pending: 'Non analysée', queued: 'En attente', running: 'Analyse en cours', quick: 'Analyse rapide terminée', done: 'Analyse approfondie terminée', error: 'Erreur d’analyse' };
const STATUS_COLOR: Record<Shown, string> = { pending: '#8b87a3', queued: '#6fb2ff', running: '#c084fc', quick: '#fbbf24', done: '#34d399', error: '#f43f5e' };
const RESULT_LETTER = { win: 'V', loss: 'D', draw: 'N' };

const PAGE = 30;
type Sort = 'date' | 'old' | 'rating' | 'accuracy' | 'blunders' | 'result';
type Quick = 'all' | 'win' | 'loss' | 'draw' | 'todo' | 'errors' | 'blunder';
const QUICK: [Quick, string][] = [['all', 'Toutes'], ['win', 'Victoires'], ['loss', 'Défaites'], ['draw', 'Nulles'], ['todo', 'À analyser'], ['errors', 'Avec erreurs'], ['blunder', 'Avec gaffes']];
const monthLabel = (url: string) => { const [y, m] = url.split('/').slice(-2); return new Date(Number(y), Number(m) - 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); };
const shortDay = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: '2-digit' });
export const date = (t: number) => shortDay.format(t * 1000);

const headerCache = new WeakMap<Game, Record<string, string>>();
const headers = (g: Game) => { let h = headerCache.get(g); if (!h) headerCache.set(g, (h = headersOf(g.pgn))); return h; };

/** Pictures are asked for only once a card has come into view. */
function PlayerLine({ game, side, owner }: { game: Game; side: 'w' | 'b'; owner: string }) {
  const h = headers(game), you = !game.neutral && owner !== LOCAL_OWNER && game.color === side;
  const header = side === 'w' ? h.White : h.Black;
  const name = game.color === side ? header ?? (you ? owner : '?') : game.opponent;
  const rating = Number(side === 'w' ? h.WhiteElo : h.BlackElo) || (game.color === side ? game.rating : game.opponentRating);
  const [picture, setPicture] = useState<string | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const lookup = game.source !== 'pgn' && game.source !== 'lichess';
  useEffect(() => {
    let live = true;
    if (!lookup || !box.current) return;
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); void publicProfile(name).then((p) => live && setPicture(p?.avatar)); } });
    seen.observe(box.current);
    return () => { live = false; seen.disconnect(); };
  }, [name, lookup]);
  return (
    <div ref={box} className="flex min-w-0 items-center gap-2 text-sm">
      <Avatar key={name} src={picture} name={name} size={26} />
      <span className={`piece-dot ${side}`} title={side === 'w' ? 'Blancs' : 'Noirs'}>{side === 'w' ? '♔' : '♚'}</span>
      <span className={`min-w-0 truncate ${you ? 'font-bold' : ''}`}>{name}</span>
      <span className="text-zinc-500">{rating || '?'}</span>
      {you && <span className="rounded bg-violet/30 px-1 text-xs">Toi</span>}
    </div>
  );
}

/** Your own games: the opponent comes first, with their picture once the card is on screen. */
function Opponent({ game }: { game: Game }) {
  const [picture, setPicture] = useState<string | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    if (!box.current) return;
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); void publicProfile(game.opponent).then((p) => live && setPicture(p?.avatar)); } });
    seen.observe(box.current);
    return () => { live = false; seen.disconnect(); };
  }, [game.opponent]);
  return (
    <div ref={box} className="flex min-w-0 items-center gap-2">
      <Avatar key={game.opponent} src={picture} name={game.opponent} size={24} />
      <b className="min-w-0 truncate text-[15px]">{game.opponent}</b>
      <span className="t-num text-sm text-zinc-400">{game.opponentRating || '?'}</span>
    </div>
  );
}

export const Games = memo(function Games({ focus, onClearFocus, games: allGames, analyzed, archives, loadedMonths, loading, onLoadMonth, onAnalyze, onOpen, onRemove, owner, busy, statuses, queued }: {
  focus?: Focus | null; onClearFocus: () => void; owner: string;
  statuses: Map<string, { status: Status; error?: string }>; queued: boolean;
  games: Game[]; analyzed: Analyzed[]; archives: string[]; loadedMonths: string[]; loading: boolean; busy: boolean;
  onLoadMonth: (url: string) => void; onAnalyze: (g: Game[], d: DepthKey) => void; onOpen: (id: string, ply?: number | 'errors') => void; onRemove: (g: Game[]) => void;
}) {
  const [month, setMonth] = useState('all');
  const [cadence, setCadence] = useState('all');
  const [result, setResult] = useState('all');
  const [color, setColor] = useState('all');
  const [opening, setOpening] = useState('all');
  const [state, setState] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [depth, setDepth] = useState<DepthKey>('standard');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('date');
  const [quick, setQuick] = useState<Quick>('all');
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState('');
  const [compare, setCompare] = useState(false);
  const games = useMemo(() => { if (!focus?.ids) return allGames; const ids = new Set(focus.ids); return allGames.filter((g) => ids.has(g.id)); }, [allGames, focus]);
  const [shownSpots, setShownSpots] = useState(PAGE);
  const statusOf = (g: Game): Shown => statuses.get(g.id)?.status ?? 'pending';
  const tally = useMemo(() => { const t: Record<Status, number> = { pending: 0, running: 0, quick: 0, done: 0, error: 0 }; for (const g of games) t[statuses.get(g.id)?.status ?? 'pending']++; return t; }, [games, statuses]);
  // one pass over the analyses, not one per rendered card and per sort comparison
  const done = useMemo(() => new Map(analyzed.map((a) => { const moves = playerMoves(a); return [a.game.id, { a, accuracy: accuracy(moves), blunders: moves.filter((m) => m.category === 'blunder').length, errors: moves.filter(isError).length }]; })), [analyzed]);
  const openingsSeen = useMemo(() => [...new Set(games.map((g) => g.opening))].sort((a, b) => a.localeCompare(b)), [games]);
  const list = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const out = games.filter((g) => {
      const d = new Date(g.endTime * 1000).toISOString().slice(0, 10), [y, m] = d.split('-'), a = done.get(g.id);
      return (month === 'all' || month.endsWith(`${y}/${m}`)) && (cadence === 'all' || g.timeClass === cadence) && (result === 'all' || g.result === result)
        && (color === 'all' || g.color === color) && (opening === 'all' || g.opening === opening) && (!from || d >= from) && (!to || d <= to)
        && (state === 'all' || (statuses.get(g.id)?.status ?? 'pending') === state)
        && (!needle || g.opponent.toLowerCase().includes(needle))
        && (quick === 'all' || (quick === 'todo' ? !a : quick === 'errors' ? !!a?.errors : quick === 'blunder' ? !!a?.blunders : g.result === quick));
    });
    const by = (f: (g: Game) => number) => out.sort((a, b) => f(b) - f(a));
    if (sort === 'old') out.sort((a, b) => a.endTime - b.endTime);
    else if (sort === 'rating') by((g) => g.opponentRating);
    // games without a figure go last
    else if (sort === 'accuracy') by((g) => done.get(g.id)?.accuracy ?? -1);
    else if (sort === 'blunders') by((g) => done.get(g.id)?.blunders ?? -1);
    else if (sort === 'result') by((g) => ({ win: 2, draw: 1, loss: 0 })[g.result]);
    return out;
  }, [games, done, statuses, search, month, cadence, result, color, opening, state, from, to, quick, sort]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE)), current = Math.min(page, pages - 1);
  const next = archives.find((a) => !loadedMonths.includes(a));
  const chosen = useMemo(() => games.filter((g) => selected.has(g.id)), [games, selected]);
  const unanalyzed = list.filter((g) => !done.has(g.id));
  const chosenAnalyzed = useMemo(() => analyzed.filter((a) => selected.has(a.game.id)), [analyzed, selected]);
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(0); };
  const toggle = (id: string, on: boolean) => setSelected((old) => { const s = new Set(old); if (on) s.add(id); else s.delete(id); return s; });
  const analyzeAll = (list: Game[]) => { if (list.length <= 20 || window.confirm(`Analyser ${list.length} parties ? Cela peut prendre longtemps ; tu peux annuler à tout moment.`)) onAnalyze(list, depth); };
  const remove = (list: Game[]) => { if (window.confirm(`Retirer ${list.length} partie(s) de ton historique sur cet appareil ?`)) { onRemove(list); setSelected(new Set()); } };

  if (focus?.spots) return (
    <Card title={`${focus.title} (${focus.spots.length})`}>
      <button className="btn mb-3" onClick={onClearFocus}>✕ Revenir à toutes les parties</button>
      {!focus.spots.length && <Empty>Aucune position.</Empty>}
      <ul className="space-y-1.5">{focus.spots.slice(0, shownSpots).map((s) => <li key={`${s.gameId}${s.ply}`}><button className="btn flex w-full justify-between gap-2 text-left" onClick={() => onOpen(s.gameId, s.ply)}><span className="truncate">{s.label}</span><span aria-hidden="true">›</span></button></li>)}</ul>
      {shownSpots < focus.spots.length && <button className="btn mt-3" onClick={() => setShownSpots(shownSpots + PAGE)}>Afficher plus</button>}
    </Card>
  );
  const analysed = games.length - tally.pending - tally.running - tally.error;
  return (
    <div className="space-y-4">
      <PageHead title={<>{owner === LOCAL_OWNER ? 'Parties importées' : 'Mes parties'} <span className="t-num text-[.6em] text-zinc-500">{list.length}</span></>}
        actions={<>{owner !== LOCAL_OWNER && <a className="btn" href={`#/${encodeURIComponent(LOCAL_OWNER)}/games`}>Parties d’autres joueurs</a>}<a className="btn btn-primary" href="#/@import">Ajouter une partie</a></>}>
        {analysed}/{games.length} analysées{archives.length > 0 ? `, ${loadedMonths.length}/${archives.length} mois chargés` : ''}
      </PageHead>
      {focus && <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-violet/15 p-2.5 text-sm ring-1 ring-violet/50"><b className="mr-auto">{focus.title}</b><button className="btn !py-1 !text-xs" onClick={onClearFocus}>✕ Toutes les parties</button></div>}
      <Insights games={games} analyzed={analyzed} onOpen={onOpen} />
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/[.03] p-3 ring-1 ring-white/[.06]">
        <div className="min-w-[10rem] flex-1"><Progress value={games.length ? analysed / games.length : 0} /></div>
        <b className="t-num text-lg">{analysed}<span className="text-zinc-500">/{games.length}</span></b>
        <a className="btn" href={`#/${encodeURIComponent(owner)}/analyze`}>Analyser toutes mes parties</a>
      </div>
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-2">
          <input className="field min-w-0 flex-1 !text-sm" type="search" aria-label="Rechercher une partie" placeholder="Pseudo de l’adversaire" value={search} onChange={(e) => set(setSearch)(e.target.value)} />
          <Select label="Trier" value={sort} onChange={set(setSort)} options={[['date', 'Plus récentes'], ['old', 'Plus anciennes'], ['rating', 'Adversaire le plus fort'], ['accuracy', 'Meilleure précision'], ['blunders', 'Plus de gaffes'], ['result', 'Résultat']]} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK.map(([k, l]) => <button key={k} className="chip" aria-pressed={quick === k} onClick={() => set(setQuick)(k)}>{l}</button>)}
          <button className="chip" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Moins de filtres' : 'Plus de filtres'}</button>
        </div>
        <div className={`flex flex-wrap gap-2 rounded-2xl bg-white/[.03] p-2.5 ring-1 ring-white/[.06] ${more ? '' : 'hidden'}`}>
          <Select label="Couleur" value={color} onChange={set(setColor)} options={[['all', 'Deux couleurs'], ['w', 'Blancs'], ['b', 'Noirs']]} />
          <Select label="Résultat" value={result} onChange={set(setResult)} options={[['all', 'Tous résultats'], ['win', 'Victoires'], ['loss', 'Défaites'], ['draw', 'Nulles']]} />
          <Select label="Cadence" value={cadence} onChange={set(setCadence)} options={[['all', 'Toutes cadences'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapide'], ['daily', 'Différé']]} />
          <Select label="Ouverture" value={opening} onChange={set(setOpening)} options={[['all', 'Toutes ouvertures'], ...openingsSeen.map((o): [string, string] => [o, o])]} />
          <Select label="État d’analyse" value={state} onChange={set(setState)} options={[['all', 'Tous les états'], ...(['pending', 'running', 'quick', 'done', 'error'] as Status[]).map((s): [string, string] => [s, STATUS_FR[s]])]} />
          {archives.length > 0 && <Select label="Mois" value={month} onChange={(v) => { set(setMonth)(v); if (v !== 'all' && !loadedMonths.includes(v)) onLoadMonth(v); }} options={[['all', 'Tous les mois chargés'], ...archives.map((a): [string, string] => [a, monthLabel(a)])]} />}
          <label className="flex items-center gap-1 text-xs text-zinc-500">Du<input type="date" className="field !text-sm" value={from} onChange={(e) => set(setFrom)(e.target.value)} /></label>
          <label className="flex items-center gap-1 text-xs text-zinc-500">Au<input type="date" className="field !text-sm" value={to} onChange={(e) => set(setTo)(e.target.value)} /></label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select label="Profondeur d’analyse" value={depth} onChange={setDepth} options={Object.entries(DEPTHS).filter(([k]) => k !== 'fast').map(([k, v]): [DepthKey, string] => [k as DepthKey, `${({ fast: 'Rapide', standard: 'Standard', deep: 'Approfondie' })[k as DepthKey]} (prof. ${v.depth})`])} />
        <button className="btn" onClick={() => setSelected(new Set(unanalyzed.slice(0, 10).map((g) => g.id)))}>Sélectionner 10 récentes</button>
        <button className="btn" disabled={!unanalyzed.length || busy} onClick={() => analyzeAll(unanalyzed)}>Tout analyser ({unanalyzed.length})</button>
      </div>
      {chosen.length > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl bg-raised/95 p-2.5 shadow-2xl ring-1 ring-violet/60 backdrop-blur">
          <b className="mr-auto text-sm">{chosen.length} sélectionnée(s)</b>
          <button className="btn btn-primary !py-1" disabled={busy} onClick={() => { analyzeAll(chosen); setSelected(new Set()); }}>Analyser la sélection {chosen.length}</button>
          <button className="btn !py-1" disabled={chosenAnalyzed.length < 2} title="Il faut au moins deux parties analysées" onClick={() => setCompare(true)}>Comparer</button>
          <button className="btn !py-1" onClick={() => remove(chosen)}>Retirer</button>
          <button className="btn !py-1" onClick={() => { setSelected(new Set()); setCompare(false); }}>Effacer</button>
        </div>
      )}
      {compare && chosenAnalyzed.length >= 2 && <SelectionReport list={chosenAnalyzed} onOpen={onOpen} onClose={() => setCompare(false)} />}
      {!list.length && !loading && <Empty>{games.length ? 'Aucune partie ne correspond à ces filtres.' : 'Aucune partie ici pour l’instant.'}</Empty>}
      <ul className="grid gap-3 xl:grid-cols-2">
        {list.slice(current * PAGE, (current + 1) * PAGE).map((g) => {
          const a = done.get(g.id), raw = statusOf(g), shown: Shown = raw === 'pending' && queued ? 'queued' : raw;
          const provisional = !!a && isProvisional(a.a.analysis);
          const moves = Math.ceil((a?.a.analysis.total ?? a?.a.analysis.moves.length ?? 0) / 2);
          return (
            <li key={g.id} className="game-card">
              <div className="flex gap-3">
                <span className="t-num grid size-12 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `${RESULT_COLOR[g.result]}1f`, color: RESULT_COLOR[g.result] }} title={g.unfinished ? 'Inachevée' : RESULT_FR[g.result]}>
                  {g.unfinished ? '…' : g.neutral ? (headers(g).Result ?? '?') : RESULT_LETTER[g.result]}
                </span>
                <div className="min-w-0 flex-1">
                  {g.neutral || owner === LOCAL_OWNER ? <div className="space-y-0.5"><PlayerLine game={g} side="w" owner={owner} /><PlayerLine game={g} side="b" owner={owner} /></div> : <Opponent game={g} />}
                  <p className="mt-0.5 truncate text-[13px] text-zinc-400">
                    <span className={`piece-dot ${g.color} mr-1.5 !size-4 align-[-3px] !text-[10px]`} title={g.color === 'w' ? 'Tu avais les Blancs' : 'Tu avais les Noirs'}>{g.color === 'w' ? '♔' : '♚'}</span>
                    {date(g.endTime)}, {CADENCE_FR[g.timeClass] ?? g.timeClass} {g.timeControl}{moves ? `, ${moves} coups` : ''}
                  </p>
                  <p className="truncate text-[13px] text-zinc-500">{g.opening}{(g.source === 'pgn' || g.source === 'lichess') ? ` (${g.source === 'pgn' ? 'PGN' : 'Lichess'})` : ''}</p>
                </div>
                <div className="shrink-0 text-right">
                  {a?.accuracy !== null && a ? (
                    <span title={provisional ? 'Précision provisoire' : 'Précision calculée par Stockfish'}>
                      <b className="t-num block text-[2rem] leading-none" style={{ color: grade(a.accuracy).color }}>{provisional ? '~' : ''}{a.accuracy!.toFixed(0)}</b>
                      <span className="text-[11px] font-semibold" style={{ color: grade(a.accuracy).color }}>{grade(a.accuracy).label}</span>
                    </span>
                  ) : <span className="text-xs font-semibold" style={{ color: STATUS_COLOR[shown] }} title={statuses.get(g.id)?.error}>{STATUS_FR[shown]}</span>}
                </div>
              </div>
              {a && <div className="mt-3"><QualityBar moves={a.a.analysis.moves.filter((m) => m.color === g.color)} legend={false} /></div>}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <input type="checkbox" className="mr-1 size-5 accent-violet" aria-label={`Sélectionner la partie contre ${g.opponent}`} checked={selected.has(g.id)} onChange={(e) => toggle(g.id, e.target.checked)} />
                {a ? (
                  <>
                    <button className="btn btn-primary !py-1 !text-xs" onClick={() => onOpen(g.id)}>Revoir</button>
                    <button className="btn !py-1 !text-xs" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? '' : g.id)}>Résumé</button>
                    {(a.errors > 0 || a.a.analysis.moves.some((m) => m.color === g.color && (m.category === 'inaccuracy' || m.missedTactic || m.missedMate))) && <button className="btn !py-1 !text-xs" onClick={() => onOpen(g.id, 'errors')}>Mes erreurs</button>}
                    {provisional && <button className="btn !py-1 !text-xs" disabled={busy} onClick={() => onAnalyze([g], depth === 'fast' ? 'standard' : depth)}>Approfondir</button>}
                  </>
                ) : <button className="btn btn-primary !py-1 !text-xs" disabled={busy} onClick={() => onAnalyze([g], depth)}>{raw === 'error' ? 'Relancer l’analyse' : 'Analyser'}</button>}
                <button className="ml-auto grid size-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/10 hover:text-zinc-200" aria-label={`Retirer la partie contre ${g.opponent}`} title="Retirer de mon historique" onClick={() => remove([g])}>✕</button>
              </div>
              {a && open === g.id && <div className="mt-2"><GameSummary moves={a.a.analysis.moves} me={g.color} won={g.result === 'win'} onGo={(ply) => onOpen(g.id, ply)} /></div>}
            </li>
          );
        })}
      </ul>
      {loading && <Loading label="Je récupère tes parties sur Chess.com…" />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <button className="btn" aria-label="Page précédente" disabled={current === 0} onClick={() => setPage(current - 1)}>‹</button>{current + 1} / {pages}
          <button className="btn" aria-label="Page suivante" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>›</button>
        </div>
        {next && <button className="btn" disabled={loading} onClick={() => onLoadMonth(next)}>Charger {monthLabel(next)}</button>}
      </div>
    </div>
  );
});
