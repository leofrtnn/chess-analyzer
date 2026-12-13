/** The Worker running on Node, with D1 stood in by node:sqlite. */
import { DatabaseSync } from 'node:sqlite';
import worker, { type Env } from '../server-cf/worker';

/** Stands in for Workers AI: asks for a tool the first time, then answers from its result. */
export function fakeModel(messages: { role: string; content: string }[]) {
  const last = messages[messages.length - 1].content;
  if (last.startsWith('RÉSULTATS')) return `D'après tes données : ${last.split('\n')[1].slice(0, 80)}`;
  if (/compare/i.test(last)) return 'Je regarde.\n@@comparer {"n": 30}';
  if (/menace/i.test(last)) return 'Voici la menace.\n@@fleches {"coups": ["d8h4"]}\n@@cases {"cases": ["f2"]}';
  if (/va au coup/i.test(last)) return 'On y va.\n@@aller {"ply": 3}';
  return 'Bonne question.';
}

export function cloud() {
  const db = new DatabaseSync(':memory:');
  const env: Env = { AI: { async run(_m: string, input: any) { return { response: fakeModel(input.messages) }; } }, DB: { prepare(sql) {
    let values: any[] = [];
    const s = {
      bind(...v: any[]) { values = v; return s; },
      async first() { return (db.prepare(sql).get(...values) ?? null) as any; },
      async run() { return db.prepare(sql).run(...values); },
      async all() { return { results: db.prepare(sql).all(...values) as any[] }; },
    };
    return s;
  } } };
  return { db, raw: (path: string, body: unknown, headers: Record<string, string>) => worker.fetch(new Request(`http://x${path}`, { method: 'POST', body: JSON.stringify(body), headers }), env), fetch: (path: string, body?: unknown) => worker.fetch(new Request(`http://x${path}`, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) }), env), env };
}
