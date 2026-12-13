import { useMemo, useState } from 'react';
import { DEPTHS, type DepthKey } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import { CADENCE_FR, Card, Empty, Loading, RESULT_FR, Select } from '../components/ui';
import { accuracy, playerMoves, type Analyzed } from '../stats/stats';

const PAGE = 20;
const monthLabel = (url: string) => { const [y, m] = url.split('/').slice(-2); return new Date(Number(y), Number(m) - 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); };
export const date = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: '2-digit' });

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
    <Card title={`Parties (${list.length}) · ${loadedMonths.length}/${archives.length} mois chargés`}>
      <div className="mb-3 flex flex-wrap gap-2">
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
        {list.slice(current * PAGE, (current + 1) * PAGE).map((g) => {
          const a = done.get(g.id);
          return (
            <li key={g.id} className="flex items-center gap-3 rounded-xl border border-edge p-3 hover:border-violet/60">
              <input type="checkbox" className="size-5 accent-violet" aria-label={`Sélectionner la partie contre ${g.opponent}`} checked={selected.includes(g.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, g.id] : selected.filter((x) => x !== g.id))} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                  <span title={g.color === 'w' ? 'Tu avais les Blancs' : 'Tu avais les Noirs'} className={`size-3 rounded-sm border border-zinc-500 ${g.color === 'w' ? 'bg-white' : 'bg-black'}`} />
                  <span className="truncate">{g.opponent}</span><span className="font-normal text-zinc-500">({g.opponentRating})</span>
                  <span className={g.result === 'win' ? 'text-mint' : g.result === 'loss' ? 'text-rose-400' : 'text-zinc-400'}>{RESULT_FR[g.result]}</span>
                </div>
                <div className="truncate text-xs text-zinc-500">{date(g.endTime)} · {CADENCE_FR[g.timeClass] ?? g.timeClass} {g.timeControl} · avant : {g.ratingBefore ?? '—'} · {g.opening}</div>
              </div>
              {a ? <button className="btn" onClick={() => onOpen(g.id)}>Revoir {accuracy(playerMoves(a))?.toFixed(0)}%</button>
                : <button className="btn" disabled={busy} onClick={() => onAnalyze([g], depth)}>Analyser</button>}
            </li>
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
}
