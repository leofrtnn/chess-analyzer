/**
 * A game from its web address. Lichess exports any public game by id. Chess.com has no such endpoint in its public API,
 * so the game is looked up in the monthly archives of one of its two players.
 */
import { get, openingName, toGame, type Game, type RawGame } from '../api/chesscom';
import { headersOf, readPgnText } from './pgnfile';
import { toImportedGame } from './import';

export type GameLink = { site: 'lichess'; id: string; url: string } | { site: 'chess.com'; kind?: 'live' | 'daily'; id: string; url: string };
export class LinkError extends Error {}
/** Chess.com: the address alone is not enough, a player's name is needed. */
export class NeedPlayer extends LinkError {}

const RESERVED = new Set(['training', 'analysis', 'practice', 'learning', 'simuls', 'tournament', 'streamer', 'broadcast', 'features', 'patronage', 'insights', 'timeline', 'opening', 'editor', 'paste', 'player', 'study', 'coordinate']);

export function parseLink(text: string): GameLink {
  const raw = text.trim().replace(/^<|>$/g, '');
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new LinkError('Ce n’est pas un lien. Colle l’adresse complète d’une partie.'); }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, ''), path = url.pathname.replace(/\/+$/, '');
  if (host === 'lichess.org') {
    const id = path.match(/^\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(?:white|black))?$/)?.[1];
    if (!id || RESERVED.has(id.toLowerCase())) throw new LinkError('Ce lien Lichess ne mène pas à une partie (les études, exercices et profils ne sont pas pris en charge).');
    return { site: 'lichess', id, url: `https://lichess.org/${id}` };
  }
  if (host === 'chess.com') {
    const m = path.match(/^(?:\/[a-z]{2}(?:-[A-Z]{2})?)?(?:\/analysis)?(?:\/game\/(live|daily)|\/(live|daily)\/game|\/game)\/(\d+)(?:\/(?:analysis|review))?$/);
    if (!m) throw new LinkError('Ce lien Chess.com ne mène pas à une partie. Ouvre la partie puis copie son adresse (chess.com/game/…).');
    const kind = (m[1] ?? m[2]) as 'live' | 'daily' | undefined;
    return { site: 'chess.com', kind, id: m[3], url: `https://www.chess.com/game/${kind ?? 'live'}/${m[3]}` };
  }
  if (host === 'link.chess.com') throw new LinkError('Ce lien raccourci ne peut pas être lu. Ouvre-le, puis copie l’adresse de la partie (chess.com/game/…).');
  throw new LinkError('Seuls les liens Chess.com et Lichess sont pris en charge. Pour un autre site, colle le PGN.');
}

export interface Side { name: string; rating: number; }
export interface Found {
  site: 'lichess' | 'chess.com'; url: string; pgn: string; white: Side; black: Side; result: string;
  endTime: number; timeClass: string; timeControl: string; opening: string; moves: number; raw?: RawGame;
}

function describe(pgn: string, site: Found['site'], url: string, raw?: RawGame): Found {
  const report = readPgnText(pgn), imp = report.games[0];
  if (!imp) throw new LinkError(report.errors[0]?.message ?? 'Cette partie ne contient aucun coup.');
  const h = imp.headers, game = toImportedGame(imp, h.White ?? '');
  return {
    site, url, pgn: imp.pgn, raw,
    white: { name: raw?.white.username ?? h.White ?? 'Blancs', rating: raw?.white.rating ?? (Number(h.WhiteElo) || 0) },
    black: { name: raw?.black.username ?? h.Black ?? 'Noirs', rating: raw?.black.rating ?? (Number(h.BlackElo) || 0) },
    result: h.Result ?? '*', endTime: raw?.end_time ?? game.endTime, timeClass: raw?.time_class ?? game.timeClass, timeControl: raw?.time_control ?? game.timeControl,
    opening: raw ? openingName(raw.eco, raw.pgn) : game.opening, moves: Math.ceil(imp.parsed.moves.length / 2),
  };
}

/** The game as it is stored. `side` is the colour you played, or null when the game is not yours. */
export function asGame(found: Found, side: 'w' | 'b' | null): Game {
  const name = (side === 'b' ? found.black : found.white).name;
  if (found.raw) {
    const game = toGame(found.raw, name);
    if (game) return { ...game, source: 'chess.com', ...(side === null && { neutral: true }) };
  }
  const imp = readPgnText(found.pgn).games[0];
  return { ...toImportedGame(imp, name), url: found.url, source: found.site === 'lichess' ? 'lichess' : 'pgn', ...(side === null && { neutral: true }) };
}

export async function findLichess(link: GameLink, fetcher: typeof fetch = fetch): Promise<Found> {
  let res: Response;
  try { res = await fetcher(`https://lichess.org/game/export/${link.id}?clocks=true&opening=true&evals=false`); }
  catch { throw new LinkError('Impossible de joindre Lichess. Vérifie ta connexion puis réessaie.'); }
  if (res.status === 404 || res.status === 401 || res.status === 403) throw new LinkError('Lichess ne donne pas cette partie : elle n’existe pas, ou elle est privée.');
  if (res.status === 429) throw new LinkError('Lichess limite les requêtes. Attends une minute puis réessaie.');
  if (!res.ok) throw new LinkError(`Lichess a répondu par une erreur (HTTP ${res.status}).`);
  const pgn = await res.text();
  if (headersOf(pgn).Result === '*') throw new LinkError('Cette partie est encore en cours. Reviens quand elle sera terminée.');
  return describe(pgn, 'lichess', link.url);
}

type Getter = <T>(path: string) => Promise<T>;
/** Searches the players' archives, newest month first. */
export async function findChessCom(link: GameLink & { site: 'chess.com' }, players: string[], onProgress?: (text: string) => void, signal?: AbortSignal, getter: Getter = get): Promise<Found> {
  const names = [...new Set(players.map((p) => p.trim().toLowerCase()).filter(Boolean))];
  if (!names.length) throw new NeedPlayer('Chess.com ne permet pas de lire une partie avec son seul lien : indique le pseudo d’un des deux joueurs.');
  const target = BigInt(link.id), seen: string[] = [];
  for (const name of names) {
    let archives: string[];
    try { archives = (await getter<{ archives: string[] }>(`/player/${encodeURIComponent(name)}/games/archives`)).archives; }
    catch (e) { seen.push((e as Error).message); continue; }
    for (const month of [...archives].reverse()) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      onProgress?.(`Je cherche dans les parties de ${name} (${month.split('/').slice(-2).reverse().join('/')})…`);
      const { games } = await getter<{ games: RawGame[] }>(month);
      const same = games.filter((g) => g.url.endsWith(`/${link.id}`) && (!link.kind || g.url.includes(`/${link.kind}/`)));
      if (same[0]) {
        if (same[0].rules !== 'chess' || !same[0].pgn) throw new LinkError('Cette partie est une variante des échecs, qui n’est pas prise en charge.');
        return describe(same[0].pgn, 'chess.com', same[0].url, same[0]);
      }
      // ids grow with time: a whole month older than the wanted game means it is not further back
      const ids = games.filter((g) => !link.kind || g.url.includes(`/${link.kind}/`)).map((g) => BigInt(g.url.split('/').pop()!));
      if (ids.length && ids.every((i) => i < target)) break;
    }
  }
  throw new NeedPlayer(seen.length === names.length ? seen[0]
    : `Partie introuvable dans les parties publiques de ${names.join(', ')}. Vérifie le pseudo d’un des deux joueurs ; une partie privée ou très récente peut aussi manquer.`);
}
