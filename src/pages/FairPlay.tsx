/**
 * Anti-cheat, private: a suspicion index per game (src/stats/cheat.ts), computed in this browser only, never shared.
 */
import { useMemo } from 'react';
import { cheatReport, MIN_REFERENCES } from '../stats/cheat';
import type { Analyzed } from '../stats/stats';

const tone = (x: number) => (x >= 90 ? 'text-orange-300' : x >= 70 ? 'text-amber-300' : 'text-emerald-300');
const bar = (x: number) => (x >= 90 ? 'bg-orange-400' : x >= 70 ? 'bg-amber-400' : 'bg-emerald-500');
const RESULT = { win: 'Victoire', loss: 'Défaite', draw: 'Nulle' } as const;

export function FairPlay({ username, analyzed }: { username: string; analyzed: Analyzed[] }) {
  const report = useMemo(() => cheatReport(analyzed), [analyzed]);
  const byId = useMemo(() => new Map(analyzed.map((a) => [a.game.id, a.game])), [analyzed]);
  const missingRefs = report.games.find((g) => g.missing === 'référence');
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="font-display text-3xl">Anti-triche</h1>
        <p className="text-sm text-zinc-400">{username} · visible par vous seul</p>
      </div>

      <div className="card !p-5" data-testid="cheat-summary">
        {report.average === null ? (
          <p data-testid="cheat-none">
            {!report.games.length ? 'Aucune partie analysée en profondeur : lancez l’analyse d’une partie pour obtenir son indice.'
              : missingRefs ? `Pas encore assez de parties de joueurs de ce niveau pour comparer (${missingRefs.references}/${MIN_REFERENCES}) : analysez quelques parties de plus.`
              : 'Ces parties sont trop courtes pour être jugées.'}
          </p>
        ) : (
          <>
            <p className="text-sm text-zinc-400">Suspicion moyenne</p>
            <p className={`font-display text-6xl font-extrabold ${tone(report.average)}`} data-testid="cheat-average">{report.average} %</p>
            <p className="mt-1 text-sm">{report.judged} partie{report.judged > 1 ? 's' : ''} jugée{report.judged > 1 ? 's' : ''} · <b>{report.high}</b> à 90 % ou plus</p>
          </>
        )}
        <p className="mt-3 text-xs text-zinc-500">Pourcentage = coups plus proches de Stockfish que X % des parties de joueurs du même niveau. Un indice, pas une preuve.</p>
      </div>

      <ul className="space-y-2" aria-label="Parties">
        {report.games.map((g) => {
          const game = byId.get(g.gameId);
          if (!game) return null;
          return (
            <li key={g.gameId}>
              <a className="card flex items-center gap-3 !p-3 hover:border-zinc-500" href={`#/${encodeURIComponent(username)}/review/${encodeURIComponent(g.gameId)}/0`} data-game-index={g.index ?? ''}>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">vs {game.opponent} <span className="text-zinc-500">({game.opponentRating})</span></p>
                  <p className="text-xs text-zinc-400">{new Date(game.endTime * 1000).toLocaleDateString('fr-FR')} · {RESULT[game.result]}{g.n ? ` · 1er choix Stockfish ${Math.round(100 * g.top1)} %` : ''}</p>
                  {g.index !== null && <div className="mt-1.5 h-1.5 rounded-full bg-zinc-800"><div className={`h-full rounded-full ${bar(g.index)}`} style={{ width: `${Math.max(3, g.index)}%` }} /></div>}
                </div>
                <p className={`w-20 shrink-0 whitespace-nowrap text-right font-display text-2xl font-extrabold ${g.index === null ? 'text-zinc-600' : tone(g.index)}`}>
                  {g.index === null ? <span className="text-xs font-normal">{g.missing === 'courte' ? 'trop courte' : 'à comparer'}</span> : `${g.index} %`}
                </p>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
export default FairPlay;
