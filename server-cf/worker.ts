/**
 * Shared analysis database as a Cloudflare Worker with D1 (both free). Analyses are computed in the visitors'
 * browsers, so the server checks that an upload matches its game and keeps the first one of a given depth:
 * later uploads can only deepen it. Scores themselves cannot be re-computed here.
 */
import { fingerprint, headersOf, sanTokens } from '../src/library/pgnfile';
import { rank, wellFormed } from '../src/library/shared';
import { coach, sync, type CoachEnv } from './coach';

export type Env = CoachEnv;
/** Only the site itself (and a local development copy) may spend the AI quota. */
const SITES = /^(https:\/\/(www\.)?neuillechess\.com|https:\/\/leofrtnn\.github\.io|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

const MAX_BODY = 600_000;
const SCHEMA = `CREATE TABLE IF NOT EXISTS shared (fp TEXT PRIMARY KEY, pgn TEXT NOT NULL, white TEXT, black TEXT, white_elo INTEGER,
  black_elo INTEGER, result TEXT, time_control TEXT, played_at TEXT, opening TEXT, engine TEXT, rank INTEGER NOT NULL, json TEXT NOT NULL, updated_at INTEGER NOT NULL)`;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });
const ready = new WeakSet<object>();
const validPgn = (p: unknown): p is string => typeof p === 'string' && p.length < 100_000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (request.method === 'OPTIONS') return reply(204);
    // no live notifications here: 204 tells EventSource to stop asking
    if (path === '/api/events') return reply(204);
    if (request.method !== 'POST') return path === '/api/health' ? reply(200, { ok: true, ai: !!env.AI }) : reply(404, { error: 'not found' });
    try {
      const text = await request.text();
      if (text.length > MAX_BODY) return reply(413, { error: 'too large' });
      const body = JSON.parse(text) as { games?: unknown; pgn?: unknown; analysis?: unknown; turns?: unknown; context?: unknown; level?: unknown; code?: unknown; data?: unknown };
      if (path === '/api/coach') {
        const origin = request.headers.get('origin');
        if (!origin || !SITES.test(origin)) return reply(403, { error: 'origine non autorisée' });
        return reply(...(await coach(body, request.headers.get('cf-connecting-ip') ?? '?', env)));
      }
      if (path === '/api/sync') return reply(...(await sync(body, env)));
      if (!ready.has(env.DB)) { await env.DB.prepare(SCHEMA).run(); ready.add(env.DB); }

      if (path === '/api/games') {
        if (!Array.isArray(body.games) || body.games.length > 50 || !body.games.every(validPgn)) return reply(400, { error: 'games: 50 PGN au maximum' });
        const fps = [...new Set(body.games.map(fingerprint))];
        const analyses: Record<string, unknown> = {};
        if (fps.length) {
          const { results } = await env.DB.prepare(`SELECT fp, json FROM shared WHERE fp IN (${fps.map(() => '?').join(',')})`).bind(...fps).all<{ fp: string; json: string }>();
          for (const r of results) analyses[r.fp] = JSON.parse(r.json);
        }
        return reply(200, { analyses });
      }

      if (path === '/api/analysis') {
        if (!validPgn(body.pgn) || !wellFormed(body.analysis, sanTokens(body.pgn))) return reply(400, { error: 'analyse incohérente avec la partie' });
        const a = body.analysis, h = headersOf(body.pgn), fp = fingerprint(body.pgn);
        // the database itself refuses a shallower or equal result, so two uploads cannot race
        await env.DB.prepare(`INSERT INTO shared VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(fp) DO UPDATE SET
          engine = excluded.engine, rank = excluded.rank, json = excluded.json, updated_at = excluded.updated_at WHERE excluded.rank > shared.rank`)
          .bind(fp, body.pgn, h.White ?? null, h.Black ?? null, Number(h.WhiteElo) || null, Number(h.BlackElo) || null, h.Result ?? null, h.TimeControl ?? null,
            h.UTCDate ?? h.Date ?? null, h.ECOUrl?.split('/').pop() ?? h.Opening ?? null, a.engine, rank(a), JSON.stringify(a), Date.now()).run();
        return reply(200, { fp });
      }
      return reply(404, { error: 'not found' });
    } catch {
      return reply(400, { error: 'requête invalide' });
    }
  },
};
