/** Trends found in your analysed games. Each one points at real positions; nothing is shown without enough data. */
import { memo, useMemo, useState } from 'react';
import { accuracy, aggregate, fmt, openings, playerMoves, mean, type Analyzed } from '../stats/stats';
import { weaknesses, type Weakness } from '../stats/weaknesses';
import type { Game } from '../api/chesscom';
import { Mascot } from './Mascot';
import { Card } from './ui';

type Open = (id: string, ply?: number) => void;
const Trend = ({ w, onOpen }: { w: Weakness; onOpen: Open }) => (
  <li className="border-t border-edge py-2 text-sm">
    <b>{w.title}</b> <span className="text-zinc-500">({w.hits} fois sur {w.chances} coups concernés)</span>
    <p className="text-zinc-400">{w.problem}</p>
    <div className="mt-1 flex flex-wrap gap-1.5">{w.examples.map((e) => <button key={e.gameId + e.ply} className="btn !py-1 !text-xs" onClick={() => onOpen(e.gameId, e.ply)}>{e.label}</button>)}</div>
  </li>
);

export const Insights = memo(function Insights({ analyzed, onOpen, games }: { games: Game[]; analyzed: Analyzed[]; onOpen: Open }) {
  const found = useMemo(() => weaknesses(analyzed.filter((a) => !a.game.neutral)).slice(0, 3), [analyzed]);
  const [open, setOpen] = useState(false);
  if (!games.length || !found.length) return null;
  return (
    <section className="card !p-3" aria-label="Recommandations de Neuille">
      <button className="flex w-full cursor-pointer items-center gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Mascot mood="analysis" size={48} />
        <span className="min-w-0 flex-1 text-sm"><b>Neuille a repéré : {found[0].title.toLowerCase()}</b><span className="block text-zinc-400">{found[0].problem}</span></span>
        <span aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>
      {open && <ul className="mt-2">{found.map((w) => <Trend key={w.key} w={w} onOpen={onOpen} />)}</ul>}
    </section>
  );
});

export function SelectionReport({ list, onOpen, onClose }: { list: Analyzed[]; onOpen: Open; onClose: () => void }) {
  const chrono = [...list].sort((a, b) => a.game.endTime - b.game.endTime), half = Math.floor(chrono.length / 2);
  const avg = (l: Analyzed[]) => mean(l.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null));
  const total = aggregate(list), older = avg(chrono.slice(0, half)), recent = avg(chrono.slice(half));
  const played = openings(list.map((a) => a.game), list).slice(0, 4), weak = weaknesses(list).slice(0, 3);
  const colour = (c: 'w' | 'b') => { const l = list.filter((a) => a.game.color === c); return l.length ? `${l.filter((a) => a.game.result === 'win').length} victoire(s) sur ${l.length}, précision ${fmt(avg(l), ' %')}` : 'aucune partie'; };
  return (
    <Card title={`Comparaison de ${list.length} parties`}>
      <button className="btn mb-2 !py-1 !text-xs" onClick={onClose}>Fermer la comparaison</button>
      <dl className="space-y-1 text-sm">
        <div><dt className="inline text-zinc-400">Erreurs les plus fréquentes : </dt><dd className="inline">{total.counts.blunder} gaffes, {total.counts.mistake} erreurs, {total.counts.inaccuracy} imprécisions, {total.missedTactics} tactiques manquées</dd></div>
        <div><dt className="inline text-zinc-400">Avec les Blancs : </dt><dd className="inline">{colour('w')}</dd></div>
        <div><dt className="inline text-zinc-400">Avec les Noirs : </dt><dd className="inline">{colour('b')}</dd></div>
        <div><dt className="inline text-zinc-400">Qualité de jeu : </dt><dd className="inline">{fmt(older, ' %')} sur les plus anciennes, {fmt(recent, ' %')} sur les plus récentes{older !== null && recent !== null && ` (${recent >= older ? '+' : ''}${(recent - older).toFixed(1)})`}</dd></div>
        <div><dt className="inline text-zinc-400">Ouvertures : </dt><dd className="inline">{played.map((o) => `${o.name} (${o.total})`).join(', ')}</dd></div>
      </dl>
      {weak.length > 0 ? <ul className="mt-2">{weak.map((w) => <Trend key={w.key} w={w} onOpen={onOpen} />)}</ul> : <p className="mt-2 text-sm text-zinc-500">Pas encore assez de coups pour dégager un problème récurrent.</p>}
    </Card>
  );
}
