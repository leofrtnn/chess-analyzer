import type { AnalyzedMove } from '../analysis/analyze';
import { summarizeGame, type Fact } from '../analysis/summary';
import { Mascot } from './Mascot';

export function GameSummary({ moves, me, won, onGo }: { moves: AnalyzedMove[]; me: 'w' | 'b'; won: boolean; onGo: (ply: number) => void }) {
  const s = summarizeGame(moves, me, won);
  const row = (label: string, f: Fact | undefined, none = 'Aucun') => (
    <div className="border-t border-edge py-1.5"><div className="text-xs text-zinc-400">{label}</div>
      {f ? <button className="cursor-pointer text-left text-sm hover:text-violet" onClick={() => onGo(f.ply)}>{f.text} ›</button> : <div className="text-sm text-zinc-500">{none}</div>}</div>
  );
  const side = s.exploited;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3 rounded-xl bg-raised/60 p-2 text-sm"><Mascot mood="teacher" size={52} /><p>{s.comment}</p></div>
      {row('Moment décisif', s.decisive, 'Aucune bascule nette')}
      {row('Plus grosse erreur des Blancs', s.worst.w)}
      {row('Plus grosse erreur des Noirs', s.worst.b)}
      {row('Meilleur coup', s.best, 'Aucun coup exceptionnel détecté')}
      {row(`Occasions manquées (${s.missed.length})`, s.missed[0])}
      <div className="border-t border-edge py-1.5"><div className="text-xs text-zinc-400">Qui a le mieux tenu ses avantages</div>
        <div className="text-sm">{side ? `${side === 'w' ? 'Les Blancs' : 'Les Noirs'} : avantage net conservé sur ${s.held[side].kept} coups sur ${s.held[side].had}` : <span className="text-zinc-500">Pas assez de positions avantageuses pour le dire</span>}</div></div>
    </div>
  );
}
