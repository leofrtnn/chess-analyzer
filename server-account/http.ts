/**
 * HTTP API of the account server (Fetch API: the same code runs in a Cloudflare Worker and in Node for local development).
 * Answers never contain internal identifiers: an account is only ever designated by its session token.
 */
import { AccountService, Fail } from './service';

export interface HttpOptions { origins: string[]; ip: string; }
const MAX_BODY = 4_000;

function cors(origin: string | null, o: HttpOptions): Record<string, string> {
  return origin && o.origins.includes(origin)
    ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-max-age': '600', vary: 'Origin' }
    : { vary: 'Origin' };
}
const json = (status: number, body: unknown, headers: Record<string, string>) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

export async function handle(req: Request, svc: AccountService, o: HttpOptions): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.replace(/\/+$/, ''), origin = req.headers.get('origin');
  const h = cors(origin, o);
  if (req.method === 'OPTIONS') return new Response(null, { status: origin && o.origins.includes(origin) ? 204 : 403, headers: h });
  // a browser on another site cannot drive this API, even with a stolen token
  if (origin && !o.origins.includes(origin)) return json(403, { error: 'origin', message: 'Origine non autorisée.' }, h);
  const bearer = req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{20,100})$/)?.[1] ?? null;
  try {
    await svc.limit(`ip:${o.ip}`, 120, 60_000);
    let body: Record<string, unknown> = {};
    if (req.method === 'POST') {
      const text = await req.text();
      if (text.length > MAX_BODY) throw new Fail(413, 'too_large', 'Requête trop grande.');
      try { body = text ? JSON.parse(text) : {}; } catch { throw new Fail(400, 'bad_json', 'JSON invalide.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fail(400, 'bad_json', 'JSON invalide.');
    }
    const optional = async () => (bearer ? svc.authenticate(bearer) : null);
    const route = `${req.method} ${path}`;
    switch (route) {
      case 'GET /api/account/health': return json(200, { ok: true }, h);
      case 'POST /api/account/follow': {
        await svc.limit(`follow:${o.ip}`, 20, 3_600_000);
        return json(200, await svc.follow(await optional(), body.username), h);
      }
      case 'POST /api/account/challenges': {
        await svc.limit(`challenge:${o.ip}`, 10, 600_000);
        await svc.limit(`challenge-user:${String(body.username).toLowerCase()}`, 10, 3_600_000);
        const purpose = body.purpose === 'login' ? 'login' : 'link';
        return json(200, await svc.startChallenge(purpose === 'login' ? null : await optional(), body.username, purpose), h);
      }
      case 'POST /api/account/verify': {
        await svc.limit(`verify:${o.ip}`, 30, 600_000);
        return json(200, await svc.verify(body.challenge, await optional()), h);
      }
      case 'POST /api/account/login-code': {
        await svc.limit(`transfer:${o.ip}`, 10, 600_000);
        return json(200, await svc.loginWithTransfer(body.code), h);
      }
      case 'GET /api/account/me': return json(200, await svc.me(await svc.authenticate(bearer)), h);
      case 'POST /api/account/transfer': return json(200, await svc.transferCode(await svc.authenticate(bearer)), h);
      case 'POST /api/account/sync': {
        const id = await svc.authenticate(bearer);
        await svc.limit(`sync:${id}`, 1, 120_000);
        return json(200, await svc.requestSync(id, body.username), h);
      }
      case 'GET /api/account/games': return json(200, await svc.games(await svc.authenticate(bearer), url.searchParams.get('username'), url.searchParams.get('after')), h);
      case 'POST /api/account/logout': { if (bearer) await svc.logout(bearer); return json(200, { ok: true }, h); }
      case 'DELETE /api/account': { await svc.deleteAccount(await svc.authenticate(bearer)); return json(200, { deleted: true }, h); }
      case 'GET /api/account/oauth/chesscom':
        // ready for the official flow (authorization code + PKCE, https://oauth.chess.com) once Chess.com grants a client id
        return json(501, { error: 'oauth_unavailable', message: 'Connexion officielle Chess.com pas encore disponible : l’accès OAuth doit être accordé par Chess.com.' }, h);
    }
    const unlink = path.match(/^\/api\/account\/links\/([^/]+)$/);
    if (unlink && req.method === 'DELETE') { await svc.unlink(await svc.authenticate(bearer), decodeURIComponent(unlink[1])); return json(200, { unlinked: true }, h); }
    return json(404, { error: 'not_found', message: 'Adresse inconnue.' }, h);
  } catch (e) {
    if (e instanceof Fail) return json(e.status, { error: e.code, message: e.message, ...e.extra }, { ...h, ...(e.status === 429 && e.extra.retryAfter ? { 'retry-after': String(e.extra.retryAfter) } : {}) });
    // nothing internal leaks out of an unexpected error
    console.error('account server error', e instanceof Error ? e.message : e);
    return json(500, { error: 'internal', message: 'Erreur interne.' }, h);
  }
}
