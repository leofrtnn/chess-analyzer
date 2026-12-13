/** The Worker running on Node, with D1 stood in by node:sqlite. */
import { DatabaseSync } from 'node:sqlite';
import worker, { type Env } from '../server-cf/worker';

export function cloud() {
  const db = new DatabaseSync(':memory:');
  const env: Env = { DB: { prepare(sql) {
    let values: any[] = [];
    const s = {
      bind(...v: any[]) { values = v; return s; },
      async first() { return (db.prepare(sql).get(...values) ?? null) as any; },
      async run() { return db.prepare(sql).run(...values); },
      async all() { return { results: db.prepare(sql).all(...values) as any[] }; },
    };
    return s;
  } } };
  return { db, fetch: (path: string, body?: unknown) => worker.fetch(new Request(`http://x${path}`, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) }), env), env };
}
