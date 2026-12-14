/**
 * Local development server for the account API, on SQLite, without any Cloudflare access.
 *   npx tsx server-account/dev.ts                      (real Chess.com public API)
 *   FAKE_CHESSCOM=1 npx tsx server-account/dev.ts      (a local stand-in for Chess.com, for automated browser tests)
 * Options: PORT (8788), DB (server-account/.dev.sqlite), ORIGINS (http://localhost:5173).
 */
import { createServer } from 'node:http';
import { ChessCom } from './chesscom';
import { handle } from './http';
import { migrate } from './migrations';
import { AccountService } from './service';
import { sqlite } from './sql';

const port = Number(process.env.PORT ?? 8788);
const db = await sqlite(process.env.DB ?? 'server-account/.dev.sqlite');
await migrate(db);

/** Stand-in for Chess.com: profiles whose "location" can be set through /__fake/profile, two months of games. */
const fakeProfiles = new Map<string, { location: string }>();
const fakeFetch = (async (url: string) => {
  const u = String(url), m = u.match(/\/pub\/player\/([^/]+)(.*)$/);
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', etag: `"${u.length}"` } });
  if (!m || m[1] === 'nobody') return new Response('{}', { status: 404 });
  const [, user, rest] = m;
  if (!rest) return ok({ username: user, location: fakeProfiles.get(user)?.location ?? '', url: `https://www.chess.com/member/${user}` });
  if (rest === '/stats') return ok({ chess_blitz: { last: { rating: 1234 } } });
  if (rest === '/games/archives') return ok({ archives: ['2026/11', '2026/12'].map((x) => `https://api.chess.com/pub/player/${user}/games/${x}`) });
  const g = (i: number, month: string) => ({ url: `https://www.chess.com/game/live/${month.replace('/', '')}${i}`, end_time: Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 2 + i) / 1000, rules: 'chess', rated: true, time_class: 'blitz', time_control: '180',
    pgn: `[White "${user}"]\n[Black "rival${i}"]\n[Result "1-0"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`, white: { username: user, rating: 1200 + i, result: 'win' }, black: { username: `rival${i}`, rating: 1190, result: 'checkmated' } });
  const month = rest.match(/\/games\/(\d{4}\/\d{2})$/)?.[1];
  if (month) return ok({ games: [g(1, month), g(2, month)] });
  return new Response('{}', { status: 404 });
}) as typeof fetch;

const fake = process.env.FAKE_CHESSCOM === '1';
const svc = new AccountService({ db, chess: (budget) => new ChessCom({ budget, minIntervalMs: fake ? 0 : 1000, ...(fake ? { fetch: fakeFetch } : {}) }) });
const origins = (process.env.ORIGINS ?? 'http://localhost:5173').split(',');

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks).toString();
  if (fake && req.url?.startsWith('/__fake/profile') && req.method === 'POST') {
    const { username, location } = JSON.parse(body);
    fakeProfiles.set(String(username).toLowerCase(), { location: String(location) });
    res.writeHead(200, { 'access-control-allow-origin': '*' }).end('{}');
    return;
  }
  if (fake && req.method === 'OPTIONS' && req.url?.startsWith('/__fake')) { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }).end(); return; }
  const request = new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method!) ? undefined : body });
  const response = await handle(request, svc, { origins, ip: req.socket.remoteAddress ?? 'local' });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
}).listen(port, () => console.log(`Serveur de comptes local sur http://localhost:${port} (${fake ? 'Chess.com simulé' : 'vraie API Chess.com'})`));
