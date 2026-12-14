/**
 * Persistent storage for the reference sample. Same SQL on two backends:
 * - SQLite (built into Node 22): tests, and the pilot whose database is thrown away after the run;
 * - Cloudflare D1 through its HTTP API: the persistent database (free plan: 500 MB per database, 100 000 rows written a day).
 * Credentials come only from the environment (GitHub secrets), never from the repository.
 */
import { DatabaseSync } from 'node:sqlite';

export interface Usage { queries: number; rowsRead: number; rowsWritten: number; sizeBytes: number | null; }
export interface Store {
  readonly usage: Usage;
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

/** Schema versions, applied in order and recorded in ref_meta. Never edit a released step: add a new one. */
export const MIGRATIONS: string[] = [SCHEMA_V1()];
function SCHEMA_V1() { return SCHEMA; }
export const EXPECTED = { tables: ['ref_games', 'ref_sides', 'ref_players', 'ref_runs', 'ref_locks', 'ref_meta'], indexes: ['ref_games_status'] };

export async function migrate(store: Store) {
  await store.exec(`CREATE TABLE IF NOT EXISTS ref_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const [row] = await store.all<{ value: string }>(`SELECT value FROM ref_meta WHERE key = 'schema_version'`);
  let version = Number(row?.value ?? 0);
  const applied: number[] = [];
  while (version < MIGRATIONS.length) {
    await store.exec(MIGRATIONS[version]);
    version++;
    applied.push(version);
    await store.run(`INSERT INTO ref_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [String(version)]);
  }
  return { version, applied };
}

/** Tables and indexes really present, to compare with EXPECTED. */
export async function inspect(store: Store) {
  const rows = await store.all<{ type: string; name: string }>(`SELECT type, name FROM sqlite_master WHERE name LIKE 'ref_%' ORDER BY name`);
  const tables = rows.filter((r) => r.type === 'table').map((r) => r.name), indexes = rows.filter((r) => r.type === 'index').map((r) => r.name);
  return { tables, indexes, missing: [...EXPECTED.tables.filter((t) => !tables.includes(t)), ...EXPECTED.indexes.filter((i) => !indexes.includes(i))] };
}

export function sqliteStore(file: string): Store {
  const db = new DatabaseSync(file);
  const usage: Usage = { queries: 0, rowsRead: 0, rowsWritten: 0, sizeBytes: null };
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const norm = (p: unknown[]) => p.map((x) => (typeof x === 'boolean' ? Number(x) : x)) as (string | number | null)[];
  return {
    kind: 'sqlite', usage,
    exec: async (sql) => { usage.queries++; db.exec(sql); },
    run: async (sql, p = []) => { usage.queries++; const r = db.prepare(sql).run(...norm(p)); usage.rowsWritten += Number(r.changes); return { changes: Number(r.changes) }; },
    all: async <T,>(sql: string, p: unknown[] = []) => { usage.queries++; const rows = db.prepare(sql).all(...norm(p)) as T[]; usage.rowsRead += rows.length; return rows; },
    close: () => db.close(),
  };
}

export function d1Store(env: Record<string, string | undefined>, f: typeof fetch = fetch): Store {
  const account = env.CLOUDFLARE_ACCOUNT_ID, database = env.D1_DATABASE_ID, token = env.CLOUDFLARE_API_TOKEN;
  if (!account || !database || !token) throw new Error('D1 storage needs CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID and CLOUDFLARE_API_TOKEN as GitHub secrets.');
  const usage: Usage = { queries: 0, rowsRead: 0, rowsWritten: 0, sizeBytes: null };
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`;
  const query = async (sql: string, params: unknown[] = []) => {
    for (let attempt = 0; ; attempt++) {
      const res = await f(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, params }) });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; errors?: { message: string }[]; result?: { results?: unknown[]; meta?: { changes?: number; rows_read?: number; rows_written?: number; size_after?: number } }[] };
      if (res.ok && body.success) {
        usage.queries++;
        for (const r of body.result ?? []) { usage.rowsRead += r.meta?.rows_read ?? 0; usage.rowsWritten += r.meta?.rows_written ?? 0; if (r.meta?.size_after) usage.sizeBytes = r.meta.size_after; }
        return body.result ?? [];
      }
      if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt)); continue; }
      // the message never carries the token: it is only in the request header
      throw new Error(`D1 HTTP ${res.status}: ${body.errors?.map((e) => e.message).join('; ') ?? 'unknown error'}`);
    }
  };
  return {
    kind: 'd1', usage,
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
/** Waits for the lock (a previous run killed without releasing it keeps it at most one TTL). */
export async function acquireWaiting(store: Store, owner: string, ttl: number, waitMs: number, log: (m: string) => void, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))) {
  const end = Date.now() + waitMs;
  for (;;) {
    if (await acquire(store, owner, ttl)) return true;
    if (Date.now() > end) return false;
    log('Verrou tenu par une autre exécution : nouvelle tentative dans 30 s.');
    await sleep(30000);
  }
}
export const release = (store: Store, owner: string) => store.run(`DELETE FROM ref_locks WHERE name = 'pipeline' AND owner = ?`, [owner]);
