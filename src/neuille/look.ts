/** Reads a position: material, pieces that can be won, king, pawns, development. Only what the board shows. */
import { VALUE, attackers, colorOf, exchangeGain, parseFen, squareName, typeOf, type Color, type Position } from '../chess/chess';
import { PIECE_FR } from '../analysis/explain';

export const name = (c: Color) => (c === 'w' ? 'les Blancs' : 'les Noirs');
export const flip = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const squares = (p: Position, c: Color, types: string) => p.board.flatMap((x, i) => (x && colorOf(x) === c && types.includes(typeOf(x)) ? [i] : []));

export function material(p: Position) {
  const count = (c: Color) => squares(p, c, 'pnbrq').reduce((a, i) => a + VALUE[typeOf(p.board[i])], 0);
  const list = (c: Color) => (['q', 'r', 'b', 'n', 'p'] as const).map((t) => [squares(p, c, t).length, t] as const).filter(([n]) => n).map(([n, t]) => `${n} ${PIECE_FR[t]}${n > 1 && t !== 'p' ? 's' : n > 1 ? 's' : ''}`).join(', ');
  return { w: count('w'), b: count('b'), list };
}

/** Pieces of colour `c` that the other side would win material by taking. */
export function loose(p: Position, c: Color) {
  const taker = { ...p, turn: flip(c), ep: -1 };
  return squares(p, c, 'pnbrq')
    .map((i) => ({ square: i, type: typeOf(p.board[i]), gain: exchangeGain(taker, i) }))
    .filter((x) => x.gain > 0)
    .sort((a, b) => b.gain - a.gain);
}

export function king(p: Position, c: Color) {
  const k = p.board.indexOf(c === 'w' ? 'K' : 'k'), file = k % 8, rank = k >> 3, home = c === 'w' ? 7 : 0, ahead = c === 'w' ? -1 : 1;
  const files = [file - 1, file, file + 1].filter((f) => f >= 0 && f < 8);
  const pawn = c === 'w' ? 'P' : 'p';
  const shield = files.filter((f) => [1, 2].some((d) => p.board[(rank + d * ahead) * 8 + f] === pawn)).length;
  const open = files.filter((f) => !p.board.some((x, i) => i % 8 === f && x === pawn));
  const around = files.flatMap((f) => [-1, 0, 1].map((d) => [rank + d, f])).filter(([r]) => r >= 0 && r < 8);
  const pressure = new Set(around.flatMap(([r, f]) => attackers(p.board, r * 8 + f, flip(c)))).size;
  return { square: k, castled: rank === home && (file >= 6 || file <= 2), canCastle: (c === 'w' ? /[KQ]/ : /[kq]/).test(p.castling), shield, open, pressure };
}

export function pawns(p: Position, c: Color) {
  const own = squares(p, c, 'p'), enemy = squares(p, flip(c), 'p');
  const files = own.map((i) => i % 8);
  const isolated = own.filter((i) => !files.includes((i % 8) - 1) && !files.includes((i % 8) + 1));
  const doubled = [...new Set(files.filter((f, k) => files.indexOf(f) !== k))];
  const passed = own.filter((i) => !enemy.some((e) => Math.abs((e % 8) - (i % 8)) <= 1 && (c === 'w' ? e >> 3 < i >> 3 : e >> 3 > i >> 3)));
  return { isolated: isolated.map(squareName), doubled: doubled.map((f) => 'abcdefgh'[f]), passed: passed.map(squareName) };
}

export function development(p: Position, c: Color) {
  const home = c === 'w' ? 7 : 0;
  return [1, 2, 5, 6].filter((f) => { const x = p.board[home * 8 + f]; return x && colorOf(x) === c && 'nb'.includes(typeOf(x)); }).map((f) => `${PIECE_FR[typeOf(p.board[home * 8 + f])]} ${'abcdefgh'[f]}${8 - home}`);
}

/** Open files a rook of `c` could take. */
export const openFiles = (p: Position) => [...'abcdefgh'].filter((_, f) => !p.board.some((x, i) => i % 8 === f && x && typeOf(x) === 'p'));

/** A short plan for the side `c`, most urgent first. */
export function plan(fen: string, c: Color): string[] {
  const p = parseFen(fen), out: string[] = [];
  const mine = loose(p, c)[0], theirs = loose(p, flip(c))[0];
  if (mine && mine.type !== 'p') out.push(`Mets à l’abri ou défends ton ${PIECE_FR[mine.type]} en ${squareName(mine.square)}.`);
  if (theirs && theirs.type !== 'p') out.push(`Regarde la prise en ${squareName(theirs.square)} : le ${PIECE_FR[theirs.type]} adverse semble mal défendu.`);
  const endgame = material(p).w + material(p).b <= 26, k = king(p, c);
  const idle = development(p, c);
  if (!endgame && idle.length) out.push(`Sors tes pièces encore à la maison : ${idle.join(', ')}.`);
  if (!endgame && !k.castled && k.canCastle) out.push('Mets ton roi à l’abri en roquant.');
  if (endgame) out.push('En finale, rapproche ton roi du centre.');
  const passed = pawns(p, c).passed;
  if (passed.length) out.push(`Pousse ton pion passé (${passed.join(', ')}) quand c’est sûr.`);
  const enemy = pawns(p, flip(c));
  if (enemy.isolated.length) out.push(`Vise le pion isolé en ${enemy.isolated[0]}.`);
  const files = openFiles(p);
  if (files.length && squares(p, c, 'r').length) out.push(`Place une tour sur la colonne ouverte ${files[0]}.`);
  if (!out.length) out.push('Améliore ta pièce la moins active, puis cherche une cible.');
  return out.slice(0, 3);
}
