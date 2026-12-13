/** Recurring weaknesses, each backed by concrete positions from analyzed games. */
import { colorOf, parseFen, typeOf } from '../chess/chess';
import { hanging } from '../analysis/explain';
import type { AnalyzedMove } from '../analysis/analyze';
import { isError, playerMoves, rate, type Analyzed } from './stats';
import { pov } from './style';

export interface Example { gameId: string; ply: number; fen: string; label: string; flipped: boolean; }
export interface Weakness { key: string; title: string; problem: string; exercise: string; hits: number; chances: number; rate: number; examples: Example[]; trend: { older: number | null; recent: number | null }; }

const bad = (m: AnalyzedMove) => m.category === 'inaccuracy' || isError(m);

/** True when a player's piece (not a pawn) can be won right after this move. */
export function leavesPiece(m: AnalyzedMove) {
  if (!isError(m)) return false;
  const h = hanging(parseFen(m.fenAfter));
  return !!h && h.type !== 'p' && h.loss >= 2;
}
const undeveloped = (m: AnalyzedMove) => {
  const p = parseFen(m.fenBefore), rank = m.color === 'w' ? 7 : 0;
  return [1, 2, 5, 6].filter((f) => { const x = p.board[rank * 8 + f]; return x && colorOf(x) === m.color && 'nb'.includes(typeOf(x)); }).length;
};
const lowClock = (a: Analyzed, m: AnalyzedMove) => {
  const base = Number(a.game.timeControl.split('+')[0]);
  return m.clock !== undefined && base > 0 && m.clock < base * 0.15;
};

type Detector = { key: string; title: string; problem: string; exercise: string; min: number; pool: (m: AnalyzedMove, a: Analyzed) => boolean; hit: (m: AnalyzedMove) => boolean };
const DETECTORS: Detector[] = [
  { key: 'tactics', title: 'Tactiques manquées', problem: 'Une prise ou un échec nettement meilleur passe inaperçu.', exercise: 'Fais 10 problèmes tactiques par jour : liste tous les échecs et prises avant de répondre.', min: 40, pool: () => true, hit: (m) => m.missedTactic },
  { key: 'hanging', title: 'Pièces laissées en prise', problem: 'Après ton coup, une de tes pièces peut être gagnée.', exercise: 'Avant de lâcher une pièce, vérifie chaque pièce attaquée et ses défenseurs.', min: 40, pool: () => true, hit: leavesPiece },
  { key: 'time', title: 'Gestion du temps', problem: 'Les erreurs arrivent quand il reste moins de 15 % du temps initial.', exercise: 'Joue avec incrément et garde un tiers de ton temps pour la fin.', min: 15, pool: (m, a) => lowClock(a, m), hit: isError },
  { key: 'development', title: 'Développement', problem: 'Aux coups 6 à 12, des imprécisions alors que des pièces mineures sont encore chez elles.', exercise: 'Sors cavaliers et fous, puis roque, avant de partir à l’attaque.', min: 20, pool: (m) => m.ply >= 11 && m.ply <= 24 && undeveloped(m) >= 2, hit: bad },
  { key: 'endgame', title: 'Erreurs de finale', problem: 'Des erreurs apparaissent avec peu de matériel.', exercise: 'Travaille les finales roi et pions, puis les finales de tours.', min: 20, pool: (m) => m.phase === 'endgame', hit: isError },
  { key: 'conversion', title: 'Conversion d’un avantage', problem: 'Des erreurs surviennent alors que tu es nettement mieux.', exercise: 'En position gagnante : échange les pièces et cherche d’abord les menaces adverses.', min: 20, pool: (m) => pov(m) >= 75, hit: isError },
  { key: 'defence', title: 'Défense', problem: 'En position inférieure, de nouvelles erreurs aggravent les choses.', exercise: 'Cherche le coup qui garde le plus de ressources : échecs, contre-attaque, simplification.', min: 20, pool: (m) => pov(m) <= 35, hit: isError },
  { key: 'pawns', title: 'Gestion des pions', problem: 'Des coups de pion imprécis, qui ne se rattrapent pas.', exercise: 'Avant de pousser un pion, repère les cases qu’il cesse de défendre.', min: 30, pool: (m) => /^[a-h]/.test(m.san), hit: bad },
];
const THRESHOLD: Record<string, number> = { tactics: 3, hanging: 3, time: 12, development: 20, endgame: 10, conversion: 8, defence: 12, pawns: 18 };

export function weaknesses(list: Analyzed[]): Weakness[] {
  const chrono = [...list].sort((a, b) => a.game.endTime - b.game.endTime);
  const half = Math.floor(chrono.length / 2);
  return DETECTORS.flatMap((d) => {
    const measure = (games: Analyzed[]) => {
      const pool = games.flatMap((a) => playerMoves(a).filter((m) => d.pool(m, a)).map((m) => ({ m, a })));
      return { pool, hits: pool.filter((x) => d.hit(x.m)) };
    };
    const { pool, hits } = measure(chrono);
    const r = rate(hits.length, pool.length);
    if (pool.length < d.min || r === null || r < THRESHOLD[d.key] || hits.length < 2) return [];
    const part = (g: Analyzed[]) => { const x = measure(g); return x.pool.length >= d.min / 2 ? rate(x.hits.length, x.pool.length) : null; };
    const examples = [...hits].reverse().slice(0, 4).map(({ m, a }) => ({ gameId: a.game.id, ply: m.ply, fen: m.fenBefore, flipped: a.game.color === 'b', label: `vs ${a.game.opponent}, coup ${Math.ceil(m.ply / 2)}` }));
    return [{ key: d.key, title: d.title, problem: d.problem, exercise: d.exercise, hits: hits.length, chances: pool.length, rate: r, examples, trend: { older: part(chrono.slice(0, half)), recent: part(chrono.slice(half)) } }];
  }).sort((a, b) => b.rate / THRESHOLD[b.key] - a.rate / THRESHOLD[a.key]);
}
