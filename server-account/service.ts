/**
 * NeuilleChess accounts: who you are (a session), which Chess.com profiles you follow, which one you proved is yours,
 * and the server-side synchronisation of their games. No Chess.com password is ever asked or stored.
 *
 * Proof of ownership, until Chess.com grants OAuth access: a one-time code that the player writes in the public
 * "location" (or "name") field of their Chess.com profile; the server reads it back through the public API.
 */
import { ApiError, BudgetExhausted, ChessCom, normalize, USERNAME, type PublicProfile, type RawArchiveGame } from './chesscom';
import type { Sql } from './sql';

export const LIMITS = {
  challengeTtl: 30 * 60_000, maxAttempts: 5, sessionTtl: 90 * 86_400_000, transferTtl: 10 * 60_000,
  initialMonths: 3, backfillMonths: 12, staleAfter: 6 * 3_600_000, lease: 5 * 60_000, syncBudget: 12, maxGamesPerPage: 300,
};

export class Fail extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const randomChars = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHABET[b % ALPHABET.length]).join('');
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
export async function sha256(text: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

export type LinkStatus = 'verified' | 'followed';
export type SyncState = 'synced' | 'running' | 'needed' | 'error' | 'never';
export interface PublicLink {
  username: string; display: string | null; avatar: string | null; status: LinkStatus; verifiedAt: number | null; since: number;
  sync: { state: SyncState; lastSyncAt: number | null; lastSuccessAt: number | null; error: string | null; games: number };
}

interface ProfileRow { username: string; display: string | null; avatar: string | null; archives_etag: string | null; archives: string | null; status: string; lease_until: number; last_sync_at: number | null; last_success_at: number | null; error: string | null; }
interface ChallengeRow { id: string; purpose: 'link' | 'login'; account_id: string | null; username: string; code_hash: string; expires_at: number; attempts: number; status: string; }

export interface Deps { db: Sql; chess: (budget?: number) => ChessCom; now?: () => number; }

export class AccountService {
  private readonly db: Sql; private readonly chess: (budget?: number) => ChessCom; private readonly now: () => number;
  constructor(d: Deps) { this.db = d.db; this.chess = d.chess; this.now = d.now ?? Date.now; }

  /* ---------- sessions ---------- */

  async createAccount() {
    const id = randomToken(16), t = this.now();
    await this.db.run(`INSERT INTO accounts (id, created_at, last_seen) VALUES (?, ?, ?)`, id, t, t);
    return { id, token: await this.issueSession(id) };
  }
  async issueSession(accountId: string) {
    const token = randomToken(32), t = this.now();
    await this.db.run(`INSERT INTO sessions (token_hash, account_id, created_at, expires_at, last_used) VALUES (?, ?, ?, ?, ?)`, await sha256(token), accountId, t, t + LIMITS.sessionTtl, t);
    return token;
  }
  /** The account behind a bearer token. Sessions slide: each use (at most once an hour) pushes the expiry back. */
  async authenticate(token: string | null): Promise<string> {
    if (!token) throw new Fail(401, 'no_session', 'Connexion requise.');
    const hash = await sha256(token), t = this.now();
    const s = await this.db.first<{ account_id: string; expires_at: number; last_used: number }>(`SELECT account_id, expires_at, last_used FROM sessions WHERE token_hash = ?`, hash);
    if (!s) throw new Fail(401, 'no_session', 'Session inconnue : reconnectez-vous.');
    if (s.expires_at < t) { await this.db.run(`DELETE FROM sessions WHERE token_hash = ?`, hash); throw new Fail(401, 'session_expired', 'Session expirée : reconnectez-vous.'); }
    if (t - s.last_used > 3_600_000) {
      await this.db.run(`UPDATE sessions SET last_used = ?, expires_at = ? WHERE token_hash = ?`, t, t + LIMITS.sessionTtl, hash);
      await this.db.run(`UPDATE accounts SET last_seen = ? WHERE id = ?`, t, s.account_id);
    }
    return s.account_id;
  }
  async logout(token: string) { await this.db.run(`DELETE FROM sessions WHERE token_hash = ?`, await sha256(token)); }
  /** Signs out every device (for a lost phone or a token that may have leaked). */
  async logoutAll(accountId: string) { await this.db.run(`DELETE FROM sessions WHERE account_id = ?`, accountId); }
  /**
   * Housekeeping for the scheduled job: expired sessions and codes, old rate-limit windows, a 90-day history of
   * synchronisations. Nothing personal is kept longer than it is useful.
   */
  async cleanup() {
    const t = this.now(), day = 86_400_000;
    await this.db.run(`DELETE FROM sessions WHERE expires_at < ?`, t);
    await this.db.run(`DELETE FROM transfer_codes WHERE expires_at < ?`, t - day);
    await this.db.run(`DELETE FROM challenges WHERE expires_at < ?`, t - day);
    await this.db.run(`DELETE FROM rate WHERE window_start < ?`, t - day);
    await this.db.run(`DELETE FROM sync_runs WHERE started < ?`, t - 90 * day);
  }

  /* ---------- profiles ---------- */

  private valid(username: unknown) {
    const u = normalize(username);
    if (!USERNAME.test(u)) throw new Fail(400, 'bad_username', 'Pseudo Chess.com invalide (3 à 25 lettres, chiffres, _ ou -).');
    return u;
  }
  /** The public profile, or a clear error. Every answer of the API is checked before use. */
  private async profile(u: string, chess = this.chess(3)): Promise<PublicProfile> {
    let r;
    try { r = await chess.get<PublicProfile>(`player/${encodeURIComponent(u)}`); }
    catch (e) { throw e instanceof ApiError ? new Fail(503, 'chesscom_unavailable', e.message) : e; }
    if (r.status === 404) throw new Fail(404, 'unknown_profile', `Aucun profil Chess.com « ${u} ».`);
    if (r.status !== 200 || !r.json || typeof r.json !== 'object') throw new Fail(502, 'chesscom_invalid', 'Réponse inattendue de Chess.com.');
    if (r.json.status === 'closed' || r.json.status === 'closed:fair_play_violations') throw new Fail(404, 'closed_profile', 'Ce compte Chess.com est fermé.');
    return r.json;
  }
  private async ensureProfile(u: string, p?: PublicProfile) {
    const avatar = typeof p?.avatar === 'string' && /^https:\/\//.test(p.avatar) ? p.avatar : null;
    const display = typeof p?.username === 'string' ? p.username.slice(0, 40) : null;
    await this.db.run(`INSERT INTO profiles (username, display, avatar, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET display = COALESCE(excluded.display, profiles.display), avatar = COALESCE(excluded.avatar, profiles.avatar)`, u, display, avatar, this.now());
  }

  /** Follow a profile without proving ownership. Creates the account when there is none yet. */
  async follow(accountId: string | null, username: unknown) {
    const u = this.valid(username);
    const p = await this.profile(u);
    let token: string | undefined;
    if (!accountId) ({ id: accountId, token } = await this.createAccount());
    await this.ensureProfile(u, p);
    await this.db.run(`INSERT INTO links (account_id, username, verified, created_at) VALUES (?, ?, 0, ?) ON CONFLICT(account_id, username) DO NOTHING`, accountId, u, this.now());
    return { token, link: await this.link(accountId!, u) };
  }

  /** A one-time code to write in the public profile. A new challenge replaces the previous one for the same profile. */
  async startChallenge(accountId: string | null, username: unknown, purpose: 'link' | 'login') {
    const u = this.valid(username);
    // a sign-in challenge is given for any profile: whether it is linked to an account is only told to its owner, after the proof
    const p = await this.profile(u);
    let token: string | undefined;
    if (purpose === 'link' && !accountId) ({ id: accountId, token } = await this.createAccount());
    await this.db.run(`UPDATE challenges SET status = 'replaced' WHERE username = ? AND purpose = ? AND status = 'pending' AND COALESCE(account_id, '') = COALESCE(?, '')`, u, purpose, purpose === 'link' ? accountId : null);
    const id = randomToken(16), code = `NEUILLE-${randomChars(6)}`, t = this.now();
    await this.db.run(`INSERT INTO challenges (id, purpose, account_id, username, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, id, purpose, purpose === 'link' ? accountId : null, u, await sha256(code), t, t + LIMITS.challengeTtl);
    if (purpose === 'link') { await this.ensureProfile(u, p); await this.db.run(`INSERT INTO links (account_id, username, verified, created_at) VALUES (?, ?, 0, ?) ON CONFLICT(account_id, username) DO NOTHING`, accountId, u, t); }
    return { token, challenge: { id, code, username: u, expiresAt: t + LIMITS.challengeTtl, fields: ['location', 'name'], attemptsLeft: LIMITS.maxAttempts } };
  }

  /** Reads the profile and looks for the code. The code works once, for a limited time, with a limited number of tries. */
  async verify(challengeId: unknown, accountId: string | null) {
    if (typeof challengeId !== 'string' || !/^[A-Za-z0-9_-]{10,40}$/.test(challengeId)) throw new Fail(400, 'bad_challenge', 'Demande de vérification invalide.');
    const c = await this.db.first<ChallengeRow>(`SELECT * FROM challenges WHERE id = ?`, challengeId);
    if (!c) throw new Fail(404, 'unknown_challenge', 'Code inconnu : générez-en un nouveau.');
    if (c.purpose === 'link' && c.account_id !== accountId) throw new Fail(403, 'not_your_challenge', 'Ce code appartient à une autre session.');
    if (c.status === 'used') throw new Fail(409, 'code_used', 'Ce code a déjà servi : générez-en un nouveau.');
    if (c.status === 'replaced') throw new Fail(409, 'code_replaced', 'Un code plus récent a été généré pour ce profil.');
    if (c.status === 'locked' || c.attempts >= LIMITS.maxAttempts) {
      await this.db.run(`UPDATE challenges SET status = 'locked' WHERE id = ?`, c.id);
      throw new Fail(429, 'too_many_attempts', 'Trop de tentatives pour ce code : générez-en un nouveau.');
    }
    if (c.status === 'expired' || c.expires_at < this.now()) {
      await this.db.run(`UPDATE challenges SET status = 'expired' WHERE id = ?`, c.id);
      throw new Fail(410, 'code_expired', 'Ce code a expiré : générez-en un nouveau.');
    }
    await this.db.run(`UPDATE challenges SET attempts = attempts + 1 WHERE id = ?`, c.id);
    const p = await this.profile(c.username);
    const fields = [p.location, p.name].filter((x): x is string => typeof x === 'string').map((x) => x.toUpperCase());
    const codes = fields.flatMap((f) => f.match(/NEUILLE-[A-Z0-9]{6}/g) ?? []);
    let found = false;
    for (const code of codes) if ((await sha256(code)) === c.code_hash) found = true;
    if (!found) {
      const left = LIMITS.maxAttempts - c.attempts - 1;
      throw new Fail(400, 'code_not_found', left > 0 ? `Code absent du profil (champs « Lieu » et « Nom »). Les changements peuvent mettre quelques minutes à apparaître. ${left} essai(s) restant(s).` : 'Code absent du profil : plus d’essai pour ce code.', { attemptsLeft: left });
    }
    // one use only: the update only succeeds while the challenge is still pending
    const claimed = await this.db.run(`UPDATE challenges SET status = 'used' WHERE id = ? AND status = 'pending'`, c.id);
    if (!claimed.changes) throw new Fail(409, 'code_used', 'Ce code a déjà servi.');
    const t = this.now();
    if (c.purpose === 'login') {
      const owner = await this.db.first<{ account_id: string }>(`SELECT account_id FROM links WHERE username = ? AND verified = 1 ORDER BY verified_at DESC LIMIT 1`, c.username);
      if (!owner) throw new Fail(404, 'not_verified_anywhere', 'Aucun compte NeuilleChess n’a prouvé la propriété de ce profil : associez-le d’abord depuis « Mon compte ».');
      return { token: await this.issueSession(owner.account_id), username: c.username };
    }
    // the latest proof wins: another account that had verified this profile keeps only a "followed" link
    await this.db.run(`UPDATE links SET verified = 0, method = NULL, verified_at = NULL WHERE username = ? AND account_id <> ?`, c.username, c.account_id);
    await this.db.run(`INSERT INTO links (account_id, username, verified, method, verified_at, created_at) VALUES (?, ?, 1, 'profile-code', ?, ?)
      ON CONFLICT(account_id, username) DO UPDATE SET verified = 1, method = 'profile-code', verified_at = excluded.verified_at`, c.account_id, c.username, t, t);
    await this.ensureProfile(c.username, p);
    return { link: await this.link(c.account_id!, c.username) };
  }

  /* ---------- account ---------- */

  private syncState(p: ProfileRow | null, games: number): PublicLink['sync'] {
    const t = this.now();
    const state: SyncState = !p || !p.last_sync_at ? (p?.status === 'running' && p.lease_until > t ? 'running' : 'never')
      : p.status === 'running' && p.lease_until > t ? 'running' : p.error ? 'error'
        : !p.last_success_at || t - p.last_success_at > LIMITS.staleAfter ? 'needed' : 'synced';
    return { state, lastSyncAt: p?.last_sync_at ?? null, lastSuccessAt: p?.last_success_at ?? null, error: p?.error ?? null, games };
  }
  private async link(accountId: string, u: string): Promise<PublicLink> {
    const l = await this.db.first<{ verified: number; verified_at: number | null; created_at: number }>(`SELECT verified, verified_at, created_at FROM links WHERE account_id = ? AND username = ?`, accountId, u);
    if (!l) throw new Fail(404, 'not_linked', 'Ce profil n’est pas associé à votre compte.');
    const p = await this.db.first<ProfileRow>(`SELECT * FROM profiles WHERE username = ?`, u);
    const n = (await this.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM games WHERE username = ?`, u))?.n ?? 0;
    return { username: u, display: p?.display ?? null, avatar: p?.avatar ?? null, status: l.verified ? 'verified' : 'followed', verifiedAt: l.verified_at, since: l.created_at, sync: this.syncState(p, Number(n)) };
  }
  async me(accountId: string) {
    const rows = await this.db.all<{ username: string }>(`SELECT username FROM links WHERE account_id = ? ORDER BY verified DESC, created_at`, accountId);
    return { links: await Promise.all(rows.map((r) => this.link(accountId, r.username))) };
  }
  private async linked(accountId: string, username: unknown) {
    const u = this.valid(username);
    if (!(await this.db.first(`SELECT 1 AS x FROM links WHERE account_id = ? AND username = ?`, accountId, u))) throw new Fail(404, 'not_linked', 'Ce profil n’est pas associé à votre compte.');
    return u;
  }
  /** Data of a profile nobody follows any more is deleted. */
  private async dropOrphans() {
    const orphan = `SELECT username FROM profiles WHERE username NOT IN (SELECT username FROM links)`;
    for (const t of ['games', 'months', 'sync_runs']) await this.db.run(`DELETE FROM ${t} WHERE username IN (${orphan})`);
    await this.db.run(`DELETE FROM challenges WHERE username NOT IN (SELECT username FROM links) AND purpose = 'link'`);
    await this.db.run(`DELETE FROM profiles WHERE username NOT IN (SELECT username FROM links)`);
  }
  async unlink(accountId: string, username: unknown) {
    const u = await this.linked(accountId, username);
    await this.db.run(`DELETE FROM links WHERE account_id = ? AND username = ?`, accountId, u);
    await this.db.run(`UPDATE challenges SET status = 'replaced' WHERE account_id = ? AND username = ? AND status = 'pending'`, accountId, u);
    await this.dropOrphans();
  }
  async deleteAccount(accountId: string) {
    for (const t of ['sessions', 'links', 'transfer_codes']) await this.db.run(`DELETE FROM ${t} WHERE account_id = ?`, accountId);
    await this.db.run(`DELETE FROM challenges WHERE account_id = ?`, accountId);
    await this.db.run(`DELETE FROM accounts WHERE id = ?`, accountId);
    await this.dropOrphans();
  }
  /** A short code shown on a signed-in device, to sign in on another one without touching the Chess.com profile. */
  async transferCode(accountId: string) {
    const code = `${randomChars(4)}-${randomChars(4)}`;
    await this.db.run(`INSERT INTO transfer_codes (code_hash, account_id, expires_at) VALUES (?, ?, ?)`, await sha256(code), accountId, this.now() + LIMITS.transferTtl);
    return { code, expiresAt: this.now() + LIMITS.transferTtl };
  }
  async loginWithTransfer(code: unknown) {
    const c = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)) throw new Fail(400, 'bad_code', 'Code de connexion invalide.');
    const hash = await sha256(c);
    const row = await this.db.first<{ account_id: string; expires_at: number; used: number }>(`SELECT account_id, expires_at, used FROM transfer_codes WHERE code_hash = ?`, hash);
    if (!row) throw new Fail(404, 'unknown_code', 'Code de connexion inconnu.');
    if (row.used) throw new Fail(409, 'code_used', 'Ce code de connexion a déjà servi.');
    if (row.expires_at < this.now()) throw new Fail(410, 'code_expired', 'Ce code de connexion a expiré.');
    const claimed = await this.db.run(`UPDATE transfer_codes SET used = 1 WHERE code_hash = ? AND used = 0`, hash);
    if (!claimed.changes) throw new Fail(409, 'code_used', 'Ce code de connexion a déjà servi.');
    return { token: await this.issueSession(row.account_id) };
  }

  /* ---------- games ---------- */

  async games(accountId: string, username: unknown, after: unknown) {
    const u = await this.linked(accountId, username);
    const from = Number.isSafeInteger(Number(after)) && Number(after) >= 0 ? Number(after) : 0;
    const rows = await this.db.all<{ seq: number; raw: string }>(`SELECT seq, raw FROM games WHERE username = ? AND seq > ? ORDER BY seq LIMIT ?`, u, from, LIMITS.maxGamesPerPage);
    return { games: rows.map((r) => JSON.parse(r.raw)), next: rows.at(-1)?.seq ?? from, more: rows.length === LIMITS.maxGamesPerPage };
  }

  /* ---------- synchronisation ---------- */

  async requestSync(accountId: string, username: unknown) {
    const u = await this.linked(accountId, username);
    return this.sync(u, 'manuel');
  }

  /**
   * One bounded pass. Old complete months are never downloaded again; the current month is asked with its ETag
   * (a 304 costs nothing); one older month is added per pass until a year of history. Progress is saved after each
   * month, so an interrupted pass (budget, error, crash) resumes where it stopped.
   */
  async sync(username: string, trigger: string, budget = LIMITS.syncBudget) {
    const t = this.now();
    const leased = await this.db.run(`UPDATE profiles SET status = 'running', lease_until = ? WHERE username = ? AND (status <> 'running' OR lease_until < ?)`, t + LIMITS.lease, username, t);
    if (!leased.changes) return { username, state: 'running' as SyncState, newGames: 0, requests: 0, note: 'Une synchronisation est déjà en cours.' };
    const run = await this.db.first<{ id: number }>(`INSERT INTO sync_runs (username, trigger, started, status) VALUES (?, ?, ?, 'running') RETURNING id`, username, trigger, t);
    const chess = this.chess(budget);
    let newGames = 0, complete = false, error: string | null = null;
    try {
      const stats = await chess.get<Record<string, unknown>>(`player/${encodeURIComponent(username)}/stats`);
      if (stats.status === 200 && stats.json && typeof stats.json === 'object') await this.db.run(`UPDATE profiles SET stats = ? WHERE username = ?`, JSON.stringify(stats.json).slice(0, 20000), username);
      const p = await this.db.first<ProfileRow>(`SELECT * FROM profiles WHERE username = ?`, username);
      const arch = await chess.get<{ archives?: unknown }>(`player/${encodeURIComponent(username)}/games/archives`, p?.archives_etag);
      if (arch.status === 404) throw new Fail(404, 'unknown_profile', 'Profil Chess.com introuvable.');
      let months: string[] = p?.archives ? JSON.parse(p.archives) : [];
      if (arch.status === 200) {
        if (!Array.isArray(arch.json.archives)) throw new ApiError('Liste des archives illisible.', 'invalid');
        months = arch.json.archives.map((a) => String(a).match(/\/games\/(\d{4}\/\d{2})$/)?.[1]).filter((m): m is string => !!m).sort();
        await this.db.run(`UPDATE profiles SET archives = ?, archives_etag = ? WHERE username = ?`, JSON.stringify(months), arch.etag, username);
      }
      const done = new Map((await this.db.all<{ month: string; etag: string | null; complete: number }>(`SELECT month, etag, complete FROM months WHERE username = ?`, username)).map((m) => [m.month, m]));
      const recent = months.slice(-LIMITS.initialMonths);
      const older = months.slice(-LIMITS.backfillMonths, -LIMITS.initialMonths).reverse().find((m) => !done.has(m));
      const plan = [...recent.filter((m) => !done.get(m)?.complete).reverse(), ...(older ? [older] : [])];
      for (const month of plan) {
        const r = await chess.get<{ games?: unknown }>(`player/${encodeURIComponent(username)}/games/${month}`, done.get(month)?.etag);
        const fetchedAt = this.now(), isComplete = fetchedAt > monthEnd(month) + 2 * 86_400_000 ? 1 : 0;
        let added = 0;
        if (r.status === 200) {
          if (!Array.isArray(r.json.games)) throw new ApiError('Archive mensuelle illisible.', 'invalid');
          const rows: (string | number)[][] = [];
          for (const g of r.json.games as RawArchiveGame[]) {
            if (!g || typeof g.url !== 'string' || !/^https:\/\/www\.chess\.com\//.test(g.url) || !Number.isFinite(g.end_time)) continue;
            const raw = JSON.stringify(slim(g));
            if (raw.length > 60_000) continue;
            rows.push([username, g.url, g.end_time, raw, fetchedAt]);
          }
          // 20 games per statement (D1 accepts 100 bound values per query, and a free Worker 50 queries per run)
          for (let i = 0; i < rows.length; i += 20) {
            const chunk = rows.slice(i, i + 20);
            added += (await this.db.run(`INSERT INTO games (username, game_id, end_time, raw, added_at) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?)').join(', ')} ON CONFLICT(username, game_id) DO NOTHING`, ...chunk.flat())).changes;
          }
        }
        if (r.status !== 404) await this.db.run(`INSERT INTO months (username, month, etag, complete, fetched_at, games) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(username, month) DO UPDATE SET etag = COALESCE(excluded.etag, months.etag), complete = excluded.complete, fetched_at = excluded.fetched_at, games = months.games + excluded.games`,
        username, month, r.status === 200 ? r.etag : null, isComplete, fetchedAt, added);
        newGames += added;
      }
      complete = true;
    } catch (e) {
      if (e instanceof BudgetExhausted) error = null;
      else error = e instanceof Fail || e instanceof ApiError ? e.message : 'Erreur interne pendant la synchronisation.';
    } finally {
      const end = this.now();
      await this.db.run(`UPDATE profiles SET status = 'idle', lease_until = 0, last_sync_at = ?, error = ?${complete ? ', last_success_at = ?' : ''} WHERE username = ?`, ...(complete ? [end, error, end, username] : [end, error, username]));
      await this.db.run(`UPDATE sync_runs SET finished = ?, status = ?, requests = ?, new_games = ?, error = ? WHERE id = ?`, end, error ? 'error' : complete ? 'done' : 'partial', chess.requests, newGames, error, run?.id ?? 0);
    }
    return { username, state: (error ? 'error' : complete ? 'synced' : 'needed') as SyncState, newGames, requests: chess.requests, error };
  }

  /** For the scheduled job: the linked profiles not synchronised for an hour, oldest first. */
  async syncDue(max: number, budget = LIMITS.syncBudget) {
    const t = this.now();
    const due = await this.db.all<{ username: string }>(`SELECT p.username FROM profiles p WHERE EXISTS (SELECT 1 FROM links l WHERE l.username = p.username)
      AND (p.last_sync_at IS NULL OR p.last_sync_at < ?) AND (p.status <> 'running' OR p.lease_until < ?) ORDER BY COALESCE(p.last_sync_at, 0) LIMIT ?`, t - 3_600_000, t, max);
    const out: Awaited<ReturnType<AccountService['sync']>>[] = [];
    for (const d of due) out.push(await this.sync(d.username, 'planifié', budget));
    return out;
  }

  /** Fixed windows per key, stored in the database so that every Worker instance shares them. */
  async limit(key: string, max: number, windowMs: number) {
    const t = this.now(), start = t - (t % windowMs);
    await this.db.run(`INSERT INTO rate (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN rate.window_start = excluded.window_start THEN rate.count + 1 ELSE 1 END, window_start = excluded.window_start`, key, start);
    const r = await this.db.first<{ count: number }>(`SELECT count FROM rate WHERE key = ?`, key);
    if ((r?.count ?? 0) > max) throw new Fail(429, 'rate_limited', 'Trop de demandes : réessayez dans quelques minutes.', { retryAfter: Math.ceil((start + windowMs - t) / 1000) });
  }
}

/** End of a month 'YYYY/MM', in UTC milliseconds. */
export const monthEnd = (m: string) => { const [y, mo] = m.split('/').map(Number); return Date.UTC(y, mo, 1); };
/** Only what the site needs from an archive game. */
const slim = (g: RawArchiveGame) => ({ url: g.url, end_time: g.end_time, pgn: typeof g.pgn === 'string' ? g.pgn : undefined, time_class: g.time_class, time_control: g.time_control, rated: g.rated, rules: g.rules, eco: g.eco, initial_setup: g.initial_setup,
  white: g.white && { username: g.white.username, rating: g.white.rating, result: g.white.result }, black: g.black && { username: g.black.username, rating: g.black.rating, result: g.black.result }, accuracies: g.accuracies });
