/**
 * Talks to the account server (server-account/). The association itself lives on the server; this device only keeps
 * its session token. Without a configured server (config.json "accountApi" empty) every call says so plainly.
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

const TOKEN = 'neuille-session';
let base: Promise<string> | null = null;
/** The server address, or '' when accounts are not enabled on this site. */
export const accountApi = () => (base ??= fetch('config.json').then((r) => (r.ok ? r.json() : {})).then((c: { accountApi?: string }) => String(c.accountApi ?? '').replace(/\/$/, ''), () => ''));
const read = () => { try { return localStorage.getItem(TOKEN); } catch { return null; } };
const write = (t: string | null) => { try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch { /* private mode */ } };
export const hasSession = () => !!read();

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const url = await accountApi();
  if (!url) throw new AccountError(0, 'disabled', 'Les comptes NeuilleChess ne sont pas encore activés sur ce site.');
  const token = read();
  let res: Response;
  try {
    res = await fetch(url + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new AccountError(0, 'offline', 'Serveur de comptes injoignable. Réessayez dans un moment.'); }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string; token?: string };
  if (res.status === 401 && token) write(null);
  if (!res.ok) throw new AccountError(res.status, data.error ?? 'error', data.message ?? `Erreur ${res.status}.`, data as Record<string, unknown>);
  if (data.token) write(data.token);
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
export const deleteAccount = async () => { await call('DELETE', '/api/account'); write(null); };
export const logout = async () => { await call('POST', '/api/account/logout').catch(() => undefined); write(null); };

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
