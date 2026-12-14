/**
 * Account server schema. Each step is applied once, in order, and recorded in `meta`.
 * Never edit a released step: add a new one.
 */
import type { Sql } from './sql';

export const MIGRATIONS: string[] = [
  `CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_used INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
CREATE TABLE IF NOT EXISTS links (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, username TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0, method TEXT, verified_at INTEGER, created_at INTEGER NOT NULL, PRIMARY KEY (account_id, username));
CREATE INDEX IF NOT EXISTS links_username ON links(username);
CREATE TABLE IF NOT EXISTS challenges (id TEXT PRIMARY KEY, purpose TEXT NOT NULL, account_id TEXT, username TEXT NOT NULL, code_hash TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending');
CREATE INDEX IF NOT EXISTS challenges_username ON challenges(username);
CREATE TABLE IF NOT EXISTS transfer_codes (code_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS profiles (username TEXT PRIMARY KEY, display TEXT, avatar TEXT, archives_etag TEXT, archives TEXT, stats TEXT, status TEXT NOT NULL DEFAULT 'idle', lease_until INTEGER NOT NULL DEFAULT 0, last_sync_at INTEGER, last_success_at INTEGER, error TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS months (username TEXT NOT NULL, month TEXT NOT NULL, etag TEXT, complete INTEGER NOT NULL DEFAULT 0, fetched_at INTEGER NOT NULL, games INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (username, month));
CREATE TABLE IF NOT EXISTS games (seq INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, game_id TEXT NOT NULL, end_time INTEGER NOT NULL, raw TEXT NOT NULL, added_at INTEGER NOT NULL, UNIQUE (username, game_id));
CREATE TABLE IF NOT EXISTS sync_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, trigger TEXT NOT NULL, started INTEGER NOT NULL, finished INTEGER, status TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 0, new_games INTEGER NOT NULL DEFAULT 0, error TEXT);
CREATE INDEX IF NOT EXISTS sync_runs_username ON sync_runs(username, started);
CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)`,
];

export async function migrate(db: Sql) {
  await db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const row = await db.first<{ value: string }>(`SELECT value FROM meta WHERE key = 'schema_version'`);
  let version = Number(row?.value ?? 0);
  while (version < MIGRATIONS.length) {
    await db.exec(MIGRATIONS[version]);
    version++;
    await db.run(`INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, String(version));
  }
  return version;
}
