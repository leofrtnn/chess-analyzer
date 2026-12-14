import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChessCom } from '../server-account/chesscom';
import { handle } from '../server-account/http';
import { migrate, MIGRATIONS } from '../server-account/migrations';
import { AccountService, LIMITS, monthEnd } from '../server-account/service';
import { sqlite } from '../server-account/sql';

const ORIGIN = 'https://neuillechess.com';
let clock = Date.UTC(2026, 11, 14, 10);
const tmp = () => join(mkdtempSync(join(tmpdir(), 'acc-')), 'db.sqlite');

/** A stand-in Chess.com: profiles with an editable location, archives, months with ETags. */
function fakeChess() {
  const profiles: Record<string, { location?: string; name?: string; status?: string }> = { alice: {}, bob: {} };
  const months: Record<string, Record<string, { url: string; end_time: number }[]>> = { alice: { '2026/10': [], '2026/11': [], '2026/12': [] } };
  const g = (id: string, end: number) => ({ url: `https://www.chess.com/game/live/${id}`, end_time: end, pgn: '1. e4 e5 *', rules: 'chess', time_class: 'blitz', time_control: '180', rated: true, white: { username: 'alice', rating: 1200, result: 'win' }, black: { username: 'x', rating: 1190, result: 'resigned' } });
  months.alice['2026/10'] = [g('a1', Date.UTC(2026, 9, 5) / 1000)];
  months.alice['2026/11'] = [g('b1', Date.UTC(2026, 10, 5) / 1000), g('b2', Date.UTC(2026, 10, 6) / 1000)];
  months.alice['2026/12'] = [g('c1', Date.UTC(2026, 11, 3) / 1000)];
  const calls: string[] = [];
  let down = false, status500 = false;
  const etag = (x: unknown) => `"${JSON.stringify(x).length}-${JSON.stringify(x).split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)}"`;
  const f = (async (url: string, init?: RequestInit) => {
    const u = String(url).replace('https://api.chess.com/pub/', ''), inm = (init?.headers as Record<string, string>)['If-None-Match'];
    calls.push(`${u}${inm ? ' (etag)' : ''}`);
    assert.match((init?.headers as Record<string, string>)['User-Agent'], /contact/);
    if (down) throw new TypeError('fetch failed');
    if (status500) return new Response('{}', { status: 500 });
    const send = (body: unknown) => { const e = etag(body); return inm === e ? new Response(null, { status: 304 }) : new Response(JSON.stringify(body), { status: 200, headers: { etag: e } }); };
    const m = u.match(/^player\/([^/]+)(.*)$/);
    if (!m || !profiles[m[1]]) return new Response('{}', { status: 404 });
    if (!m[2]) return new Response(JSON.stringify({ username: m[1], ...profiles[m[1]] }), { status: 200 });
    if (m[2] === '/stats') return send({ chess_blitz: { last: { rating: 1210 } } });
    if (m[2] === '/games/archives') return send({ archives: Object.keys(months[m[1]] ?? {}).map((x) => `https://api.chess.com/pub/player/${m[1]}/games/${x}`) });
    const month = m[2].match(/\/games\/(\d{4}\/\d{2})$/)?.[1];
    if (month) return send({ games: months[m[1]]?.[month] ?? [] });
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  return { f, profiles, months, calls, g, setDown: (v: boolean) => { down = v; }, set500: (v: boolean) => { status500 = v; } };
}
async function setup(file = tmp(), fake = fakeChess(), keepClock = false) {
  if (!keepClock) clock = Date.UTC(2026, 11, 14, 10);
  const db = await sqlite(file);
  await migrate(db);
  const svc = new AccountService({ db, chess: (budget) => new ChessCom({ fetch: fake.f, budget, minIntervalMs: 0 }), now: () => clock });
  const call = async (method: string, path: string, body?: unknown, token?: string, origin: string | null = ORIGIN, ip = '1.2.3.4') => {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'x-neuille-session': 'bearer' };
    if (origin) headers.origin = origin;
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await handle(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), svc, { origins: [ORIGIN], ip });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as Record<string, any>, headers: res.headers };
  };
  return { db, svc, call, fake, file };
}
const verifyFlow = async (s: Awaited<ReturnType<typeof setup>>, username = 'alice', token?: string) => {
  const c = await s.call('POST', '/api/account/challenges', { username }, token);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const t = token ?? c.body.token;
  s.fake.profiles[username].location = `Paris · ${c.body.challenge.code}`;
  return { token: t, challenge: c.body.challenge, verify: () => s.call('POST', '/api/account/verify', { challenge: c.body.challenge.id }, t) };
};

test('unknown and existing profiles', async () => {
  const s = await setup();
  const none = await s.call('POST', '/api/account/follow', { username: 'ghost' });
  assert.equal(none.status, 404); assert.equal(none.body.error, 'unknown_profile');
  const bad = await s.call('POST', '/api/account/follow', { username: 'no spaces!' });
  assert.equal(bad.status, 400);
  const ok = await s.call('POST', '/api/account/follow', { username: 'Alice' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.link.username, 'alice'); assert.equal(ok.body.link.status, 'followed');
  assert.match(ok.body.token, /^[A-Za-z0-9_-]{40,}$/);
  const me = await s.call('GET', '/api/account/me', undefined, ok.body.token);
  assert.deepEqual(me.body.links.map((l: any) => [l.username, l.status]), [['alice', 'followed']]);
});

test('ownership: the right code verifies, a wrong one does not, a used one never again', async () => {
  const s = await setup();
  const v = await verifyFlow(s);
  assert.match(v.challenge.code, /^NEUILLE-[A-Z0-9]{6}$/);
  s.fake.profiles.alice.location = 'Paris · NEUILLE-AAAAAA';
  const wrong = await v.verify();
  assert.equal(wrong.status, 400); assert.equal(wrong.body.error, 'code_not_found'); assert.equal(wrong.body.attemptsLeft, 4);
  s.fake.profiles.alice.location = `Paris ${v.challenge.code.toLowerCase()}`;
  const right = await v.verify();
  assert.equal(right.status, 200, JSON.stringify(right.body)); assert.equal(right.body.link.status, 'verified');
  const again = await v.verify();
  assert.equal(again.status, 409); assert.equal(again.body.error, 'code_used');
  // the code in the "name" field works too
  const s2 = await setup();
  const v2 = await verifyFlow(s2, 'bob');
  s2.fake.profiles.bob = { name: v2.challenge.code };
  assert.equal((await v2.verify()).status, 200);
});

test('expired codes, too many attempts, replaced codes, another session’s code', async () => {
  const s = await setup();
  const v = await verifyFlow(s);
  clock += LIMITS.challengeTtl + 1;
  const late = await v.verify();
  assert.equal(late.status, 410); assert.equal(late.body.error, 'code_expired');
  const v2 = await verifyFlow(s, 'alice', v.token);
  s.fake.profiles.alice.location = 'rien';
  for (let i = 0; i < LIMITS.maxAttempts; i++) assert.equal((await v2.verify()).status, 400);
  const locked = await v2.verify();
  assert.equal(locked.status, 429); assert.equal(locked.body.error, 'too_many_attempts');
  const v3 = await verifyFlow(s, 'alice', v.token);
  const v4 = await verifyFlow(s, 'alice', v.token);
  assert.equal((await s.call('POST', '/api/account/verify', { challenge: v3.challenge.id }, v.token)).body.error, 'code_replaced');
  const other = await s.call('POST', '/api/account/follow', { username: 'bob' });
  assert.equal((await s.call('POST', '/api/account/verify', { challenge: v4.challenge.id }, other.body.token)).status, 403);
});

test('the latest proof wins; a followed profile is never shown as verified', async () => {
  const s = await setup();
  const first = await verifyFlow(s);
  assert.equal((await first.verify()).status, 200);
  const second = await verifyFlow(s);
  assert.equal((await second.verify()).status, 200);
  const a = await s.call('GET', '/api/account/me', undefined, first.token), b = await s.call('GET', '/api/account/me', undefined, second.token);
  assert.equal(a.body.links[0].status, 'followed');
  assert.equal(b.body.links[0].status, 'verified');
});

test('persistence: a new database connection, a new device by transfer code or by a new proof', async () => {
  const file = tmp(), fake = fakeChess();
  const s = await setup(file, fake);
  const v = await verifyFlow(s);
  await v.verify();
  // the server restarts: same file, nothing lost
  const s2 = await setup(file, fake, true);
  assert.equal((await s2.call('GET', '/api/account/me', undefined, v.token)).body.links[0].status, 'verified');
  // a new device: a one-time code from the signed-in device
  const t = await s2.call('POST', '/api/account/transfer', undefined, v.token);
  assert.match(t.body.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const login = await s2.call('POST', '/api/account/login-code', { code: t.body.code.toLowerCase() });
  assert.equal(login.status, 200);
  assert.equal((await s2.call('GET', '/api/account/me', undefined, login.body.token)).body.links[0].username, 'alice');
  assert.equal((await s2.call('POST', '/api/account/login-code', { code: t.body.code })).body.error, 'code_used');
  const t2 = await s2.call('POST', '/api/account/transfer', undefined, v.token);
  clock += LIMITS.transferTtl + 1;
  assert.equal((await s2.call('POST', '/api/account/login-code', { code: t2.body.code })).body.error, 'code_expired');
  // or a new proof on the Chess.com profile
  const c = await s2.call('POST', '/api/account/challenges', { username: 'alice', purpose: 'login' });
  fake.profiles.alice.location = c.body.challenge.code;
  const proof = await s2.call('POST', '/api/account/verify', { challenge: c.body.challenge.id });
  assert.equal(proof.status, 200);
  assert.equal((await s2.call('GET', '/api/account/me', undefined, proof.body.token)).body.links[0].status, 'verified');
  // a sign-in challenge does not tell whether a profile uses NeuilleChess: only its owner learns it, after the proof
  const cb = await s2.call('POST', '/api/account/challenges', { username: 'bob', purpose: 'login' });
  assert.equal(cb.status, 200);
  fake.profiles.bob.location = cb.body.challenge.code;
  assert.equal((await s2.call('POST', '/api/account/verify', { challenge: cb.body.challenge.id })).body.error, 'not_verified_anywhere');
});

test('sessions expire; logout ends a session', async () => {
  const s = await setup();
  const { body } = await s.call('POST', '/api/account/follow', { username: 'alice' });
  clock += LIMITS.sessionTtl + 1;
  const expired = await s.call('GET', '/api/account/me', undefined, body.token);
  assert.equal(expired.status, 401); assert.equal(expired.body.error, 'session_expired');
  const fresh = await s.call('POST', '/api/account/follow', { username: 'alice' });
  await s.call('POST', '/api/account/logout', undefined, fresh.body.token);
  assert.equal((await s.call('GET', '/api/account/me', undefined, fresh.body.token)).status, 401);
});

test('unlink and account deletion remove the personal data', async () => {
  const s = await setup();
  const v = await verifyFlow(s);
  await v.verify();
  await s.svc.sync('alice', 'test');
  assert.ok(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM games`))!.n) > 0);
  assert.equal((await s.call('DELETE', '/api/account/links/alice', undefined, v.token)).status, 200);
  for (const t of ['games', 'months', 'sync_runs', 'profiles']) assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n), 0, t);
  assert.equal((await s.call('GET', '/api/account/me', undefined, v.token)).body.links.length, 0);
  assert.equal((await s.call('DELETE', '/api/account', undefined, v.token)).status, 200);
  assert.equal((await s.call('GET', '/api/account/me', undefined, v.token)).status, 401);
  for (const t of ['accounts', 'sessions', 'links', 'challenges']) assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n), 0, t);
});

test('synchronisation: incremental, deduplicated, old months never downloaded again', async () => {
  const s = await setup();
  const v = await verifyFlow(s); await v.verify();
  s.fake.calls.length = 0;
  const first = await s.svc.sync('alice', 'test');
  assert.equal(first.state, 'synced'); assert.equal(first.newGames, 4);
  const page = await s.call('GET', '/api/account/games?username=alice&after=0', undefined, v.token);
  assert.equal(page.body.games.length, 4);
  assert.ok(page.body.games.every((g: any) => g.url && g.pgn && !('raw' in g)));
  // later: one new game in December, November already complete
  clock = Date.UTC(2026, 11, 20);
  s.fake.months.alice['2026/12'].push(s.fake.g('c2', Date.UTC(2026, 11, 19) / 1000), s.fake.g('c1', Date.UTC(2026, 11, 3) / 1000));
  s.fake.calls.length = 0;
  const second = await s.svc.sync('alice', 'test');
  assert.equal(second.newGames, 1, 'the repeated game is not added twice');
  assert.ok(!s.fake.calls.some((c) => c.includes('2026/10')), 'a complete old month is not downloaded again');
  assert.ok(s.fake.calls.some((c) => c === 'player/alice/games/archives (etag)'), 'archives asked with their ETag');
  const next = await s.call('GET', `/api/account/games?username=alice&after=${page.body.next}`, undefined, v.token);
  assert.deepEqual(next.body.games.map((g: any) => g.url.split('/').pop()), ['c2']);
  s.fake.calls.length = 0;
  await s.svc.sync('alice', 'test');
  assert.ok(s.fake.calls.filter((c) => c.includes('/games/2026/')).every((c) => c.endsWith('(etag)')), 'unchanged months cost a 304');
  assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) - COUNT(DISTINCT game_id) AS n FROM games`))!.n), 0);
  assert.equal(monthEnd('2026/12'), Date.UTC(2027, 0, 1));
});

test('synchronisation resumes after an interruption (request budget, then a crash)', async () => {
  const s = await setup();
  const v = await verifyFlow(s); await v.verify();
  const part = await s.svc.sync('alice', 'test', 3);
  assert.equal(part.state, 'needed'); assert.equal(part.requests, 3);
  const me = await s.call('GET', '/api/account/me', undefined, v.token);
  assert.equal(me.body.links[0].sync.state, 'needed', 'started, not completed yet');
  // a crash in the middle: the lease expires and the next pass continues
  await s.db.run(`UPDATE profiles SET status = 'running', lease_until = ? WHERE username = 'alice'`, clock + 1000);
  assert.equal((await s.svc.sync('alice', 'test')).state, 'running', 'no second pass while one runs');
  clock += LIMITS.lease + 1001;
  const rest = await s.svc.sync('alice', 'test');
  assert.equal(rest.state, 'synced');
  assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM games`))!.n), 4, 'nothing lost, nothing twice');
  const runs = await s.db.all<{ status: string }>(`SELECT status FROM sync_runs ORDER BY id`);
  assert.deepEqual(runs.map((r) => r.status), ['partial', 'done']);
});

test('Chess.com errors and outages are reported, never hidden', async () => {
  const s = await setup();
  const v = await verifyFlow(s); await v.verify();
  s.fake.set500(true);
  const err = await s.svc.sync('alice', 'test');
  assert.equal(err.state, 'error'); assert.match(err.error!, /HTTP 500/);
  assert.equal((await s.call('GET', '/api/account/me', undefined, v.token)).body.links[0].sync.state, 'error');
  s.fake.set500(false); s.fake.setDown(true);
  const off = await s.call('POST', '/api/account/follow', { username: 'bob' }, v.token);
  assert.equal(off.status, 503); assert.equal(off.body.error, 'chesscom_unavailable');
  s.fake.setDown(false);
  assert.equal((await s.svc.sync('alice', 'test')).state, 'synced');
  assert.equal((await s.call('GET', '/api/account/me', undefined, v.token)).body.links[0].sync.state, 'synced');
  clock += LIMITS.staleAfter + 1;
  assert.equal((await s.call('GET', '/api/account/me', undefined, v.token)).body.links[0].sync.state, 'needed');
});

test('endpoint security: sessions, origins, limits, sizes, no internal identifiers', async () => {
  const s = await setup();
  assert.equal((await s.call('GET', '/api/account/me')).status, 401);
  assert.equal((await s.call('GET', '/api/account/me', undefined, 'not-a-real-token-but-long-enough-xx')).status, 401);
  const evil = await s.call('POST', '/api/account/follow', { username: 'alice' }, undefined, 'https://evil.example');
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  assert.equal((await s.call('OPTIONS', '/api/account/me', undefined, undefined, 'https://evil.example')).status, 403);
  const pre = await s.call('OPTIONS', '/api/account/me');
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal((await s.call('POST', '/api/account/follow', 'x'.repeat(5000))).status, 413);
  assert.equal((await s.call('POST', '/api/account/follow', '{bad')).status, 400);
  // challenges per address are limited
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await s.call('POST', '/api/account/challenges', { username: 'alice' }, undefined, ORIGIN, '9.9.9.9')).status;
  assert.equal(last, 429);
  const v = await verifyFlow(s, 'bob');
  await v.verify();
  const sync1 = await s.call('POST', '/api/account/sync', { username: 'bob' }, v.token);
  assert.equal(sync1.status, 200);
  assert.equal((await s.call('POST', '/api/account/sync', { username: 'bob' }, v.token)).status, 429, 'one manual sync per two minutes');
  assert.equal((await s.call('GET', '/api/account/games?username=alice', undefined, v.token)).status, 404, 'only linked profiles');
  const me = await s.call('GET', '/api/account/me', undefined, v.token);
  const text = JSON.stringify(me.body);
  const ids = await s.db.all<{ id: string }>(`SELECT id FROM accounts`);
  assert.ok(ids.every((r) => !text.includes(r.id)), 'account ids never leave the server');
  const tokens = await s.db.all<{ token_hash: string }>(`SELECT token_hash FROM sessions`);
  assert.ok(tokens.every((r) => r.token_hash !== v.token), 'tokens are stored hashed');
  assert.equal((await s.call('GET', '/api/account/oauth/chesscom')).status, 501);
  assert.equal((await s.call('GET', '/api/account/nope')).status, 404);
  assert.equal(MIGRATIONS.length, 1);
});

test('the Worker’s D1 adapter runs the same migrations and flows (D1 binding imitated on SQLite)', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { d1 } = await import('../server-account/sql');
  const raw = new DatabaseSync(':memory:');
  const statements: string[] = [];
  // the D1 binding API: prepare().bind().run()/all()/first(), one statement at a time
  const binding = {
    prepare: (sql: string) => ({ bind: (...v: unknown[]) => {
      statements.push(sql);
      if (/;\s*\S/.test(sql.trim().replace(/;\s*$/, ''))) throw new Error('D1 runs one statement per call');
      const st = raw.prepare(sql), args = v as (string | number | null)[];
      return { run: async () => ({ meta: { changes: Number(st.run(...args).changes) } }), all: async <T,>() => ({ results: st.all(...args).map((r) => ({ ...r })) as T[] }), first: async <T,>() => { const r = st.get(...args); return (r ? { ...r } : null) as T | null; } };
    } }),
    exec: async (sql: string) => { raw.exec(sql); },
  };
  const db = d1(binding);
  assert.equal(await migrate(db), MIGRATIONS.length);
  const fake = fakeChess();
  const svc = new AccountService({ db, chess: (budget) => new ChessCom({ fetch: fake.f, budget, minIntervalMs: 0 }), now: () => clock });
  const { token } = await svc.follow(null, 'alice');
  assert.ok(token);
  assert.equal((await svc.sync('alice', 'test')).state, 'synced');
  const id = await svc.authenticate(token!);
  assert.equal((await svc.me(id)).links[0].sync.games, 4);
  assert.ok(statements.length > 20);
});

test('cookie sessions: HttpOnly cookie, no token in the answer, protected against other sites', async () => {
  const s = await setup();
  const raw = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
    handle(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), s.svc, { origins: [ORIGIN], ip: '9.9.9.9' });
  const res = await raw('POST', '/api/account/follow', { origin: ORIGIN, 'content-type': 'application/json' }, { username: 'alice' });
  const body = await res.json() as Record<string, unknown>;
  assert.equal(body.token, undefined, 'the token is not readable by page scripts');
  const cookie = res.headers.get('set-cookie')!;
  assert.match(cookie, /^__Host-neuille_session=[A-Za-z0-9_-]{40,}; Path=\/; HttpOnly; Secure; SameSite=Lax/);
  const value = cookie.split(';')[0];
  assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  const me = await raw('GET', '/api/account/me', { origin: ORIGIN, cookie: value });
  assert.equal(me.status, 200);
  // a request that changes something, sent with the cookie but without an allowed origin, is refused
  assert.equal((await raw('POST', '/api/account/transfer', { cookie: value, 'content-type': 'application/json' })).status, 403);
  assert.equal((await raw('POST', '/api/account/transfer', { cookie: value, origin: 'https://evil.example', 'content-type': 'application/json' })).status, 403);
  // a form post (no JSON) is refused before anything happens
  assert.equal((await raw('POST', '/api/account/transfer', { cookie: value, origin: ORIGIN, 'content-type': 'text/plain' })).status, 415);
  // signing out everywhere ends every session and clears the cookie
  const out = await raw('POST', '/api/account/logout-all', { cookie: value, origin: ORIGIN, 'content-type': 'application/json' });
  assert.match(out.headers.get('set-cookie')!, /Max-Age=0/);
  assert.equal((await raw('GET', '/api/account/me', { origin: ORIGIN, cookie: value })).status, 401);
});

test('housekeeping removes expired sessions, codes and old rate windows', async () => {
  const s = await setup();
  await s.call('POST', '/api/account/follow', { username: 'alice' });
  clock += LIMITS.sessionTtl + 2 * 86_400_000;
  await s.svc.cleanup();
  for (const t of ['sessions', 'rate']) assert.equal((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n, 0, t);
});

test('deleting an account keeps the public games of a profile another account still follows, and only those', async () => {
  const s = await setup();
  const v = await verifyFlow(s);
  await v.verify();
  await s.svc.sync('alice', 'test');
  const other = await s.call('POST', '/api/account/follow', { username: 'alice' }, undefined, ORIGIN, '5.6.7.8');
  const before = Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM games`))!.n);
  assert.equal((await s.call('DELETE', '/api/account', undefined, v.token)).status, 200);
  assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM games`))!.n), before, 'still followed by the other account');
  const me = await s.call('GET', '/api/account/me', undefined, other.body.token);
  assert.equal(me.body.links[0].status, 'followed', 'the other account never inherits the proof');
  assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM links WHERE verified = 1`))!.n), 0);
  assert.equal((await s.call('DELETE', '/api/account', undefined, other.body.token)).status, 200);
  for (const t of ['games', 'profiles', 'accounts', 'sessions', 'links']) assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))!.n), 0, t);
});

test('a large month is written in a few statements and stays deduplicated', async () => {
  const s = await setup();
  s.fake.months.alice['2026/12'] = Array.from({ length: 45 }, (_, i) => s.fake.g(`big${i}`, Date.UTC(2026, 11, 1 + (i % 10)) / 1000));
  let statements = 0;
  const run = s.db.run.bind(s.db);
  s.db.run = (sql: string, ...p: unknown[]) => { if (/^INSERT INTO games/.test(sql)) statements++; return run(sql, ...p); };
  const v = await verifyFlow(s); await v.verify();
  const r = await s.svc.sync('alice', 'test');
  assert.equal(r.error, null);
  assert.equal(Number((await s.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM games WHERE game_id LIKE '%big%'`))!.n), 45);
  assert.ok(statements <= 6, `${statements} insert statements`);
  await s.db.run(`UPDATE months SET etag = NULL, complete = 0`);
  await s.db.run(`UPDATE profiles SET archives_etag = NULL`);
  assert.equal((await s.svc.sync('alice', 'test')).newGames, 0);
});
