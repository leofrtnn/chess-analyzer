/** The positions behind a count of moves, newest games first. */
import type { AnalyzedMove } from '../analysis/analyze';
import { frSan } from '../analysis/explain';
import type { Spot } from '../explore';
import { playerMoves, type Analyzed } from './stats';

export const spots = (analyzed: Analyzed[], keep: (m: AnalyzedMove) => boolean): Spot[] =>
  [...analyzed].sort((a, b) => b.game.endTime - a.game.endTime).flatMap((a) => playerMoves(a).filter(keep)
    .map((m) => ({ gameId: a.game.id, ply: m.ply, label: `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${frSan(m.san)} · contre ${a.game.opponent}` })));
