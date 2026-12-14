/**
 * Cloudflare Worker of the account server: the HTTP API, and a scheduled pass that keeps linked profiles up to date
 * while nobody has the site open. D1 is bound as `DB` (see wrangler.toml).
 */
import { ChessCom } from './chesscom';
import { handle } from './http';
import { migrate } from './migrations';
import { AccountService } from './service';
import { d1, type D1Like } from './sql';

export interface Env { DB: D1Like; ALLOWED_ORIGINS?: string; }
let migrated: Promise<number> | null = null;
const service = (env: Env) => {
  const db = d1(env.DB);
  migrated ??= migrate(db);
  return { db, svc: new AccountService({ db, chess: (budget) => new ChessCom({ budget, minIntervalMs: 300 }) }) };
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { svc } = service(env);
    await migrated;
    return handle(request, svc, { origins: (env.ALLOWED_ORIGINS ?? 'https://neuillechess.com').split(',').map((s) => s.trim()), ip: request.headers.get('cf-connecting-ip') ?? 'unknown' });
  },
  /** Every 30 minutes: up to 3 profiles not synchronised for an hour, 12 Chess.com requests each at most. */
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const { svc } = service(env);
    await migrated;
    await svc.cleanup();
    await svc.syncDue(3);
  },
};
