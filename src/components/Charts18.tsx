/** The progress charts. Only the one on screen is computed. */
import { useEffect, useMemo, useState } from 'react';
import { openingFamily, type Game } from '../api/chesscom';
import { isProvisional } from '../analysis/analyze';
import { METRICS, averageAdvantage, buckets, type Bucket, type Metric } from '../stats/series';
import { fmt, groupBy, openings, record, summarize, playerMoves, type Analyzed } from '../stats/stats';
import { explore } from '../explore';
import { Bars } from './charts';
import { TimeChart } from './TimeChart';
import { CADENCE_FR, Card, Empty, Select } from './ui';

const EXTRA = [['colors', 'Blancs et Noirs dans le temps'], ['cadence', 'Performance par cadence'], ['openings', 'Performance par ouverture'], ['advantage', 'Courbe d’avantage moyenne'], ['bands', 'Selon le classement adverse']] as const;
type Key = string;
const day = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR');
const BUCKET_FR: Record<Bucket, string> = { day: 'jour', week: 'semaine', month: 'mois' };
const BANDS: [string, number, number][] = [['moins de 800', 0, 800], ['800–1199', 800, 1200], ['1200–1599', 1200, 1600], ['1600–1999', 1600, 2000], ['2000 et plus', 2000, Infinity]];

export function ProgressCharts({ games, analyzed, initial = 'accuracy' }: { games: Game[]; analyzed: Analyzed[]; initial?: Key }) {
  const [key, setKey] = useState<Key>(analyzed.length >= 2 ? initial : 'rating');
  const [size, setSize] = useState<Bucket | 'auto'>('auto');
  const cadences = useMemo(() => groupBy(games.filter((g) => g.rated), (g) => g.timeClass), [games]);
  const [cadence, setCadence] = useState('');
  const metric = METRICS.find((m) => m.key === key);
  const pool = useMemo(() => (metric?.engine ? analyzed.map((a) => a.game) : key === 'rating' ? (cadences.find(([k]) => k === cadence) ?? cadences[0])?.[1] ?? [] : games), [games, analyzed, key, cadence, cadences]);
  const used = metric?.engine || key === 'advantage' ? analyzed.map((a) => a.game) : pool;
  const times = used.map((g) => g.endTime);
  const span = times.length ? `${day(Math.min(...times))} → ${day(Math.max(...times))}` : 'aucune';
  const provisional = analyzed.filter((a) => isProvisional(a.analysis)).length;
  const engine = metric?.engine || key === 'advantage';
  const source = `${used.length} parties${engine ? ` analysées${provisional ? ` (dont ${provisional} provisoires)` : ''}` : ''} · période ${span} · mis à jour le ${day(Date.now() / 1000)}.`;

  const body = () => {
    if (metric) return <Series metric={metric} games={pool} analyzed={analyzed} size={size} />;
    if (key === 'colors') {
      const { list, size: b } = buckets(games, analyzed, size === 'auto' ? undefined : size);
      const rate = (rows: (typeof list)[number]['rows'], c: 'w' | 'b') => record(rows.filter((r) => r.game.color === c).map((r) => r.game)).winRate;
      return <TimeChart name="Victoires Blancs et Noirs" min={0} max={100} format={(v) => `${Math.round(v)} %`} color="#e4e4e7"
        points={list.map((x) => ({ label: x.label, value: rate(x.rows, 'w'), note: `Blancs : ${fmt(rate(x.rows, 'w'), ' %', 0)} · par ${BUCKET_FR[b]}` }))}
        second={{ name: 'Noirs', color: '#a78bfa', values: list.map((x) => rate(x.rows, 'b')) }} />;
    }
    if (key === 'cadence') return <Bars max={100} unit=" %" rows={groupBy(games, (g) => g.timeClass).map(([k, gs]) => ({ onClick: () => explore({ title: CADENCE_FR[k] ?? k, ids: gs.map((g) => g.id) }), label: `${CADENCE_FR[k] ?? k} · ${gs.length} parties`, values: [{ value: record(gs).winRate, color: '#22c55e', name: 'vict.' }, { value: summarize(analyzed.filter((a) => a.game.timeClass === k).flatMap(playerMoves)).accuracy, color: '#a78bfa', name: 'préc.' }] }))} />;
    if (key === 'openings') return <Bars max={100} unit=" %" rows={openings(games, analyzed).slice(0, 8).map((o) => ({ onClick: () => explore({ title: o.name, ids: games.filter((g) => openingFamily(g.opening) === o.name).map((g) => g.id) }), label: `${o.name} · ${o.total} parties`, values: [{ value: o.score, color: '#22c55e', name: 'score' }, { value: o.accuracy, color: '#a78bfa', name: 'préc.' }] }))} />;
    if (key === 'advantage') {
      const avg = averageAdvantage(analyzed);
      return <TimeChart name="Courbe d’avantage moyenne" split baseline={0} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`} points={avg.map((p) => ({ label: `${p.move}. coup`, value: p.value, note: `${p.value > 0 ? '+' : ''}${p.value.toFixed(2)} sur ${p.n} parties` }))} />;
    }
    return <Bars max={100} unit=" %" rows={BANDS.flatMap(([label, lo, hi]) => {
      const gs = games.filter((g) => g.opponentRating >= lo && g.opponentRating < hi);
      return gs.length ? [{ onClick: () => explore({ title: `Adversaires ${label}`, ids: gs.map((g) => g.id) }), label: `Adversaires ${label} · ${gs.length} parties`, values: [{ value: record(gs).winRate, color: '#22c55e', name: 'vict.' }, { value: summarize(analyzed.filter((a) => a.game.opponentRating >= lo && a.game.opponentRating < hi).flatMap(playerMoves)).accuracy, color: '#a78bfa', name: 'préc.' }] }] : [];
    })} />;
  };
  const how = metric?.how ?? (key === 'advantage' ? 'Avantage moyen en pions, de ton point de vue, après chaque coup (au moins 3 parties).' : '');

  return (
    <Card title="Courbes de progression" note={`${how} ${source}`.trim()}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Select label="Graphique" value={key} onChange={setKey} options={[...METRICS.map((m): [Key, string] => [m.key, m.label]), ...EXTRA.map(([k, l]): [Key, string] => [k, l])]} />
        {(metric || key === 'colors') && <Select label="Regroupement" value={size} onChange={setSize} options={[['auto', 'Auto'], ['day', 'Par jour'], ['week', 'Par semaine'], ['month', 'Par mois']]} />}
        {key === 'rating' && cadences.length > 1 && <Select label="Cadence du rating" value={cadence || cadences[0][0]} onChange={setCadence} options={cadences.map(([k, l]): [string, string] => [k, `${CADENCE_FR[k] ?? k} (${l.length})`])} />}
      </div>
      {used.length ? body() : <Empty>{engine ? 'Analyse quelques parties : ce graphique se remplira avec tes vrais résultats.' : 'Aucune partie dans cette sélection.'}</Empty>}
    </Card>
  );
}

function Series({ metric, games, analyzed, size }: { metric: Metric; games: Game[]; analyzed: Analyzed[]; size: Bucket | 'auto' }) {
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [metric, games, size]);
  const { points, best, worst, list } = useMemo(() => {
    const { list } = buckets(games, analyzed, size === 'auto' ? undefined : size);
    const points = list.map((x) => { const v = metric.value(x.rows); return { label: x.label, value: v, note: v === null ? 'pas de donnée' : `${+v.toFixed(1)}${metric.unit} (${x.rows.length} parties)`, n: x.rows.length }; });
    // best and worst periods only among those with enough games to mean something
    const solid = points.filter((p) => p.value !== null && p.n >= 3);
    const lower = ['blunders', 'mistakes', 'cpLoss', 'regularity'].includes(metric.key);
    const ranked = [...solid].sort((a, b) => (lower ? a.value! - b.value! : b.value! - a.value!));
    return { list, points, best: metric.key !== 'games' && ranked.length >= 2 ? ranked[0] : null, worst: metric.key !== 'games' && ranked.length >= 2 ? ranked[ranked.length - 1] : null };
  }, [metric, games, analyzed, size]);
  const lower = ['blunders', 'mistakes', 'cpLoss', 'regularity'].includes(metric.key);
  return (
    <>
      <TimeChart onSelect={setPicked} name={`Courbe ${metric.label}`} trend={!lower} height={260} points={points} min={metric.min} max={metric.max} format={(v) => `${+v.toFixed(1)}${metric.unit}`} />
      {picked !== null && list[picked] && <button className="btn btn-primary mt-2 !text-xs" onClick={() => explore({ title: `${metric.label} · ${list[picked].label}`, ids: list[picked].rows.map((r) => r.game.id) })}>Voir les {list[picked].rows.length} parties du {list[picked].label}</button>}
      {best && worst && <p className="mt-2 text-xs text-zinc-400">Meilleure période : <b className="text-mint">{best.label}</b> ({+best.value!.toFixed(1)}{metric.unit}) · pire : <b className="text-rose-300">{worst.label}</b> ({+worst.value!.toFixed(1)}{metric.unit}), périodes de 3 parties ou plus.</p>}
    </>
  );
}
