import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VALUE, colorOf, inCheck, legalMoves, makeMove, parseFen, toUci, typeOf, type Position } from '../src/chess/chess';
import type { Engine } from '../src/engine/stockfish';
import { aggregate, anomaly, band, cellFor, comparable, METHOD_VERSION, quantile, THRESHOLDS, type ReferenceFile, type SideFacts } from '../src/references/model';
import { RateLimitedClient } from '../scripts/references/client';
import { analyse, buildReference, cadenceOf, claim, collect, fingerprint, hasher, shuffle, toRow, type RawGame } from '../scripts/references/pipeline';
import { redactor } from '../scripts/references/secrets';
import { acquire, acquireWaiting, d1Store, EXPECTED, inspect, migrate, MIGRATIONS, release, SCHEMA, sqliteStore } from '../scripts/references/store';
import { leaked } from '../scripts/references/run';

const UA = 'NeuilleChess-tests (+https://github.com/leofrtnn/chess-analyzer)';
const KEY = 'test-key-0123456789abcdef';
const NOW = 1_800_000_000_000;
const tmpDb = () => join(mkdtempSync(join(tmpdir(), 'ref-')), 'db.sqlite');
async function freshStore(file = tmpDb()) { const s = sqliteStore(file); await s.exec(SCHEMA); return s; }

/** A stand-in engine: material after the best reply, enough to exercise the real analysis code. */
function fakeEngine(name = 'Stockfish 19 Lite (test)', depthReached?: number): Engine {
  const material = (p: Position) => p.board.reduce((s, x) => (x && typeOf(x) !== 'k' ? s + VALUE[typeOf(x)] * 100 * (colorOf(x) === p.turn ? 1 : -1) : s), 0);
  return {
    name, stop: () => {}, quit: () => {},
    search: async (fen, depth, _ms, _sig, multipv = 2) => {
      const p = parseFen(fen);
      const ranked = legalMoves(p).map((m) => {
        const n = makeMove(p, m), replies = legalMoves(n);
        if (!replies.length) return { m, mate: inCheck(n) ? 1 : undefined, cp: 0 };
        return { m, mate: undefined as number | undefined, cp: -Math.max(...replies.map((r) => -material(makeMove(n, r)))) };
      }).sort((a, b) => (b.mate ?? 0) - (a.mate ?? 0) || b.cp - a.cp).slice(0, multipv);
      return { lines: ranked.map((r) => ({ depth: depthReached ?? depth, cp: r.mate ? undefined : r.cp, mate: r.mate, pv: [toUci(r.m)] })), best: ranked[0] ? toUci(ranked[0].m) : '(none)' };
    },
  };
}

const PGN = '[Event "Live Chess"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4 8. O-O Nxc3 9. bxc3 Bxc3 10. Qb3 d5 1-0';
let n = 0;
const raw = (o: Partial<RawGame> = {}, white = 'alice', black = 'bob', we = 1250, be = 1230): RawGame => ({
  url: `https://www.chess.com/game/live/${++n}`, pgn: PGN, time_control: '180', time_class: 'blitz', end_time: NOW / 1000 - 86400, rated: true, rules: 'chess',
  white: { username: white, rating: we, result: 'win' }, black: { username: black, rating: be, result: 'checkmated' }, ...o,
});

/** A fake Chess.com: a country list, archives, one month of games per player. */
function fakeApi(games: Record<string, RawGame[]>, players: string[]) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(String(url));
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    const u = String(url);
    if (u.includes('/country/')) return json({ players });
    const m = u.match(/\/player\/([^/]+)\/games\/archives$/);
    if (m) return games[m[1]] ? json({ archives: [`https://api.chess.com/pub/player/${m[1]}/games/2026/12`] }) : json({ message: 'not found' }, 404);
    const g = u.match(/\/player\/([^/]+)\/games\/\d{4}\/\d\d$/);
    if (g) return json({ games: games[g[1]] ?? [] });
    return json({}, 404);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const fastClient = (f: typeof fetch) => new RateLimitedClient({ userAgent: UA, fetch: f, minIntervalMs: 0, sleep: async () => {} });
const cfg = { countries: ['FR'], maxPlayers: 10, gamesPerPlayer: 3, targetPerCell: 1000, maxAgeDays: 120, monthsBack: 2, deadline: NOW + 1e9 };

test('collect: keeps only usable games, stores hashes and moves, never usernames', async () => {
  const store = await freshStore();
  const games = {
    alice: [raw(), raw({ rules: 'chess960' }), raw({ rated: false }), raw({ time_class: 'daily', time_control: '1/86400' }), raw({ pgn: '1. e4 e5 1-0' }), raw({ end_time: NOW / 1000 - 400 * 86400 })],
    bob: [raw({}, 'carol', 'bob', 1500, 1490)],
  };
  const { f } = fakeApi(games, ['alice', 'bob', 'ghost']);
  const s = await collect({ store, client: fastClient(f), hash: hasher(KEY), cfg, seed: 1, run: 't', now: () => NOW });
  assert.equal(s.added, 2);
  assert.equal(s.players, 3);
  for (const reason of ['variante', 'non classée', 'différé ou cadence inconnue', 'partie trop courte', 'trop ancienne']) assert.equal(s.rejected[reason], 1, reason);
  const dump = JSON.stringify(await store.all(`SELECT * FROM ref_games`)) + JSON.stringify(await store.all(`SELECT * FROM ref_players`));
  for (const name of ['alice', 'bob', 'carol', 'ghost']) assert.ok(!dump.includes(name), `${name} must not be stored`);
  const [row] = await store.all<{ moves: string; cadence: string; white_elo: number }>(`SELECT moves, cadence, white_elo FROM ref_games ORDER BY white_elo`);
  assert.match(row.moves, /^e4 e5 Nf3 Nc6/);
  assert.ok(!row.moves.includes('Event'), 'no PGN headers kept');
  assert.equal(row.cadence, 'blitz');
});

test('collect: quotas stop filling a full band', async () => {
  const store = await freshStore();
  const games = { alice: [raw(), raw(), raw()] };
  const { f } = fakeApi(games, ['alice']);
  const s = await collect({ store, client: fastClient(f), hash: hasher(KEY), cfg: { ...cfg, targetPerCell: 1 }, seed: 1, run: 't', now: () => NOW });
  assert.equal(s.added, 1);
  assert.equal(s.rejected['tranche déjà remplie'], 2);
});

test('deduplication: a game reached through both players is stored once, and a second run adds nothing', async () => {
  const store = await freshStore();
  const g = raw();
  const { f } = fakeApi({ alice: [g], bob: [g] }, ['alice', 'bob']);
  const a = await collect({ store, client: fastClient(f), hash: hasher(KEY), cfg, seed: 1, run: 't1', now: () => NOW });
  assert.equal(a.added, 1); assert.equal(a.duplicates, 1);
  const b = await collect({ store, client: fastClient(f), hash: hasher(KEY), cfg, seed: 2, run: 't2', now: () => NOW });
  assert.equal(b.added, 0); assert.equal(b.players, 0, 'players already sampled are skipped');
  assert.equal((await store.all(`SELECT fp FROM ref_games`)).length, 1);
  assert.equal(fingerprint('https://www.chess.com/game/live/7'), fingerprint('http://chess.com/game/live/7/'));
});

test('cadences and bands', () => {
  assert.equal(cadenceOf({ time_control: '60' }), 'bullet');
  assert.equal(cadenceOf({ time_control: '180+2' }), 'blitz');
  assert.equal(cadenceOf({ time_control: '600' }), 'rapid');
  assert.equal(cadenceOf({ time_control: '1/86400' }), null);
  assert.equal(cadenceOf({ time_class: 'blitz', time_control: '600' }), 'blitz', 'Chess.com’s own class wins');
  assert.deepEqual([band(799).label, band(800).label, band(1399).label, band(2400).label, band(3000).label], ['moins de 800', '800–999', '1200–1399', '2400 et plus', '2400 et plus']);
});

const fact = (o: Partial<SideFacts>): SideFacts => ({ fp: `f${n++}`, player: 'p', color: 'w', rating: 1250, opponentRating: 1240, cadence: 'blitz', date: 1, result: 'win', moves: 30, accuracy: 80, errors: 1, blunders: 0, inaccuracies: 2, cpLoss: 40, quality: 70, phases: [85, 80, null], engine: 'E', depth: 14, method: METHOD_VERSION, ...o });

test('statistics: one weight per player, medians and quartiles, a cap on games per player', () => {
  // 30 players at 70..99 accuracy, plus one player with 50 games at 10 %
  const rows = Array.from({ length: 30 }, (_, i) => Array.from({ length: 7 }, () => fact({ player: `p${i}`, accuracy: 70 + i, color: i % 2 ? 'w' : 'b' }))).flat();
  rows.push(...Array.from({ length: 50 }, () => fact({ player: 'heavy', accuracy: 10 })));
  const { cells, excluded } = aggregate(rows, 'E', 14);
  const c = cells.find((x) => x.cadence === 'blitz' && x.band === '1200' && x.color === 'all')!;
  assert.equal(c.players, 31);
  assert.equal(c.games, 210 + THRESHOLDS.maxGamesPerPlayer, 'the heavy player brings only 10 games');
  assert.equal(excluded['joueur surreprésenté'], 40);
  const sorted = [10, ...Array.from({ length: 30 }, (_, i) => 70 + i)];
  assert.equal(c.metrics.accuracy!.median, quantile(sorted, 0.5));
  assert.equal(c.metrics.accuracy!.q1, quantile(sorted, 0.25));
  assert.equal(c.reliable, true);
  assert.ok(c.metrics.regularity, 'regularity from players with 3 games or more');
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
});

test('thresholds: small cells are never shown, and the site needs a validated file', () => {
  const rows = Array.from({ length: 10 }, (_, i) => fact({ player: `p${i}` }));
  const { cells } = aggregate(rows, 'E', 14);
  const c = cells.find((x) => x.color === 'all')!;
  assert.equal(c.reliable, false);
  assert.deepEqual(c.reasons, ['10 joueurs sur 30 requis', '10 parties sur 200 requises']);
  const file = { validated: true, cells } as unknown as ReferenceFile;
  assert.match((cellFor(file, 1250, 'blitz') as { missing: string }).missing, /Données insuffisantes/);
  assert.match((cellFor({ ...file, validated: false }, 1250, 'blitz') as { missing: string }).missing, /pas encore validée/);
  assert.match((cellFor(null, 1250, 'blitz') as { missing: string }).missing, /en cours de constitution/);
  assert.match((cellFor(file, null, 'blitz') as { missing: string }).missing, /Aucun classement/);
  const big = aggregate(Array.from({ length: 300 }, (_, i) => fact({ player: `p${i % 40}` })), 'E', 14).cells;
  assert.ok('cell' in cellFor({ ...file, cells: big }, 1300, 'blitz'));
});

test('missing and abnormal data are excluded with a reason', () => {
  assert.equal(anomaly(fact({ accuracy: null }), 'E', 14), 'précision invalide');
  assert.equal(anomaly(fact({ accuracy: 140 }), 'E', 14), 'précision invalide');
  assert.equal(anomaly(fact({ moves: 3 }), 'E', 14), 'partie trop courte');
  assert.equal(anomaly(fact({ rating: 0 }), 'E', 14), 'classement anormal');
  assert.equal(anomaly(fact({ rating: 100, opponentRating: 100 }), 'E', 14), null, 'the Chess.com floor is a real rating');
  assert.equal(anomaly(fact({ cpLoss: -5 }), 'E', 14), 'perte anormale');
  assert.equal(anomaly(fact({}), 'E', 14), null);
  const r = toRow({ ...raw(), white: { username: 'a', rating: 0, result: 'win' } }, hasher(KEY));
  assert.equal(r, 'classement manquant');
  assert.equal(toRow({ ...raw(), pgn: undefined }, hasher(KEY)), 'sans PGN');
});

test('Stockfish versions: other engines, depths or methods never mix', () => {
  assert.equal(anomaly(fact({ engine: 'Stockfish 10' }), 'E', 14), 'autre moteur ou profondeur');
  assert.equal(anomaly(fact({ depth: 10 }), 'E', 14), 'autre moteur ou profondeur');
  assert.equal(anomaly(fact({ method: 0 }), 'E', 14), 'autre méthode');
  const method = { engine: 'E', depth: 14, depthKey: 'standard', methodVersion: 1, note: '' };
  const a = (o: object) => ({ version: 1, engine: 'E', depth: 'standard', date: 0, moves: [], stage: 'final', ...o }) as never;
  assert.equal(comparable(a({}), method), null);
  assert.match(comparable(a({ engine: 'Stockfish 10' }), method)!, /moteur différent/);
  assert.match(comparable(a({ depth: 'fast' }), method)!, /profondeur différente/);
  assert.match(comparable(a({ stage: 'quick' }), method)!, /provisoire/);
});

test('analysis, interruption and resumption: the same code as the site, nothing lost, nothing done twice', async () => {
  const store = await freshStore();
  const { f } = fakeApi({ alice: [raw(), raw(), raw()] }, ['alice']);
  await collect({ store, client: fastClient(f), hash: hasher(KEY), cfg, seed: 1, run: 't', now: () => NOW });
  // a run that dies holding a game: its lease expires and the game is taken again
  const held = await claim(store, NOW);
  assert.ok(held);
  assert.notEqual((await claim(store, NOW))!.fp, held!.fp, 'a leased game is not handed out twice');
  // stop after one game (budget), then resume
  const first = await analyse({ store, engines: [fakeEngine()], deadline: NOW + 1e12, maxGames: 1, now: () => NOW + 30 * 60000 });
  assert.equal(first.analysed, 1); assert.equal(first.stoppedBy, 'nombre de parties atteint');
  const rest = await analyse({ store, engines: [fakeEngine(), fakeEngine()], deadline: NOW + 1e12, maxGames: 10, now: () => NOW + 30 * 60000 });
  assert.equal(rest.analysed, 2);
  const states = await store.all<{ status: string; n: number }>(`SELECT status, COUNT(*) n FROM ref_games GROUP BY status`);
  assert.deepEqual(states.map((s) => ({ ...s })), [{ status: 'done', n: 3 }]);
  assert.equal((await store.all(`SELECT * FROM ref_sides`)).length, 6, 'both sides of each game');
  const ref = await buildReference(store, { now: NOW });
  assert.equal(ref.totals.games, 3); assert.equal(ref.validated, false);
  assert.equal(ref.method.engine, 'Stockfish 19 Lite (test)'); assert.equal(ref.method.depth, 14);
  assert.ok(ref.cells.every((c) => !c.reliable), 'three games are never a reference');
  const again = await buildReference(store, { now: NOW, validatedDataset: ref.dataset });
  assert.equal(again.validated, true, 'validated only when the reviewed dataset is exactly this one');
});

test('analysis: failures are retried, then given up; shallow searches are counted', async () => {
  const store = await freshStore();
  const { f } = fakeApi({ alice: [raw()] }, ['alice']);
  await collect({ store, client: fastClient(f), hash: hasher(KEY), cfg, seed: 1, run: 't', now: () => NOW });
  const broken: Engine = { ...fakeEngine(), search: async () => { throw new Error('boom'); } };
  for (let i = 0; i < 3; i++) await analyse({ store, engines: [broken], deadline: NOW + 1e12, maxGames: 1, now: () => NOW });
  const [g] = await store.all<{ status: string; attempts: number; error: string }>(`SELECT status, attempts, error FROM ref_games`);
  assert.deepEqual([g.status, g.attempts, g.error], ['failed', 3, 'boom']);
  const store2 = await freshStore();
  await collect({ store: store2, client: fastClient(fakeApi({ alice: [raw()] }, ['alice']).f), hash: hasher(KEY), cfg, seed: 1, run: 't', now: () => NOW });
  const s = await analyse({ store: store2, engines: [fakeEngine('E', 9)], deadline: NOW + 1e12, maxGames: 1, now: () => NOW });
  assert.ok(s.shallow > 0);
});

test('simultaneous runs: one lock holder at a time, a dead holder is replaced', async () => {
  const store = await freshStore();
  assert.equal(await acquire(store, 'run-a', 60000, NOW), true);
  assert.equal(await acquire(store, 'run-b', 60000, NOW + 1000), false);
  assert.equal(await acquire(store, 'run-b', 60000, NOW + 120000), true, 'expired lease taken over');
  await release(store, 'run-b');
  assert.equal(await acquire(store, 'run-c', 60000, NOW + 130000), true);
});

test('persistence: a reopened database keeps games, sides and runs', async () => {
  const file = tmpDb();
  const a = await freshStore(file);
  await a.run(`INSERT INTO ref_runs (id, started, mode) VALUES ('r1', 1, 'pilot')`);
  a.close();
  const b = await freshStore(file);
  assert.deepEqual((await b.all<object>(`SELECT id, mode FROM ref_runs`)).map((r) => ({ ...r })), [{ id: 'r1', mode: 'pilot' }]);
});

test('secrets: a salt is required, hashes cannot be read back, logs are masked, nothing secret is in the repository', async () => {
  assert.throws(() => hasher(undefined), /REFERENCE_SALT/);
  assert.throws(() => hasher('short'), /REFERENCE_SALT/);
  const h = hasher(KEY);
  assert.equal(h('Alice'), h('alice'));
  assert.notEqual(h('alice'), hasher(KEY + 'x')('alice'), 'without the salt the hash cannot be recomputed');
  assert.match(h('alice'), /^[0-9a-f]{24}$/);
  const redact = redactor({ REFERENCE_SALT: KEY, CLOUDFLARE_API_TOKEN: 'tok-abcdefghijkl' });
  assert.equal(redact(`salt ${KEY} token tok-abcdefghijkl`), 'salt *** token ***');
  assert.throws(() => d1Store({}), /GitHub secrets/);
  let sent: RequestInit | undefined;
  const d1 = d1Store({ CLOUDFLARE_ACCOUNT_ID: 'acc', D1_DATABASE_ID: 'db', CLOUDFLARE_API_TOKEN: 'tok-secret-123456' }, (async (_u: string, init: RequestInit) => { sent = init; return new Response(JSON.stringify({ success: false, errors: [{ message: 'bad sql' }] }), { status: 400 }); }) as unknown as typeof fetch);
  await assert.rejects(d1.all('SELECT 1'), (e: Error) => /bad sql/.test(e.message) && !e.message.includes('tok-secret'));
  assert.equal((sent!.headers as Record<string, string>).Authorization, 'Bearer tok-secret-123456');
  // tracked files: no token, key or salt value
  const files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter((x) => /\.(ts|tsx|js|cjs|mjs|json|yml|md)$/.test(x));
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/(api[_-]?token|secret|salt)\s*[:=]\s*['"][A-Za-z0-9_\-]{20,}['"]/i.test(text), `possible secret in ${file}`);
    assert.ok(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text), `private key in ${file}`);
  }
  const wf = readFileSync('.github/workflows/references.yml', 'utf8');
  assert.ok(!/contents:\s*write/.test(wf), 'the workflow cannot write to the repository');
  assert.match(wf, /secrets\.CLOUDFLARE_API_TOKEN/);
});

test('rate limits: one request at a time, a pause between them, 429 honoured, non-public endpoints refused', async () => {
  let clock = 0, active = 0, peak = 0, hits = 0;
  const times: number[] = [];
  const f = (async () => {
    active++; peak = Math.max(peak, active); times.push(clock);
    await Promise.resolve(); active--;
    if (++hits === 2) return new Response('{}', { status: 429, headers: { 'retry-after': '7' } });
    return new Response('{"ok":1}', { status: 200 });
  }) as unknown as typeof fetch;
  const slept: number[] = [];
  const c = new RateLimitedClient({ userAgent: UA, fetch: f, minIntervalMs: 1000, now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; } });
  await Promise.all([c.get('https://api.chess.com/pub/a'), c.get('https://api.chess.com/pub/b'), c.get('https://api.chess.com/pub/c')]);
  assert.equal(peak, 1, 'never two requests at once');
  assert.ok(times.every((t, i) => i === 0 || t - times[i - 1] >= 1000), `spacing ${times}`);
  assert.ok(slept.includes(7000), 'Retry-After honoured');
  assert.equal(c.throttled, 1); assert.equal(c.requests, 4);
  await assert.rejects(c.get('https://www.chess.com/member/x'), /non-public/);
  assert.throws(() => new RateLimitedClient({ userAgent: 'bot', fetch: f }), /contact/);
  const gone = new RateLimitedClient({ userAgent: UA, fetch: (async () => new Response('', { status: 404 })) as unknown as typeof fetch, minIntervalMs: 0 });
  assert.equal(await gone.get('https://api.chess.com/pub/player/x'), null);
});

test('sampling order is reproducible from its seed', () => {
  assert.deepEqual(shuffle([1, 2, 3, 4, 5], 42), shuffle([1, 2, 3, 4, 5], 42));
  assert.notDeepEqual(shuffle([1, 2, 3, 4, 5, 6, 7, 8], 1), shuffle([1, 2, 3, 4, 5, 6, 7, 8], 2));
});

test('schema: migrations are applied once, recorded, and every table and index is there', async () => {
  const store = sqliteStore(tmpDb());
  const first = await migrate(store);
  assert.deepEqual(first, { version: MIGRATIONS.length, applied: [1] });
  assert.deepEqual(await migrate(store), { version: MIGRATIONS.length, applied: [] }, 'idempotent');
  const shape = await inspect(store);
  assert.deepEqual(shape.missing, []);
  for (const t of EXPECTED.tables) assert.ok(shape.tables.includes(t), t);
  // a database made by the first version (without ref_meta) is brought up to date without losing anything
  const old = sqliteStore(tmpDb());
  await old.exec(SCHEMA);
  await old.run(`INSERT INTO ref_runs (id, started, mode) VALUES ('old', 1, 'pilot')`);
  await migrate(old);
  assert.equal((await old.all(`SELECT id FROM ref_runs`)).length, 1);
  assert.deepEqual((await inspect(old)).missing, []);
});

test('usage: queries, rows read and written are counted', async () => {
  const store = await freshStore();
  const before = { ...store.usage };
  await store.run(`INSERT INTO ref_runs (id, started, mode) VALUES ('a', 1, 'run'), ('b', 2, 'run')`);
  await store.all(`SELECT * FROM ref_runs`);
  assert.equal(store.usage.rowsWritten - before.rowsWritten, 2);
  assert.equal(store.usage.rowsRead - before.rowsRead, 2);
  let meta = 0;
  const d1 = d1Store({ CLOUDFLARE_ACCOUNT_ID: 'a', D1_DATABASE_ID: 'b', CLOUDFLARE_API_TOKEN: 'c' }, (async () => { meta++; return new Response(JSON.stringify({ success: true, result: [{ results: [{ n: 1 }], meta: { rows_read: 5, rows_written: 1, size_after: 40960, changes: 1 } }] }), { status: 200 }); }) as unknown as typeof fetch);
  await d1.all('SELECT 1');
  assert.deepEqual(d1.usage, { queries: 1, rowsRead: 5, rowsWritten: 1, sizeBytes: 40960 });
  assert.equal(meta, 1);
});

test('collect: stops at the requested number of new games', async () => {
  const store = await freshStore();
  const { f } = fakeApi({ alice: [raw(), raw(), raw()], bob: [raw(), raw()] }, ['alice', 'bob']);
  const s = await collect({ store, client: fastClient(f), hash: hasher(KEY), cfg: { ...cfg, maxNewGames: 2 }, seed: 1, run: 't', now: () => NOW });
  assert.equal(s.added, 2);
  assert.equal((await store.all(`SELECT fp FROM ref_games`)).length, 2);
});

test('lock: a run waits for a killed run’s lock to expire, then goes on', async () => {
  const store = await freshStore();
  assert.equal(await acquire(store, 'killed', 50), true);
  let waited = 0;
  const ok = await acquireWaiting(store, 'next', 60000, 10000, () => {}, async () => { waited++; await new Promise((r) => setTimeout(r, 60)); });
  assert.equal(ok, true); assert.ok(waited >= 1);
  assert.equal(await acquireWaiting(store, 'third', 60000, 0, () => {}), false, 'no waiting when asked not to');
});

test('logs: collection never writes a username; the final check finds them if they leak', async () => {
  const store = await freshStore();
  const lines: string[] = [];
  const { f } = fakeApi({ alice: [raw({}, 'alice', 'bob')], bob: [raw({}, 'carol', 'bob')] }, ['alice', 'bob']);
  const client = new RateLimitedClient({ userAgent: UA, fetch: f, minIntervalMs: 0, sleep: async () => {}, log: (m) => lines.push(m) });
  await collect({ store, client, hash: hasher(KEY), cfg, seed: 1, run: 't', now: () => NOW, log: (m) => lines.push(m) });
  const text = lines.join('\n');
  assert.equal(leaked(['alice', 'bob', 'carol'], text), 0);
  assert.equal(leaked(['alice', 'bob'], 'joueur alice retenu'), 1);
  assert.equal(leaked(['bob'], 'bobsleigh'), 0, 'whole words only');
});

test('Cloudflare: one token is enough; the account is found and the database created once', async () => {
  const { resolveD1 } = await import('../scripts/references/cloudflare');
  const calls: string[] = [];
  let exists = false;
  const f = (async (url: string, init?: RequestInit) => {
    const u = String(url).replace('https://api.cloudflare.com/client/v4', '');
    calls.push(`${init?.method ?? 'GET'} ${u}`);
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer tok-0123456789');
    const ok = (result: unknown) => new Response(JSON.stringify({ success: true, result }), { status: 200 });
    if (u === '/user/tokens/verify') return ok({ status: 'active' });
    if (u.startsWith('/accounts?')) return ok([{ id: 'abc123', name: 'mine' }]);
    if (u.startsWith('/accounts/abc123/d1/database?')) return ok(exists ? [{ uuid: 'db-1', name: 'neuillechess' }] : []);
    if (u === '/accounts/abc123/d1/database' && init?.method === 'POST') { exists = true; return ok({ uuid: 'db-1' }); }
    return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }), { status: 403 });
  }) as unknown as typeof fetch;
  const first = await resolveD1({ CLOUDFLARE_API_TOKEN: 'tok-0123456789' }, { name: 'neuillechess', create: true }, f);
  assert.deepEqual(first, { account: 'abc123', database: 'db-1', created: true, tokenStatus: 'active' });
  const second = await resolveD1({ CLOUDFLARE_API_TOKEN: 'tok-0123456789' }, { name: 'neuillechess', create: true }, f);
  assert.equal(second.created, false, 'found, not created twice');
  await assert.rejects(resolveD1({}, { name: 'x', create: true }, f), /seule configuration/);
  await assert.rejects(resolveD1({ CLOUDFLARE_API_TOKEN: 'tok-0123456789', CLOUDFLARE_ACCOUNT_ID: 'zzz' }, { name: 'n', create: false }, f), (e: Error) => /Authentication error/.test(e.message) && !e.message.includes('tok-0123456789'));
});
