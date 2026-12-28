import { useState } from 'react';
import { ComparePlayers } from './ComparePlayers';
import type { Game } from '../api/chesscom';
import { Card, Empty, PageHead, Select, Tabs } from '../components/ui';
import { aggregate, fmt, openings, record, type Analyzed } from '../stats/stats';
import { date } from './Games';

type Mode = 'games' | 'periods' | 'colors';
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

export function CompareOwn({ games, analyzed }: { games: Game[]; analyzed: Analyzed[] }) {
  const [mode, setMode] = useState<Mode>('periods');
  const sorted = [...analyzed].sort((a, b) => b.game.endTime - a.game.endTime);
  const [ga, setGa] = useState(''), [gb, setGb] = useState('');
  const [pa, setPa] = useState([iso(30), iso(0)]), [pb, setPb] = useState([iso(60), iso(31)]);
  const inRange = (g: Game, [f, t]: string[]) => { const d = new Date(g.endTime * 1000).toISOString().slice(0, 10); return d >= f && d <= t; };
  const pick = (side: 0 | 1): { name: string; games: Game[]; analyzed: Analyzed[] } => {
    if (mode === 'games') {
      const x = sorted.find((a) => a.game.id === [ga, gb][side]) ?? sorted[side];
      return { name: x ? `contre ${x.game.opponent}` : '—', games: x ? [x.game] : [], analyzed: x ? [x] : [] };
    }
    const test = mode === 'colors' ? (g: Game) => g.color === (side ? 'b' : 'w') : (g: Game) => inRange(g, side ? pb : pa);
    return { name: mode === 'colors' ? (side ? 'Noirs' : 'Blancs') : side ? 'Période B' : 'Période A', games: games.filter(test), analyzed: analyzed.filter((a) => test(a.game)) };
  };
  const sides = [pick(0), pick(1)];
  const data = sides.map((s) => ({ ...aggregate(s.analyzed), record: record(s.games), ops: openings(s.games, s.analyzed) }));
  const per = (n: number, d: number) => (d ? n / d : null);
  const rows: [string, (d: (typeof data)[number]) => number | null, string, boolean][] = [
    ['Parties', (d) => d.record.total, '', true], ['Victoires', (d) => d.record.winRate, '%', true], ['Parties analysées', (d) => d.games, '', true],
    ['Précision', (d) => d.accuracy, '%', true], ['Écart moyen (cp)', (d) => d.acpl, '', false], ['Coups optimaux', (d) => d.optimalRate, '%', true],
    ['Imprécisions / partie', (d) => per(d.counts.inaccuracy, d.games), '', false], ['Erreurs / partie', (d) => per(d.counts.mistake, d.games), '', false],
    ['Gaffes / partie', (d) => per(d.counts.blunder, d.games), '', false], ['Précision ouverture', (d) => d.phases[0].accuracy, '%', true],
    ['Précision milieu', (d) => d.phases[1].accuracy, '%', true], ['Précision finale', (d) => d.phases[2].accuracy, '%', true],
  ];
  const names = [...new Set(data.flatMap((d) => d.ops.map((o) => o.name)))].slice(0, 10);

  return (
    <div className="space-y-4">
      <Card title="Choisir quoi comparer">
        <div className="flex flex-wrap gap-2">
          <Select label="Comparison" value={mode} onChange={setMode} options={[['periods', 'Deux périodes'], ['games', 'Deux parties'], ['colors', 'Blancs vs Noirs']]} />
          {mode === 'games' && sorted.length > 1 && [[ga, setGa, 0], [gb, setGb, 1]].map(([v, set, i]) => (
            <Select key={i as number} label={`Partie ${i}`} value={(v as string) || sorted[i as number].game.id} onChange={set as (s: string) => void}
              options={sorted.map((a): [string, string] => [a.game.id, `${date(a.game.endTime)}, contre ${a.game.opponent}`])} />
          ))}
          {mode === 'periods' && ([['A', pa, setPa], ['B', pb, setPb]] as const).map(([n, v, set]) => (
            <div key={n} className="flex flex-wrap items-center gap-1 text-sm">Période {n}
              {[0, 1].map((i) => <input key={i} type="date" aria-label={`Période ${n} ${i ? 'fin' : 'début'}`} className="field !text-sm" value={v[i]} onChange={(e) => set(v.map((x, k) => (k === i ? e.target.value : x)))} />)}
            </div>
          ))}
        </div>
      </Card>
      {mode === 'games' && sorted.length < 2 ? <Empty>Analyse au moins deux parties pour les comparer.</Empty> : (
        <Card title="Résultat" note="En vert : le meilleur des deux. Un tiret : pas de donnée.">
          <table className="w-full text-sm tabular-nums">
            <thead><tr><th />{sides.map((s, i) => <th key={i} className="max-w-28 truncate text-right">{s.name}</th>)}</tr></thead>
            <tbody>{rows.map(([label, get, unit, higher]) => {
              const v = data.map(get);
              return <tr key={label} className="border-t border-edge"><td className="py-1.5 text-zinc-400">{label}</td>{v.map((x, i) => {
                const o = v[1 - i], win = x !== null && o !== null && x !== o && (higher ? x > o : x < o) && !label.startsWith('Parties');
                return <td key={i} className={`text-right ${win ? 'font-bold text-mint' : ''}`}>{fmt(x, unit, Number.isInteger(x) ? 0 : 1)}</td>;
              })}</tr>;
            })}</tbody>
          </table>
        </Card>
      )}
      <Card title="Ouvertures : score et précision">
        {!names.length ? <Empty>Aucune partie d’un côté ni de l’autre.</Empty> : <table className="w-full text-sm"><tbody>{names.map((n) => <tr key={n} className="border-t border-edge"><td className="py-1">{n}</td>{data.map((d, i) => { const o = d.ops.find((x) => x.name === n); return <td key={i} className="text-right tabular-nums">{o ? `${fmt(o.score, '%', 0)}, ${fmt(o.accuracy, '%', 0)}` : '—'}</td>; })}</tr>)}</tbody></table>}
      </Card>
    </div>
  );
}

export default function Compare(props: { username: string; games: Game[]; analyzed: Analyzed[]; busy: boolean; version: number; onAnalyze: (games: Game[], owner: string) => Promise<void> }) {
  const [tab, setTab] = useState<'players' | 'mine'>('players');
  return (
    <div className="space-y-4">
      <PageHead title="Comparer">Votre jeu face à d’autres joueurs, ou deux moments de votre jeu.</PageHead>
      <Tabs label="Type de comparaison" value={tab} onChange={setTab} options={[['players', 'Autres joueurs'], ['mine', 'Mes périodes et parties']]} />
      {tab === 'players' ? <ComparePlayers {...props} /> : <CompareOwn games={props.games} analyzed={props.analyzed} />}
    </div>
  );
}
