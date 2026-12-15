/**
 * Anti-cheat, private: a suspicion index per game (src/stats/cheat.ts), computed in this browser only, never shared.
 */
import { useMemo } from 'react';
import { cheatReport, gameLevel, LEVEL_NAME, LEVELS, MIN_REFERENCES, type Level } from '../stats/cheat';
import type { Analyzed } from '../stats/stats';

const TEXT: Record<Level, string> = { clean: 'text-emerald-300', normal: 'text-sky-300', suspect: 'text-amber-300', potentiel: 'text-orange-400', cheater: 'text-red-400' };
const FILL: Record<Level, string> = { clean: 'bg-emerald-500', normal: 'bg-sky-500', suspect: 'bg-amber-400', potentiel: 'bg-orange-500', cheater: 'bg-red-500' };

/** The five levels in a row, the current one lit. */
function Scale({ level }: { level: Level }) {
  return (
    <ol className="mt-3 grid grid-cols-5 gap-1 text-center text-[10px] leading-tight sm:text-xs" aria-label="Niveaux">
      {LEVELS.map((l) => (
        <li key={l} className={l === level ? 'font-bold text-white' : 'text-zinc-500'}>
          <div className={`mb-1 h-2 rounded-full ${FILL[l]} ${l === level ? '' : 'opacity-25'}`} />{LEVEL_NAME[l]}
        </li>
      ))}
    </ol>
  );
}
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
            <p className={`font-display text-4xl font-extrabold sm:text-5xl ${TEXT[report.level!]}`} data-testid="cheat-level" data-level={report.level}>{LEVEL_NAME[report.level!]}</p>
            <p className="mt-1 text-sm">Suspicion moyenne <b className={TEXT[report.level!]} data-testid="cheat-average">{report.average} %</b> · {report.judged} partie{report.judged > 1 ? 's' : ''} jugée{report.judged > 1 ? 's' : ''}</p>
            <p className="mt-1 text-sm" data-testid="cheat-high">Parties à 90 % ou plus : <b>{report.high}</b> <span className="text-zinc-400">(un joueur honnête : environ {report.expectedHigh})</span>{report.chance !== null && report.chance < 0.05 && <span className={TEXT[report.level!]}> · par hasard : {report.chance < 0.001 ? 'moins de 1 chance sur 1 000' : `1 chance sur ${Math.round(1 / report.chance)}`}</span>}</p>
            <Scale level={report.level!} />
            {report.judged < 10 && report.average >= 75 && <p className="mt-2 text-xs text-zinc-400">« Cheater probable » demande au moins 10 parties jugées.</p>}
          </>
        )}
        <p className="mt-3 text-xs text-zinc-500">Pourcentage = coups plus proches de Stockfish que X % des parties de joueurs du même niveau. Un indice statistique, pas une preuve.</p>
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
                  {g.index !== null && <div className="mt-1.5 h-1.5 rounded-full bg-zinc-800"><div className={`h-full rounded-full ${FILL[gameLevel(g.index)]}`} style={{ width: `${Math.max(3, g.index)}%` }} /></div>}
                </div>
                <div className={`w-24 shrink-0 text-right ${g.index === null ? 'text-zinc-600' : TEXT[gameLevel(g.index)]}`}>
                  {g.index === null ? <span className="text-xs">{g.missing === 'courte' ? 'trop courte' : 'à comparer'}</span> : <>
                    <p className="whitespace-nowrap font-display text-2xl font-extrabold">{g.index} %</p>
                    <p className="text-[11px] font-semibold leading-tight">{LEVEL_NAME[gameLevel(g.index)]}</p>
                  </>}
                </div>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
export default FairPlay;
