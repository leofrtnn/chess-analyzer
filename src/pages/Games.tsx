import { Fragment, memo, useMemo, useState } from 'react';
import { DEPTHS, type DepthKey } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import { CADENCE_FR, Card, Empty, Loading, RESULT_FR, Progress, Select } from '../components/ui';
import { accuracy, playerMoves, type Analyzed } from '../stats/stats';
import type { Status } from '../storage/db';
import type { Focus } from '../explore';
import { isProvisional } from '../analysis/analyze';

const STATUS_FR: Record<Status, string> = { pending: 'Non analysée', running: 'Analyse en cours', quick: 'Analyse rapide terminée', done: 'Analyse approfondie terminée', error: 'Erreur à reprendre' };
const STATUS_COLOR: Record<Status, string> = { pending: '#71717a', running: '#60a5fa', quick: '#fbbf24', done: '#34d399', error: '#f43f5e' };

const PAGE = 30;
type Sort = 'date' | 'old' | 'rating' | 'accuracy' | 'blunders';
type Quick = 'all' | 'win' | 'loss' | 'todo' | 'blunder';
const QUICK: [Quick, string][] = [['all', 'Toutes'], ['win', 'Victoires'], ['loss', 'Défaites'], ['todo', 'À analyser'], ['blunder', 'Avec gaffes']];
const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dayLabel = (t: number) => longDay.format(t * 1000);
const monthLabel = (url: string) => { const [y, m] = url.split('/').slice(-2); return new Date(Number(y), Number(m) - 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); };
const shortDay = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: '2-digit' });
export const date = (t: number) => shortDay.format(t * 1000);

export const Games = memo(function Games({ focus, onClearFocus, games: allGames, analyzed, archives, loadedMonths, loading, onLoadMonth, onAnalyze, onOpen, busy, statuses, background, onBackground }: {
  focus?: Focus | null; onClearFocus: () => void;
  statuses: Map<string, { status: Status; error?: string }>; background: 'off' | 'fast' | 'standard'; onBackground: (v: 'off' | 'fast' | 'standard') => void;
  games: Game[]; analyzed: Analyzed[]; archives: string[]; loadedMonths: string[]; loading: boolean; busy: boolean;
  onLoadMonth: (url: string) => void; onAnalyze: (g: Game[], d: DepthKey) => void; onOpen: (id: string, ply?: number) => void;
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
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('date');
  const [quick, setQuick] = useState<Quick>('all');
  const [more, setMore] = useState(false);
  const games = useMemo(() => { if (!focus?.ids) return allGames; const ids = new Set(focus.ids); return allGames.filter((g) => ids.has(g.id)); }, [allGames, focus]);
  const [shownSpots, setShownSpots] = useState(PAGE);
  const tally = (s: Status) => games.filter((g) => (statuses.get(g.id)?.status ?? 'pending') === s).length;
  // one pass over the analyses, not one per rendered row and per sort comparison
  const done = useMemo(() => new Map(analyzed.map((a) => { const moves = playerMoves(a); return [a.game.id, { a, accuracy: accuracy(moves), blunders: moves.filter((m) => m.category === 'blunder').length }]; })), [analyzed]);
  const needle = search.trim().toLowerCase();
  const list = games.filter((g) => {
    const d = new Date(g.endTime * 1000).toISOString().slice(0, 10);
    const [y, m] = d.split('-');
    return (month === 'all' || month.endsWith(`${y}/${m}`)) && (cadence === 'all' || g.timeClass === cadence) && (result === 'all' || g.result === result)
      && (color === 'all' || g.color === color) && (!from || d >= from) && (!to || d <= to)
      && (!needle || g.opponent.toLowerCase().includes(needle) || g.opening.toLowerCase().includes(needle))
      && (quick === 'all' || (quick === 'todo' ? !done.has(g.id) : quick === 'blunder' ? (done.get(g.id)?.blunders ?? 0) > 0 : g.result === quick));
  });
  if (sort === 'old') list.reverse();
  else if (sort === 'rating') list.sort((a, b) => b.opponentRating - a.opponentRating);
  // games without a figure go last
  else if (sort === 'accuracy') list.sort((a, b) => (done.get(b.id)?.accuracy ?? -1) - (done.get(a.id)?.accuracy ?? -1));
  else if (sort === 'blunders') list.sort((a, b) => (done.get(b.id)?.blunders ?? -1) - (done.get(a.id)?.blunders ?? -1));
  const pages = Math.max(1, Math.ceil(list.length / PAGE)), current = Math.min(page, pages - 1);
  const next = archives.find((a) => !loadedMonths.includes(a));
  const chosen = games.filter((g) => selected.includes(g.id));
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(0); };

  if (focus?.spots) return (
    <Card title={`${focus.title} (${focus.spots.length})`}>
      <button className="btn mb-3" onClick={onClearFocus}>✕ Revenir à toutes les parties</button>
      {!focus.spots.length && <Empty>Aucune position.</Empty>}
      <ul className="space-y-1.5">{focus.spots.slice(0, shownSpots).map((s) => <li key={`${s.gameId}${s.ply}`}><button className="btn flex w-full justify-between gap-2 text-left" onClick={() => onOpen(s.gameId, s.ply)}><span className="truncate">{s.label}</span><span aria-hidden="true">›</span></button></li>)}</ul>
      {shownSpots < focus.spots.length && <button className="btn mt-3" onClick={() => setShownSpots(shownSpots + PAGE)}>Afficher plus</button>}
    </Card>
  );
  return (
    <Card title={`Parties (${list.length}) · ${loadedMonths.length}/${archives.length} mois chargés`}>
      {focus && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-violet p-2 text-sm"><b className="mr-auto">{focus.title}</b><button className="btn !py-1 !text-xs" onClick={onClearFocus}>✕ Toutes les parties</button></div>}
      <div className="mb-3 rounded-xl bg-raised/60 p-3 text-sm">
        <div className="mb-2 flex items-center gap-2"><div className="flex-1"><Progress value={games.length ? (games.length - tally('pending') - tally('running') - tally('error')) / games.length : 0} /></div><b className="tabular-nums">{games.length ? Math.floor((100 * (games.length - tally('pending') - tally('running') - tally('error'))) / games.length) : 0} %</b></div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span><b>{games.length}</b> importées</span>
          {(['done', 'quick', 'running', 'pending', 'error'] as Status[]).map((st) => tally(st) > 0 && <span key={st}><i className="mr-1 inline-block size-2 rounded-full" style={{ background: STATUS_COLOR[st] }} /><b>{tally(st)}</b> {STATUS_FR[st].toLowerCase()}</span>)}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-400">Analyse en arrière-plan (site ouvert)</span>
          <Select label="Analyse en arrière-plan" value={background} onChange={onBackground} options={[['off', 'Désactivée'], ['fast', 'Rapide (provisoire)'], ['standard', 'Complète']]} />
        </div>
      </div>
      <div className="mb-2 flex flex-wrap gap-2">
        <input className="field min-w-0 flex-1 !text-sm" type="search" aria-label="Rechercher une partie" placeholder="Adversaire ou ouverture" value={search} onChange={(e) => set(setSearch)(e.target.value)} />
        <Select label="Trier" value={sort} onChange={set(setSort)} options={[['date', 'Plus récentes'], ['old', 'Plus anciennes'], ['rating', 'Adversaire le plus fort'], ['accuracy', 'Meilleure précision'], ['blunders', 'Plus de gaffes']]} />
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {QUICK.map(([k, l]) => <button key={k} className={`btn !rounded-full !px-3 !py-1 !text-xs ${quick === k ? 'btn-primary' : ''}`} aria-pressed={quick === k} onClick={() => set(setQuick)(k)}>{l}</button>)}
        <button className="btn !rounded-full !px-3 !py-1 !text-xs" aria-expanded={more} onClick={() => setMore(!more)}>Plus de filtres</button>
      </div>
      <div className={`mb-3 flex flex-wrap gap-2 ${more ? '' : 'hidden'}`}>
        <Select label="Mois" value={month} onChange={(v) => { set(setMonth)(v); if (v !== 'all' && !loadedMonths.includes(v)) onLoadMonth(v); }} options={[['all', 'Tous les mois chargés'], ...archives.map((a): [string, string] => [a, monthLabel(a)])]} />
        <Select label="Cadence" value={cadence} onChange={set(setCadence)} options={[['all', 'Toutes cadences'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapide'], ['daily', 'Différé']]} />
        <Select label="Résultat" value={result} onChange={set(setResult)} options={[['all', 'Tous résultats'], ['win', 'Victoires'], ['loss', 'Défaites'], ['draw', 'Nulles']]} />
        <Select label="Couleur" value={color} onChange={set(setColor)} options={[['all', 'Deux couleurs'], ['w', 'Blancs'], ['b', 'Noirs']]} />
        <label className="flex items-center gap-1 text-xs text-zinc-500">Du<input type="date" className="field !text-sm" value={from} onChange={(e) => set(setFrom)(e.target.value)} /></label>
        <label className="flex items-center gap-1 text-xs text-zinc-500">Au<input type="date" className="field !text-sm" value={to} onChange={(e) => set(setTo)(e.target.value)} /></label>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select label="Profondeur d’analyse" value={depth} onChange={setDepth} options={Object.entries(DEPTHS).map(([k, v]): [DepthKey, string] => [k as DepthKey, `${({ fast: 'Rapide', standard: 'Standard', deep: 'Profonde' })[k as DepthKey]} (prof. ${v.depth})`])} />
        <button className="btn btn-primary" disabled={!chosen.length || busy} onClick={() => { onAnalyze(chosen, depth); setSelected([]); }}>Analyser la sélection {chosen.length || ''}</button>
        <button className="btn" onClick={() => setSelected(list.filter((g) => !done.has(g.id)).slice(0, 10).map((g) => g.id))}>Sélectionner 10 récentes</button>
        {selected.length > 0 && <button className="btn" onClick={() => setSelected([])}>Effacer</button>}
      </div>
      {!list.length && !loading && <Empty>Aucune partie ne correspond à ces filtres dans les mois chargés.</Empty>}
      <ul className="space-y-2">
        {list.slice(current * PAGE, (current + 1) * PAGE).map((g, i, shown) => {
          const a = done.get(g.id);
          const header = (sort === 'date' || sort === 'old') && (i === 0 || dayLabel(shown[i - 1].endTime) !== dayLabel(g.endTime)) ? dayLabel(g.endTime) : null;
          return (
            <Fragment key={g.id}>
            {header && <li className="sticky top-0 z-10 bg-panel/95 pt-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">{header}</li>}
            <li style={{ borderLeft: `4px solid ${g.result === 'win' ? '#34d399' : g.result === 'loss' ? '#fb7185' : '#71717a'}` }} className="flex items-center gap-3 rounded-xl border border-edge p-3 hover:border-violet/60">
              <input type="checkbox" className="size-5 accent-violet" aria-label={`Sélectionner la partie contre ${g.opponent}`} checked={selected.includes(g.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, g.id] : selected.filter((x) => x !== g.id))} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                  <span title="Ta couleur" className={`rounded border border-zinc-400 px-1 text-[11px] ${g.color === 'w' ? 'bg-white text-black' : 'bg-black text-white'}`}>{g.color === 'w' ? '♔ Blancs' : '♚ Noirs'}</span>
                  <span className="truncate">vs {g.opponent}</span><span className="font-normal text-zinc-500">({g.opponentRating || '?'})</span>
                  {g.source === 'pgn' && <span className="rounded bg-raised px-1 text-[10px] text-zinc-400">PGN</span>}
                  <span className={g.result === 'win' ? 'text-mint' : g.result === 'loss' ? 'text-rose-400' : 'text-zinc-400'}>{RESULT_FR[g.result]}</span>
                </div>
                <div className="truncate text-xs text-zinc-500">{date(g.endTime)} · {CADENCE_FR[g.timeClass] ?? g.timeClass} {g.timeControl} · avant : {g.ratingBefore ?? '—'} · {g.opening}</div>
                <div className="text-xs" style={{ color: STATUS_COLOR[statuses.get(g.id)?.status ?? 'pending'] }} title={statuses.get(g.id)?.error}>{(statuses.get(g.id)?.status ?? 'pending') === 'pending' && background !== 'off' ? 'En attente' : STATUS_FR[statuses.get(g.id)?.status ?? 'pending']}</div>
              </div>
              {a ? <button className="btn" onClick={() => onOpen(g.id)} title={isProvisional(a.a.analysis) ? 'Précision provisoire' : 'Précision'}>Revoir {isProvisional(a.a.analysis) ? '~' : ''}{a.accuracy?.toFixed(0)}%</button>
                : <button className="btn" disabled={busy} onClick={() => onAnalyze([g], depth)}>Analyser</button>}
            </li>
            </Fragment>
          );
        })}
      </ul>
      {loading && <Loading label="Je récupère tes parties sur Chess.com…" />}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm">
          <button className="btn" disabled={current === 0} onClick={() => setPage(current - 1)}>‹</button>{current + 1} / {pages}
          <button className="btn" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>›</button>
        </div>
        {next && <button className="btn" disabled={loading} onClick={() => onLoadMonth(next)}>Charger {monthLabel(next)}</button>}
      </div>
    </Card>
  );
});
