/** "Neuille knows your game": recurring problems, each with its figure, a real example and something to do. */
import { useMemo } from 'react';
import type { Game } from '../api/chesscom';
import { startOf } from '../stats/series';
import { openings, playerMoves, mean, type Analyzed } from '../stats/stats';
import { exercises, readHistory } from '../stats/training';
import { weaknesses } from '../stats/weaknesses';
import { Board, loadLook } from './Board';
import { ChessCoach } from './ChessCoach';
import { Card, Empty, Progress } from './ui';

export function Coach({ username, games, analyzed, onOpen }: { username: string; games: Game[]; analyzed: Analyzed[]; onOpen: (id: string, ply?: number) => void }) {
  const v = useMemo(() => {
    const weak = weaknesses(analyzed).slice(0, 3);
    const problem = openings(games, analyzed).filter((o) => o.total >= 4 && o.score !== null && o.score < 45).sort((a, b) => a.score! - b.score!)[0];
    const lastOfProblem = problem && analyzed.filter((a) => a.game.opening.startsWith(problem.name) && a.game.result !== 'win').sort((a, b) => b.game.endTime - a.game.endTime)[0];
    // weekly objectives, measured from Monday
    const monday = startOf(Date.now() / 1000, 'week');
    const blunders = (l: Analyzed[]) => mean(l.map((a) => playerMoves(a).filter((m) => m.category === 'blunder').length));
    const before = blunders(analyzed.filter((a) => a.game.endTime < monday && a.game.endTime > monday - 30 * 86400));
    const week = analyzed.filter((a) => a.game.endTime >= monday);
    const reviewed = new Set(readHistory(username).filter((h) => h.ok && h.at / 1000 >= monday).map((h) => h.id)).size;
    const goals: { title: string; detail: string; progress: number }[] = [];
    if (exercises(analyzed).length) goals.push({ title: 'Réussir 3 exercices tirés de tes erreurs', detail: `${Math.min(3, reviewed)} / 3 cette semaine (onglet Entraînement).`, progress: reviewed / 3 });
    if (before !== null && before > 0) {
      const now = blunders(week), target = before * 0.8;
      goals.push({ title: `Moins de ${target.toFixed(1)} gaffe(s) par partie`, detail: week.length < 3 ? `${week.length} / 3 parties analysées cette semaine. Référence des 30 jours précédents : ${before.toFixed(1)}.` : `Cette semaine : ${now!.toFixed(1)} sur ${week.length} parties.`, progress: week.length < 3 ? 0 : now! <= target ? 1 : Math.max(0, (before - now!) / (before - target)) });
    }
    if (problem) {
      const played = games.filter((g) => g.endTime >= monday && g.opening.startsWith(problem.name)).length;
      goals.push({ title: `Étudier : ${problem.name}`, detail: `${played} / 3 parties jouées avec cette ouverture cette semaine (score actuel ${problem.score!.toFixed(0)} %).`, progress: played / 3 });
    }
    return { weak, problem, lastOfProblem, goals };
  }, [username, games, analyzed]);

  return (
    <Card title="Neuille connaît ton jeu" note={`Calculé sur ${analyzed.length} parties analysées.`}>
      {analyzed.length < 3 ? <Empty mood="focused">Analyse au moins 3 parties et je te dirai ce qui te coûte des points.</Empty> : (
        <div className="space-y-4">
          {v.goals.length > 0 && <div><h3 className="mb-2 text-sm font-semibold text-electric">Objectifs de la semaine</h3>
            <ul className="grid gap-2 md:grid-cols-3">{v.goals.map((g) => <li key={g.title} className="rounded-xl bg-raised/60 p-3"><b className="text-sm">{g.progress >= 1 ? '✓ ' : ''}{g.title}</b><p className="mb-2 text-xs text-zinc-400">{g.detail}</p><Progress value={Math.min(1, g.progress)} color={g.progress >= 1 ? '#22c55e' : undefined} /></li>)}</ul></div>}
          {!v.weak.length && !v.problem && <ChessCoach mood="happy" title="Rien de récurrent" text="Aucune mauvaise habitude ne ressort avec assez d’exemples. Continue, je surveille." />}
          {v.weak.map((w) => {
            const e = w.examples[0];
            return (
              <div key={w.key} className="grid gap-3 rounded-xl border border-edge p-3 sm:grid-cols-[1fr_9rem]">
                <div className="text-sm">
                  <b>{w.title}</b><p className="text-zinc-300">{w.problem}</p>
                  <p className="text-xs text-zinc-500">{w.hits} fois sur {w.chances} coups concernés ({w.rate.toFixed(1)} %){w.trend.older !== null && w.trend.recent !== null ? ` · ${w.trend.older.toFixed(1)} % → ${w.trend.recent.toFixed(1)} %` : ''}</p>
                  <p className="mt-1 text-electric">{w.exercise}</p>
                </div>
                <button className="cursor-pointer text-left text-xs text-zinc-400" onClick={() => onOpen(e.gameId, e.ply)}><Board fen={e.fen} flipped={e.flipped} look={loadLook()} />Exemple : {e.label}</button>
              </div>
            );
          })}
          {v.problem && <div className="rounded-xl border border-edge p-3 text-sm"><b>Ouverture à problème : {v.problem.name}</b>
            <p className="text-zinc-300">{v.problem.win} victoires, {v.problem.draw} nulles, {v.problem.loss} défaites sur {v.problem.total} parties.</p>
            <p className="text-electric">Revois ta dernière défaite et note le premier coup où tu sors de ta préparation.</p>
            {v.lastOfProblem && <button className="btn mt-2 !text-xs" onClick={() => onOpen(v.lastOfProblem!.game.id)}>Exemple : contre {v.lastOfProblem.game.opponent}</button>}</div>}
        </div>
      )}
    </Card>
  );
}
