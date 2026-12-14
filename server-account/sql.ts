/** The few SQL calls the account server needs, on Cloudflare D1 in production and on SQLite (Node 22) locally and in tests. */
export interface Sql {
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
  all<T>(sql: string, ...params: unknown[]): Promise<T[]>;
  first<T>(sql: string, ...params: unknown[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
}

/** Minimal shape of the D1 binding, so that this file needs no Cloudflare types. */
export interface D1Like {
  prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<{ meta: { changes?: number } }>; all<T>(): Promise<{ results: T[] }>; first<T>(): Promise<T | null> } };
  exec(sql: string): Promise<unknown>;
}
const clean = (p: unknown[]) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));

export function d1(db: D1Like): Sql {
  return {
    run: async (sql, ...p) => ({ changes: Number((await db.prepare(sql).bind(...clean(p)).run()).meta.changes ?? 0) }),
    all: async <T,>(sql: string, ...p: unknown[]) => (await db.prepare(sql).bind(...clean(p)).all<T>()).results,
    first: async <T,>(sql: string, ...p: unknown[]) => db.prepare(sql).bind(...clean(p)).first<T>(),
    // D1's exec takes one statement per line: migrations are sent statement by statement instead
    exec: async (sql) => { for (const s of sql.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await db.prepare(s).bind().run(); },
  };
}

export async function sqlite(file: string): Promise<Sql> {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const p = (x: unknown[]) => clean(x) as (string | number | null)[];
  return {
    run: async (sql, ...x) => ({ changes: Number(db.prepare(sql).run(...p(x)).changes) }),
    all: async <T,>(sql: string, ...x: unknown[]) => db.prepare(sql).all(...p(x)).map((r) => ({ ...r })) as T[],
    first: async <T,>(sql: string, ...x: unknown[]) => { const r = db.prepare(sql).get(...p(x)); return r ? ({ ...r } as T) : null; },
    exec: async (sql) => { db.exec(sql); },
  };
}
