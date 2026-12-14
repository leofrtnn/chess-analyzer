import type { AnalyzedMove } from './analyze';

export interface Moment { ply: number; kind: 'turn' | 'worst' | 'missed' | 'swing' | 'conversion' | 'mate' | 'lost'; label: string; }

/** Key moments, computed from winning chances only. */
export function keyMoments(moves: AnalyzedMove[], me: 'w' | 'b', won: boolean): Moment[] {
  const pov = (m: AnalyzedMove, w: number) => (m.color === 'w' ? w : 100 - w);
  const loss = (m: AnalyzedMove) => Math.max(0, pov(m, m.winBefore) - pov(m, m.winAfter));
  const top = (list: AnalyzedMove[], score: (m: AnalyzedMove) => number) => [...list].sort((a, b) => score(b) - score(a))[0];
  const out: Moment[] = [];
  const add = (m: AnalyzedMove | undefined, kind: Moment['kind'], label: string) => { if (m) out.push({ ply: m.ply, kind, label }); };
  // the turning point is the biggest loss among moves that change which side stands better
  const side = (w: number) => (w >= 62 ? 1 : w <= 38 ? -1 : 0);
  const changes = moves.filter((m) => side(m.winBefore) !== side(m.winAfter) && loss(m) > 10);
  add(top(changes, loss), 'turn', 'Tournant de la partie');
  add(moves.find((m) => m.color === me && loss(m) > 20), 'worst', 'Première grosse erreur');
  add(top(moves.filter((m) => m.color === me && loss(m) > 10), loss), 'worst', 'Ta plus grosse erreur');
  add(top(moves.filter((m) => m.color === me && m.bestUci !== m.uci && (m.missedTactic || m.missedMate)), loss), 'missed', 'Meilleure occasion manquée');
  add(changes[0], 'swing', 'L’avantage change de main');
  if (won) add(moves.find((m) => m.color === me && pov(m, m.winAfter) >= 80), 'conversion', 'Début de la position gagnante');
  for (const m of moves.filter((m) => m.color === me && m.before.mate !== undefined && (m.before.mate > 0) === (me === 'w')).slice(0, 2))
    add(m, 'mate', m.missedMate ? 'Mat manqué' : 'Occasion de mat saisie');
  add(moves.find((m) => m.color === me && pov(m, m.winBefore) >= 80 && pov(m, m.winAfter) <= 60), 'lost', 'Position gagnante perdue');
  // one entry per move: several labels on the same move are merged
  return out.reduce<Moment[]>((all, x) => {
    const same = all.find((y) => y.ply === x.ply);
    if (same) same.label += ` · ${x.label}`; else all.push({ ...x });
    return all;
  }, []);
}
