/**
 * A polite client for the Chess.com published-data API: one request at a time, a pause between requests,
 * a recognisable User-Agent with a contact, and backing off on 429 and server errors (honouring Retry-After).
 * Only public, read-only endpoints are used.
 */
export interface ClientOptions {
  fetch?: typeof fetch; minIntervalMs?: number; maxRetries?: number; userAgent: string;
  sleep?: (ms: number) => Promise<void>; now?: () => number; log?: (msg: string) => void;
}
export class RateLimitedClient {
  requests = 0; retries = 0; throttled = 0;
  private last = -Infinity;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly o: Required<Omit<ClientOptions, 'log'>> & { log: (m: string) => void };
  constructor(o: ClientOptions) {
    if (!/contact|@|https?:\/\//i.test(o.userAgent)) throw new Error('User-Agent must contain a contact (Chess.com asks for it).');
    this.o = { fetch: globalThis.fetch, minIntervalMs: 1000, maxRetries: 4, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Date.now(), log: () => {}, ...o };
  }
  /** JSON of a public endpoint; null on 404 or 410 (closed or unknown account). Requests never overlap. */
  get<T>(url: string): Promise<T | null> {
    const run = this.queue.then(() => this.send<T>(url));
    this.queue = run.catch(() => undefined);
    return run;
  }
  private async send<T>(url: string): Promise<T | null> {
    if (!url.startsWith('https://api.chess.com/pub/')) throw new Error(`Refusing a non-public endpoint: ${url}`);
    for (let attempt = 0; ; attempt++) {
      const wait = this.last + this.o.minIntervalMs - this.o.now();
      if (wait > 0) await this.o.sleep(wait);
      this.last = this.o.now();
      this.requests++;
      let res: Response;
      try { res = await this.o.fetch(url, { headers: { 'User-Agent': this.o.userAgent, Accept: 'application/json' } }); }
      catch (e) { if (attempt >= this.o.maxRetries) throw e; this.retries++; await this.o.sleep(2000 * 2 ** attempt); continue; }
      if (res.status === 404 || res.status === 410) return null;
      if (res.ok) return (await res.json()) as T;
      if ((res.status === 429 || res.status >= 500) && attempt < this.o.maxRetries) {
        if (res.status === 429) this.throttled++;
        this.retries++;
        const after = Number(res.headers.get('retry-after'));
        const ms = Number.isFinite(after) && after > 0 ? after * 1000 : 5000 * 2 ** attempt;
        this.o.log(`HTTP ${res.status} on ${url.replace(/\/player\/[^/]+/, '/player/…')}, waiting ${Math.round(ms / 1000)} s`);
        await this.o.sleep(ms);
        continue;
      }
      throw new Error(`HTTP ${res.status} for ${url.replace(/\/player\/[^/]+/, '/player/…')}`);
    }
  }
}
