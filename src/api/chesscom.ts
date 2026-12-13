/** Chess.com Published-Data API. Requests are serialised: parallel calls can trigger HTTP 429. */
const BASE = 'https://api.chess.com/pub';

export interface Profile { username: string; avatar?: string; url: string; title?: string; joined?: number; name?: string; country?: string; location?: string; followers?: number; status?: string; league?: string; last_online?: number; is_streamer?: boolean; }
export interface Rating { last?: { rating: number }; best?: { rating: number }; record?: { win: number; loss: number; draw: number }; }
export type Stats = Record<string, Rating | undefined>;
export interface RawPlayer { username: string; rating: number; result: string; }
export interface RawGame { url: string; pgn?: string; time_control: string; time_class: string; end_time: number; rated: boolean; rules: string; eco?: string; white: RawPlayer; black: RawPlayer; accuracies?: { white: number; black: number }; }

export interface Game {
  id: string; url: string; pgn: string; timeControl: string; timeClass: string; endTime: number; rated: boolean;
  color: 'w' | 'b'; opponent: string; opponentRating: number; rating: number; ratingBefore?: number;
  result: 'win' | 'loss' | 'draw'; termination: string; opening: string; officialAccuracy?: number;
  /** 'pgn' for games imported by hand. An unfinished game has no result and is left out of win rates. */
  source?: 'chess.com' | 'pgn' | 'lichess'; unfinished?: boolean;
  /** A game you did not play, imported to look at it. */
  neutral?: boolean;
}

export class ApiError extends Error {}

let queue: Promise<unknown> = Promise.resolve();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function get<T>(path: string): Promise<T> {
  const run = async (): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try { res = await fetch(path.startsWith('http') ? path : BASE + path); }
      catch { throw new ApiError('Impossible de joindre Chess.com. Vérifie ta connexion puis réessaie.'); }
      if (res.ok) return res.json() as Promise<T>;
      if (res.status === 429 && attempt < 3) { await sleep(1500 * (attempt + 1)); continue; }
      if (res.status === 404) throw new ApiError('Ce pseudo est introuvable sur Chess.com. Vérifie l’orthographe.');
      if (res.status === 410) throw new ApiError('Ces données ne sont plus disponibles sur Chess.com.');
      if (res.status === 429) throw new ApiError('Chess.com limite les requêtes. Attends une minute puis réessaie.');
      throw new ApiError(`Chess.com a répondu par une erreur (HTTP ${res.status}).`);
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

const user = (u: string) => `/player/${encodeURIComponent(u.trim().toLowerCase())}`;
export const fetchProfile = (u: string) => get<Profile>(user(u));
export const fetchStats = (u: string) => get<Stats>(`${user(u)}/stats`);
const countries = new Map<string, Promise<{ name: string }>>();
export const fetchCountry = (url: string) => { let c = countries.get(url); if (!c) countries.set(url, (c = get<{ name: string }>(url))); return c; };
/** Monthly archive URLs, most recent first. */
export const fetchArchives = async (u: string) => (await get<{ archives: string[] }>(`${user(u)}/games/archives`)).archives.reverse();

const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

export function openingName(eco?: string, pgn = ''): string {
  const url = eco || pgn.match(/\[ECOUrl "([^"]+)"\]/)?.[1];
  if (!url) return 'Ouverture inconnue';
  return decodeURIComponent(url.split('/').pop() || '').replace(/-/g, ' ').replace(/\s\d+\..*$/, '').replace(/\s?\.\.\..*$/, '');
}
/** Family name, used to group variations together. */
export const ecoCode = (pgn: string) => pgn.match(/\[ECO "([A-E]\d\d)"\]/)?.[1] ?? '';
export const openingFamily = (name: string) =>
  name.match(/^.*?(Defense|Game|Opening|Gambit|Attack|System)\b/)?.[0] ?? name.split(' ').slice(0, 3).join(' ');

export function toGame(raw: RawGame, username: string): Game | null {
  if (raw.rules !== 'chess' || !raw.pgn) return null;
  const color = raw.white.username.toLowerCase() === username.toLowerCase() ? 'w' : 'b';
  const me = color === 'w' ? raw.white : raw.black, opp = color === 'w' ? raw.black : raw.white;
  const result = me.result === 'win' ? 'win' : DRAWS.includes(me.result) ? 'draw' : 'loss';
  return {
    id: raw.url, url: raw.url, pgn: raw.pgn, timeControl: raw.time_control, timeClass: raw.time_class, endTime: raw.end_time, rated: raw.rated,
    color, opponent: opp.username, opponentRating: opp.rating, rating: me.rating, result,
    termination: me.result === 'win' ? opp.result : me.result, opening: openingName(raw.eco, raw.pgn),
    officialAccuracy: raw.accuracies?.[color === 'w' ? 'white' : 'black'],
  };
}

/** The API gives post-game ratings: "before" is the rating after the previous rated game of the same time class. */
export function withRatingBefore(games: Game[]): Game[] {
  const last: Record<string, number> = {};
  return [...games].sort((a, b) => a.endTime - b.endTime)
    .map((g) => {
      if (!g.rated) return g;
      const out = { ...g, ratingBefore: last[g.timeClass] };
      last[g.timeClass] = g.rating;
      return out;
    }).reverse();
}

export async function fetchMonth(url: string, username: string): Promise<Game[]> {
  const data = await get<{ games: RawGame[] }>(url);
  // computed inside one month only, so that a month that was never loaded cannot produce a wrong value
  return withRatingBefore(data.games.map((g) => toGame(g, username)).filter((g): g is Game => !!g));
}
