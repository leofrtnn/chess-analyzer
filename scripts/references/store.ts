/**
 * Persistent storage for the reference sample. Same SQL on two backends:
 * - SQLite (built into Node 22): tests, and the pilot whose database is thrown away after the run;
 * - Cloudflare D1 through its HTTP API: the persistent database (free plan: 500 MB per database, 100 000 rows written a day).
 * Credentials come only from the environment (GitHub secrets), never from the repository.
 */
import { DatabaseSync } from 'node:sqlite';

export interface Store {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): void;
  readonly kind: 'sqlite' | 'd1';
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS ref_games (
  fp TEXT PRIMARY KEY, source TEXT NOT NULL, played_at INTEGER NOT NULL, cadence TEXT NOT NULL, time_control TEXT NOT NULL,
  white TEXT NOT NULL, black TEXT NOT NULL, white_elo INTEGER NOT NULL, black_elo INTEGER NOT NULL, result TEXT NOT NULL,
  moves TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, error TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0, added_at INTEGER NOT NULL, run TEXT);
CREATE INDEX IF NOT EXISTS ref_games_status ON ref_games(status, added_at);
CREATE TABLE IF NOT EXISTS ref_sides (fp TEXT NOT NULL, color TEXT NOT NULL, json TEXT NOT NULL, engine TEXT NOT NULL, depth INTEGER NOT NULL, method INTEGER NOT NULL, PRIMARY KEY (fp, color));
CREATE TABLE IF NOT EXISTS ref_players (player TEXT PRIMARY KEY, sampled_at INTEGER NOT NULL, outcome TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ref_runs (id TEXT PRIMARY KEY, started INTEGER NOT NULL, finished INTEGER, mode TEXT NOT NULL, summary TEXT);
CREATE TABLE IF NOT EXISTS ref_locks (name TEXT PRIMARY KEY, owner TEXT NOT NULL, until INTEGER NOT NULL);`;

export function sqliteStore(file: string): Store {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const norm = (p: unknown[]) => p.map((x) => (typeof x === 'boolean' ? Number(x) : x)) as (string | number | null)[];
  return {
    kind: 'sqlite',
    exec: async (sql) => { db.exec(sql); },
    run: async (sql, p = []) => { const r = db.prepare(sql).run(...norm(p)); return { changes: Number(r.changes) }; },
    all: async <T,>(sql: string, p: unknown[] = []) => db.prepare(sql).all(...norm(p)) as T[],
    close: () => db.close(),
  };
}

export function d1Store(env: Record<string, string | undefined>, f: typeof fetch = fetch): Store {
  const account = env.CLOUDFLARE_ACCOUNT_ID, database = env.D1_DATABASE_ID, token = env.CLOUDFLARE_API_TOKEN;
  if (!account || !database || !token) throw new Error('D1 storage needs CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID and CLOUDFLARE_API_TOKEN as GitHub secrets.');
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`;
  const query = async (sql: string, params: unknown[] = []) => {
    for (let attempt = 0; ; attempt++) {
      const res = await f(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, params }) });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; errors?: { message: string }[]; result?: { results?: unknown[]; meta?: { changes?: number } }[] };
      if (res.ok && body.success) return body.result ?? [];
      if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt)); continue; }
      // the message never carries the token: it is only in the request header
      throw new Error(`D1 HTTP ${res.status}: ${body.errors?.map((e) => e.message).join('; ') ?? 'unknown error'}`);
    }
  };
  return {
    kind: 'd1',
    exec: async (sql) => { await query(sql); },
    run: async (sql, p) => ({ changes: Number((await query(sql, p)).at(-1)?.meta?.changes ?? 0) }),
    all: async <T,>(sql: string, p?: unknown[]) => ((await query(sql, p)).at(-1)?.results ?? []) as T[],
    close: () => {},
  };
}

/**
 * A lease, so that two runs never work at the same time (GitHub's concurrency group is the first guard, this is the second).
 * An expired lease (a run that died) can be taken over.
 */
export async function acquire(store: Store, owner: string, ms: number, now = Date.now()) {
  await store.run(`INSERT INTO ref_locks (name, owner, until) VALUES ('pipeline', ?, ?)
    ON CONFLICT(name) DO UPDATE SET owner = excluded.owner, until = excluded.until WHERE ref_locks.until < ? OR ref_locks.owner = excluded.owner`, [owner, now + ms, now]);
  const [row] = await store.all<{ owner: string }>(`SELECT owner FROM ref_locks WHERE name = 'pipeline'`);
  return row?.owner === owner;
}
export const release = (store: Store, owner: string) => store.run(`DELETE FROM ref_locks WHERE name = 'pipeline' AND owner = ?`, [owner]);
