/** HTTP API. Clients send games, never analyses: only this server's engine writes results. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { DepthKey } from '../src/analysis/analyze';
import type { Engine } from '../src/engine/stockfish';
import { readPgnText } from '../src/library/pgnfile';
import { PRIORITY_BACKGROUND, PRIORITY_INTERACTIVE, openDatabase } from './db';
import { globalStats } from './stats';
import { createWorkers } from './worker';

export interface Options { database: string; engine: () => Promise<Engine>; workers?: number; depth?: DepthKey; origin?: string; maxBody?: number; maxQueue?: number; perMinute?: number; }

export function createApp({ database, engine, workers = 1, depth = 'standard', origin = '*', maxBody = 1_000_000, maxQueue = 20_000, perMinute = 120 }: Options) {
  const db = openDatabase(database);
  const listeners = new Set<ServerResponse>();
  const pool = createWorkers(db, engine, { workers, depth, onAnalysis: (fp, a) => { for (const res of listeners) res.write(`event: analysis\ndata: ${JSON.stringify({ fp, stage: a.stage })}\n\n`); } });
  const recovered = db.recover();
  const hits = new Map<string, number>();
  const reset = setInterval(() => hits.clear(), 60_000);
  const ping = setInterval(() => { for (const res of listeners) res.write(': ping\n\n'); }, 25_000);
  reset.unref(); ping.unref();

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': origin });
    res.end(JSON.stringify(body));
  };
  const read = (req: IncomingMessage) => new Promise<string>((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => { size += c.length; if (size > maxBody) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST' }); return res.end(); }
      if (req.method === 'POST' && url.pathname === '/api/games') {
        const who = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',')[0];
        const n = (hits.get(who) ?? 0) + 1;
        hits.set(who, n);
        if (n > perMinute) return send(res, 429, { error: 'Trop de requêtes, réessaie dans une minute.' });
        const body = JSON.parse(await read(req)) as { games?: unknown; interactive?: boolean };
        if (!Array.isArray(body.games) || body.games.length > 50 || !body.games.every((g) => typeof g === 'string' && g.length < 100_000)) return send(res, 400, { error: 'games: liste de 50 PGN au maximum' });
        if (db.one<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE status = 'queued'")!.n > maxQueue) return send(res, 503, { error: 'File pleine.' });
        const report = readPgnText((body.games as string[]).join('\n\n'));
        const priority = body.interactive && report.games.length === 1 ? PRIORITY_INTERACTIVE : PRIORITY_BACKGROUND;
        const analyses: Record<string, unknown> = {};
        let added = 0;
        for (const g of report.games) {
          if (db.addGame(g, priority)) added++;
          const a = db.analysis(g.fp);
          if (a && a.stage !== 'quick') analyses[g.fp] = a;
        }
        pool.pump();
        return send(res, 200, { added, received: report.games.length, rejected: report.errors.length, analyses });
      }
      if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
      if (url.pathname === '/api/events') {
        if (listeners.size >= 500) return send(res, 503, { error: 'busy' });
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'access-control-allow-origin': origin });
        res.write(': connected\n\n');
        listeners.add(res);
        req.on('close', () => listeners.delete(res));
        return;
      }
      if (url.pathname === '/api/stats/global') return send(res, 200, globalStats(db));
      if (url.pathname === '/api/health') return send(res, 200, { ok: true, ...pool.metrics(), queued: db.one<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE status = 'queued'")!.n });
      const analysis = url.pathname.match(/^\/api\/analysis\/([0-9a-f]{32})$/);
      if (analysis) { const a = db.analysis(analysis[1]); return a ? send(res, 200, a) : send(res, 404, { error: 'not analyzed yet' }); }
      send(res, 404, { error: 'not found' });
    } catch {
      if (!res.headersSent) send(res, 400, { error: 'requête invalide' });
    }
  });

  return {
    server, db, pool, recovered,
    start: (port: number) => new Promise<number>((resolve) => server.listen(port, () => { pool.pump(); resolve((server.address() as { port: number }).port); })),
    async close() {
      clearInterval(reset); clearInterval(ping);
      pool.stop();
      for (const res of listeners) res.end();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      db.close();
    },
  };
}
