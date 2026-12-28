/** The weekly report: what moved, what to work on, one goal. */
import { useMemo } from 'react';
import type { Game } from '../api/chesscom';
import { accuracy, fmt, playerMoves, type Analyzed } from '../stats/stats';
import { readDays, streakOf, dayOf, weekly } from '../stats/week';
import { Mascot } from './Mascot';
import { Card } from './ui';

export function WeekCard({ games, analyzed, onOpen }: { games: Game[]; analyzed: Analyzed[]; onOpen: (id: string, ply?: number) => void }) {
  const w = useMemo(() => weekly(games, analyzed), [games, analyzed]);
  const streak = streakOf(readDays(), dayOf(Date.now()));
  const up = w.changes.filter((c) => c.better), down = w.changes.filter((c) => !c.better);
  const comment = !w.games ? 'Aucune partie cette semaine dans ce que j’ai chargé.' : !w.analyzed ? 'Analyse quelques parties de la semaine et je pourrai te dire ce qui a changé.'
    : down.length > up.length ? 'Semaine plus difficile. Un seul thème à la fois suffit.' : up.length ? 'Ça bouge dans le bon sens. On garde le rythme.' : 'Semaine stable.';
  const line = (title: string, list: typeof up, color: string, icon: string) => list.length > 0 && (
    <div><b className="text-sm" style={{ color }}>{icon} {title}</b>{list.map((c) => <p key={c.label} className="text-sm text-zinc-300">{c.label} : {fmt(c.before)}{c.unit} → <b>{fmt(c.now)}{c.unit}</b></p>)}</div>
  );
  return (
    <Card title="Bilan de la semaine" note={`Les 7 derniers jours contre les 7 d’avant : ${w.games} parties, ${w.analyzed} analysées.`}>
      <div className="mb-3 flex items-center gap-3 rounded-xl bg-raised/60 p-2 text-sm"><Mascot mood="teacher" size={52} /><p className="flex-1">{comment}</p>{streak > 0 && <span className="whitespace-nowrap font-bold text-gold" title="Jours d’entraînement d’affilée">🔥 {streak} j</span>}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        {line('En progrès', up, '#4fdc9c', '▲')}
        {line('En baisse', down, '#fb7185', '▼')}
        {w.weak && <div><b className="text-sm text-gold">🎯 À travailler : {w.weak.title}</b><p className="text-sm text-zinc-300">{w.weak.problem}</p><p className="text-sm text-zinc-400">Objectif : moins souvent que {w.weak.hits} fois sur {w.weak.chances} la semaine prochaine.</p></div>}
        {w.best && <div><b className="text-sm">🏆 Meilleure partie</b><p><button className="btn !text-xs" onClick={() => onOpen(w.best!.game.id)}>contre {w.best.game.opponent}, {fmt(accuracy(playerMoves(w.best)), ' %')} ›</button></p></div>}
      </div>
    </Card>
  );
}
