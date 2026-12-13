import { openingName, type Game } from '../api/chesscom';
import type { ImportedPgn } from './pgnfile';

/** Profile that holds hand-imported games not tied to a Chess.com account. */
export const LOCAL_OWNER = '@imports';

const timeClass = (tc: string) => {
  const [base, inc = 0] = tc.split('+').map(Number);
  if (tc.includes('/')) return 'daily';
  if (!base) return 'other';
  const total = base + 40 * inc;
  return total < 180 ? 'bullet' : total < 600 ? 'blitz' : 'rapid';
};

export function toImportedGame(imp: ImportedPgn, me: string): Game {
  const h = imp.headers, is = (n?: string) => !!me && n?.trim().toLowerCase() === me.trim().toLowerCase();
  const color = is(h.Black) ? 'b' : 'w', mine = color === 'w' ? 'White' : 'Black', theirs = color === 'w' ? 'Black' : 'White';
  const result = h.Result === '1/2-1/2' || imp.unfinished ? 'draw' : (h.Result === '1-0') === (color === 'w') ? 'win' : 'loss';
  const stamp = Date.parse(`${(h.UTCDate ?? h.Date ?? '').replace(/\./g, '-')}T${h.UTCTime ?? '12:00:00'}Z`);
  const name = openingName(h.ECOUrl, imp.pgn);
  return {
    id: imp.fp, url: h.Link ?? '', pgn: imp.pgn, timeControl: h.TimeControl ?? '', timeClass: timeClass(h.TimeControl ?? ''),
    endTime: Math.floor((Number.isNaN(stamp) ? Date.now() : stamp) / 1000), rated: false, color,
    opponent: h[theirs] ?? (color === 'w' ? 'Noirs' : 'Blancs'), opponentRating: Number(h[`${theirs}Elo`]) || 0, rating: Number(h[`${mine}Elo`]) || 0,
    result, termination: h.Termination ?? '', opening: h.Opening ?? (name === 'Ouverture inconnue' && h.ECO ? h.ECO : name), source: 'pgn', unfinished: imp.unfinished,
  };
}
