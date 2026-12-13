export interface Statement { bind(...v: unknown[]): Statement; first<T>(): Promise<T | null>; run(): Promise<unknown>; all<T>(): Promise<{ results: T[] }>; }
export interface SyncEnv { DB: { prepare(sql: string): Statement }; }

const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

const SYNC = 'CREATE TABLE IF NOT EXISTS sync (id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL)';
/** Settings and conversations for one personal code. Only the code's hash is stored. */
export async function sync(body: { code?: unknown; data?: unknown }, env: SyncEnv): Promise<[number, unknown]> {
  if (typeof body.code !== 'string' || !/^[A-Z0-9]{20}$/.test(body.code)) return [400, { error: 'code invalide' }];
  await env.DB.prepare(SYNC).run();
  const id = await sha(body.code);
  if (body.data !== undefined) {
    const json = JSON.stringify(body.data);
    if (json.length > 500_000) return [413, { error: 'trop de conversations à synchroniser' }];
    await env.DB.prepare('INSERT INTO sync VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').bind(id, json, Date.now()).run();
    return [200, { ok: true }];
  }
  const row = await env.DB.prepare('SELECT json FROM sync WHERE id = ?').bind(id).first<{ json: string }>();
  return [200, { data: row ? JSON.parse(row.json) : null }];
}
