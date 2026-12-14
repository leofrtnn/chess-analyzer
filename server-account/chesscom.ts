/**
 * Chess.com published-data API, as the account server uses it: one request at a time, a pause between requests,
 * a User-Agent with a contact, conditional requests (ETag) so that unchanged months cost almost nothing,
 * and a request budget per run (a Worker invocation has a limited number of outgoing requests).
 */
export const USER_AGENT = 'NeuilleChess-accounts/1.0 (+https://github.com/leofrtnn/chess-analyzer ; contact: issues on this repository)';
const BASE = 'https://api.chess.com/pub/';

export type Fetched<T> = { status: 200; json: T; etag: string | null } | { status: 304 } | { status: 404 };
export class ApiError extends Error {
  constructor(message: string, readonly kind: 'rate' | 'server' | 'network' | 'invalid') { super(message); }
}
export class BudgetExhausted extends Error { constructor() { super('Budget de requêtes atteint : la suite au prochain passage.'); } }

export interface ChessComOptions { fetch?: typeof fetch; minIntervalMs?: number; budget?: number; now?: () => number; sleep?: (ms: number) => Promise<void>; }
export class ChessCom {
  requests = 0;
  private last = -Infinity;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly f: typeof fetch; private readonly gap: number; private readonly budget: number; private readonly now: () => number; private readonly sleep: (ms: number) => Promise<void>;
  constructor(o: ChessComOptions = {}) {
    this.f = o.fetch ?? fetch; this.gap = o.minIntervalMs ?? 1000; this.budget = o.budget ?? Infinity;
    this.now = o.now ?? Date.now; this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }
  get<T>(path: string, etag?: string | null): Promise<Fetched<T>> {
    const run = this.chain.then(() => this.send<T>(path, etag));
    this.chain = run.catch(() => undefined);
    return run;
  }
  private async send<T>(path: string, etag?: string | null): Promise<Fetched<T>> {
    if (this.requests >= this.budget) throw new BudgetExhausted();
    const wait = this.last + this.gap - this.now();
    if (wait > 0) await this.sleep(wait);
    this.last = this.now();
    this.requests++;
    let res: Response;
    try {
      res = await this.f(BASE + path, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(etag ? { 'If-None-Match': etag } : {}) } });
    } catch { throw new ApiError('Chess.com ne répond pas (réseau).', 'network'); }
    if (res.status === 304) return { status: 304 };
    if (res.status === 404 || res.status === 410) return { status: 404 };
    if (res.status === 429) throw new ApiError('Chess.com limite les requêtes (429) : nouvel essai plus tard.', 'rate');
    if (!res.ok) throw new ApiError(`Chess.com indisponible (HTTP ${res.status}).`, 'server');
    let json: T;
    try { json = (await res.json()) as T; } catch { throw new ApiError('Réponse illisible de Chess.com.', 'invalid'); }
    return { status: 200, json, etag: res.headers.get('etag') };
  }
}

/** Chess.com usernames: 3 to 25 letters, digits, underscores or hyphens. Anything else is refused before any request. */
export const USERNAME = /^[a-z0-9][a-z0-9_-]{2,24}$/;
export const normalize = (u: unknown) => (typeof u === 'string' ? u.trim().toLowerCase() : '');

export interface PublicProfile { username?: string; name?: string; location?: string; avatar?: string; url?: string; status?: string; }
export interface RawArchiveGame { url: string; end_time: number; pgn?: string; time_class?: string; time_control?: string; rated?: boolean; rules?: string; white?: { username?: string; rating?: number; result?: string }; black?: { username?: string; rating?: number; result?: string }; accuracies?: unknown; eco?: string; initial_setup?: string; fen?: string; }
