/**
 * HTTP API of the account server (Fetch API: the same code runs in a Cloudflare Worker and in Node for local development).
 * Answers never contain internal identifiers: an account is only ever designated by its session token.
 *
 * Sessions: by default the token travels in an HttpOnly cookie that page scripts cannot read (an injected script could
 * not steal it). A client on another site, where the cookie would be blocked, asks for the token itself with the header
 * `x-neuille-session: bearer` and sends it back as `Authorization: Bearer`.
 */
import { AccountService, Fail } from './service';

export interface HttpOptions { origins: string[]; ip: string; }
const MAX_BODY = 4_000;
export const COOKIE = '__Host-neuille_session';
const cookieOf = (req: Request) => req.headers.get('cookie')?.split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === COOKIE)?.[1]?.match(/^[A-Za-z0-9_-]{20,100}$/)?.[0] ?? null;
const setCookie = (token: string | null) => token
  ? `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${90 * 86400}`
  : `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

function cors(origin: string | null, o: HttpOptions): Record<string, string> {
  return origin && o.origins.includes(origin)
    ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type, authorization, x-neuille-session', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-max-age': '600', vary: 'Origin' }
    : { vary: 'Origin' };
}
const json = (status: number, body: unknown, headers: Record<string, string>) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" } });

export async function handle(req: Request, svc: AccountService, o: HttpOptions): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.replace(/\/+$/, ''), origin = req.headers.get('origin');
  const h = cors(origin, o);
  if (req.method === 'OPTIONS') return new Response(null, { status: origin && o.origins.includes(origin) ? 204 : 403, headers: h });
  // a browser on another site cannot drive this API, even with a stolen token
  if (origin && !o.origins.includes(origin)) return json(403, { error: 'origin', message: 'Origine non autorisée.' }, h);
  const header = req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{20,100})$/)?.[1] ?? null, cookie = cookieOf(req);
  const bearer = header ?? cookie, wantsToken = req.headers.get('x-neuille-session') === 'bearer';
  /** A new session goes into the cookie; the token is only put in the answer for a client that asked for it. */
  const session = (r: { token?: string } & Record<string, unknown>) => {
    if (!r.token) return json(200, r, h);
    const { token, ...rest } = r;
    return json(200, wantsToken ? r : { ...rest, session: true }, { ...h, 'set-cookie': setCookie(token) });
  };
  try {
    // a cookie is sent by the browser on its own: a request that changes something must then come from an allowed page
    if (!header && cookie && req.method !== 'GET' && !origin) throw new Fail(403, 'origin', 'Origine requise.');
    if (req.method === 'POST' && !/^application\/json\b/.test(req.headers.get('content-type') ?? '')) throw new Fail(415, 'content_type', 'Format attendu : JSON.');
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
        return session(await svc.follow(await optional(), body.username));
      }
      case 'POST /api/account/challenges': {
        await svc.limit(`challenge:${o.ip}`, 10, 600_000);
        if (typeof body.username === 'string' && /^[A-Za-z0-9_-]{3,25}$/.test(body.username)) await svc.limit(`challenge-user:${body.username.toLowerCase()}`, 10, 3_600_000);
        const purpose = body.purpose === 'login' ? 'login' : 'link';
        return session(await svc.startChallenge(purpose === 'login' ? null : await optional(), body.username, purpose));
      }
      case 'POST /api/account/verify': {
        await svc.limit(`verify:${o.ip}`, 30, 600_000);
        return session(await svc.verify(body.challenge, await optional()));
      }
      case 'POST /api/account/login-code': {
        await svc.limit(`transfer:${o.ip}`, 10, 600_000);
        return session(await svc.loginWithTransfer(body.code));
      }
      case 'GET /api/account/me': return json(200, await svc.me(await svc.authenticate(bearer)), h);
      case 'POST /api/account/transfer': return json(200, await svc.transferCode(await svc.authenticate(bearer)), h);
      case 'POST /api/account/sync': {
        const id = await svc.authenticate(bearer);
        await svc.limit(`sync:${id}`, 1, 120_000);
        return json(200, await svc.requestSync(id, body.username), h);
      }
      case 'GET /api/account/games': return json(200, await svc.games(await svc.authenticate(bearer), url.searchParams.get('username'), url.searchParams.get('after')), h);
      case 'POST /api/account/logout': { if (bearer) await svc.logout(bearer); return json(200, { ok: true }, { ...h, 'set-cookie': setCookie(null) }); }
      case 'POST /api/account/logout-all': { await svc.logoutAll(await svc.authenticate(bearer)); return json(200, { ok: true }, { ...h, 'set-cookie': setCookie(null) }); }
      case 'DELETE /api/account': { await svc.deleteAccount(await svc.authenticate(bearer)); return json(200, { deleted: true }, { ...h, 'set-cookie': setCookie(null) }); }
      case 'GET /api/account/oauth/chesscom':
        // ready for the official flow (authorization code + PKCE, https://oauth.chess.com) once Chess.com grants a client id
        return json(501, { error: 'oauth_unavailable', message: 'Connexion officielle Chess.com pas encore disponible : l’accès OAuth doit être accordé par Chess.com.' }, h);
    }
    const unlink = path.match(/^\/api\/account\/links\/([^/]+)$/);
    if (unlink && req.method === 'DELETE') { await svc.unlink(await svc.authenticate(bearer), decodeURIComponent(unlink[1])); return json(200, { unlinked: true }, h); }
    return json(404, { error: 'not_found', message: 'Adresse inconnue.' }, h);
  } catch (e) {
    if (e instanceof Fail) return json(e.status, { error: e.code, message: e.message, ...e.extra }, { ...h, ...(e.status === 429 && e.extra.retryAfter ? { 'retry-after': String(e.extra.retryAfter) } : {}), ...(e.status === 401 && cookie ? { 'set-cookie': setCookie(null) } : {}) });
    // nothing internal leaks out of an unexpected error
    console.error('account server error', e instanceof Error ? e.message : e);
    return json(500, { error: 'internal', message: 'Erreur interne.' }, h);
  }
}
