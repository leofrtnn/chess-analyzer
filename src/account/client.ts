/**
 * Talks to the account server (server-account/). The association itself lives on the server. Without a configured
 * server (config.json "accountApi" empty) every call says so plainly.
 *
 * The session: when the server is on the same site as the page (api.neuillechess.com for neuillechess.com), it lives in
 * an HttpOnly cookie that no script can read, so an injected script could not steal it; this device only notes that a
 * session exists. On another site (where browsers block such cookies), the token is kept in localStorage instead — readable
 * by any script on the page, which is why the Content-Security-Policy of index.html matters.
 */
import { toGame, withRatingBefore, type Game, type RawGame } from '../api/chesscom';

export type LinkStatus = 'verified' | 'followed';
export type SyncState = 'synced' | 'running' | 'needed' | 'error' | 'never';
export interface Link {
  username: string; display: string | null; avatar: string | null; status: LinkStatus; verifiedAt: number | null; since: number;
  sync: { state: SyncState; lastSyncAt: number | null; lastSuccessAt: number | null; error: string | null; games: number };
}
export interface Challenge { id: string; code: string; username: string; expiresAt: number; fields: string[]; attemptsLeft: number; }
export class AccountError extends Error { constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); } }

const TOKEN = 'neuille-session', COOKIE_FLAG = 'neuille-session-cookie';
/** Same site: same last two labels of the host name (neuillechess.com / api.neuillechess.com), or both local. */
export function sameSite(page: string, api: string) {
  try {
    const a = new URL(page).hostname, b = new URL(api).hostname, local = (h: string) => h === 'localhost' || h === '127.0.0.1';
    if (local(a) || local(b)) return local(a) && local(b);
    return a.split('.').slice(-2).join('.') === b.split('.').slice(-2).join('.');
  } catch { return false; }
}
const cookieMode = (url: string) => typeof location !== 'undefined' && sameSite(location.href, url);
const flag = (on: boolean | null) => { try { if (on === null) return localStorage.getItem(COOKIE_FLAG) === '1'; if (on) localStorage.setItem(COOKIE_FLAG, '1'); else localStorage.removeItem(COOKIE_FLAG); } catch { /* private mode */ } return on; };
let base: Promise<string> | null = null;
/** The server address, or '' when accounts are not enabled on this site. */
export const accountApi = () => (base ??= fetch('config.json').then((r) => (r.ok ? r.json() : {})).then((c: { accountApi?: string }) => String(c.accountApi ?? '').replace(/\/$/, ''), () => ''));
const read = () => { try { return localStorage.getItem(TOKEN); } catch { return null; } };
const write = (t: string | null) => { try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch { /* private mode */ } };
export const hasSession = () => !!read() || !!flag(null);

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const url = await accountApi();
  if (!url) throw new AccountError(0, 'disabled', 'Les comptes NeuilleChess ne sont pas encore activés sur ce site.');
  const cookies = cookieMode(url), token = cookies ? null : read();
  let res: Response;
  try {
    res = await fetch(url + path, {
      method, credentials: cookies ? 'include' : 'omit',
      headers: { ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cookies ? {} : { 'x-neuille-session': 'bearer' }) },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch { throw new AccountError(0, 'offline', 'Serveur de comptes injoignable. Réessayez dans un moment.'); }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string; token?: string; session?: boolean };
  if (res.status === 401) { write(null); flag(false); }
  if (!res.ok) throw new AccountError(res.status, data.error ?? 'error', data.message ?? `Erreur ${res.status}.`, data as Record<string, unknown>);
  if (data.token) write(data.token);
  // in cookie mode the server answers a new session with a cookie only, and says so: note that there is one
  if (data.session) flag(true);
  return data;
}

export const me = () => call<{ links: Link[] }>('GET', '/api/account/me');
export const follow = (username: string) => call<{ link: Link }>('POST', '/api/account/follow', { username });
export const startChallenge = (username: string, purpose: 'link' | 'login' = 'link') => call<{ challenge: Challenge }>('POST', '/api/account/challenges', { username, purpose });
export const verify = (challenge: string) => call<{ link?: Link; username?: string }>('POST', '/api/account/verify', { challenge });
export const transferCode = () => call<{ code: string; expiresAt: number }>('POST', '/api/account/transfer');
export const loginWithCode = (code: string) => call<{ ok?: boolean }>('POST', '/api/account/login-code', { code });
export const requestSync = (username: string) => call<{ state: SyncState; newGames: number; error?: string | null; note?: string }>('POST', '/api/account/sync', { username });
export const unlink = (username: string) => call<{ unlinked: boolean }>('DELETE', `/api/account/links/${encodeURIComponent(username)}`);
export const deleteAccount = async () => { await call('DELETE', '/api/account'); write(null); flag(false); };
export const logoutAll = async () => { await call('POST', '/api/account/logout-all'); write(null); flag(false); };
export const logout = async () => { await call('POST', '/api/account/logout').catch(() => undefined); write(null); flag(false); };

/** Games the server synchronised since the last pull on this device (only a cursor is kept locally). */
export async function pullGames(username: string): Promise<Game[]> {
  const key = `neuille-pulled|${username.toLowerCase()}`;
  let after = Number((() => { try { return localStorage.getItem(key); } catch { return null; } })() ?? 0) || 0;
  const raw: RawGame[] = [];
  for (let page = 0; page < 20; page++) {
    const r = await call<{ games: RawGame[]; next: number; more: boolean }>('GET', `/api/account/games?username=${encodeURIComponent(username)}&after=${after}`);
    raw.push(...r.games);
    after = r.next;
    if (!r.more) break;
  }
  try { localStorage.setItem(key, String(after)); } catch { /* ignore */ }
  return withRatingBefore(raw.map((g) => toGame(g, username)).filter((g): g is Game => !!g));
}
