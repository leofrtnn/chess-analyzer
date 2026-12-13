import assert from 'node:assert/strict';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app';
import { createProcessEngine } from '../server/uci';
import { memoryCache, positionKey } from '../src/analysis/position';
import { analyzeProgressive } from '../src/analysis/progressive';
import { parsePgn } from '../src/chess/pgn';
import { PRIORITY, createScheduler } from '../src/engine/scheduler';
import { fingerprint, readPgnText, splitPgn } from '../src/library/pgnfile';
import { toImportedGame } from '../src/library/import';
import { record } from '../src/stats/stats';
import { fakeEngine } from './fake';

const game = (white: string, black: string, moves: string, result: string) => `[Event "t"]\n[White "${white}"]\n[Black "${black}"]\n[Date "2026.12.01"]\n[Result "${result}"]\n\n${moves} ${result}\n`;
const FOOL = game('Alice', 'Bob', '1. f3 e5 2. g4 Qh4#', '0-1');
const SCHOLAR = game('Alice', 'Carol', '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#', '1-0');
const wait = async (check: () => boolean | Promise<boolean>) => { for (let i = 0; i < 400; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timeout'); };

test('splits several games, reports bad ones and skips duplicates', () => {
  assert.equal(splitPgn(FOOL + SCHOLAR).length, 2);
  assert.equal(splitPgn('1. e4 e5 1-0\n\n1. d4 d5 0-1').length, 2);
  const r = readPgnText([FOOL, SCHOLAR, FOOL, game('x', 'y', '1. e4 Ke3', '*')].join('\n'));
  assert.equal(r.games.length, 2);
  assert.equal(r.duplicates, 1);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].message, /Ke3/);
});

test('fingerprint ignores formatting but not moves or players', () => {
  const noisy = FOOL.replace('1. f3 e5', '1. f3 {[%clk 0:03:00]} 1... e5!? ; comment\n').replace('[Event "t"]', '[Event "other"]');
  assert.equal(fingerprint(noisy), fingerprint(FOOL));
  assert.notEqual(fingerprint(FOOL.replace('Bob', 'Dan')), fingerprint(FOOL));
});

test('unfinished imports are accepted and left out of the win rate', () => {
  const r = readPgnText(game('Alice', 'Bob', '1. e4 e5', '*'));
  assert.equal(r.games[0].unfinished, true);
  assert.equal(record([toImportedGame(r.games[0], 'alice')]).total, 0);
  const black = toImportedGame(readPgnText(FOOL).games[0], 'bob');
  assert.deepEqual([black.color, black.result, black.opponent], ['b', 'win', 'Alice']);
});

test('position keys keep castling and real en passant rights apart, and ignore move numbers', () => {
  const base = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  assert.notEqual(positionKey(base), positionKey(base.replace('KQkq', 'Qkq')));
  assert.notEqual(positionKey(base), positionKey(base.replace(' w ', ' b ')));
  assert.equal(positionKey(base), positionKey(base.replace('0 1', '12 40')));
  const ep = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
  assert.notEqual(positionKey(ep), positionKey(ep.replace('d6', '-')));
  const noCapture = '4k3/8/8/3p4/8/8/8/4K3 w - d6 0 2';
  assert.equal(positionKey(noCapture), positionKey(noCapture.replace('d6', '-')));
});

test('two-phase analysis publishes a usable result first, then reuses the cache', async () => {
  const log: { fen: string; depth: number }[] = [];
  const scheduler = createScheduler(fakeEngine(log), 2, memoryCache());
  const stages: string[] = [];
  const parsed = parsePgn(SCHOLAR);
  const final = await analyzeProgressive(scheduler, parsed, 'standard', (a, p) => stages.push(`${a.stage}:${p.phase}`));
  assert.equal(final.stage, 'final');
  assert.equal(final.moves.length, 7);
  assert.ok(stages[0].startsWith('partial:quick'));
  assert.ok(stages.includes('quick:deep'));
  const searched = log.length;
  await analyzeProgressive(scheduler, parsed, 'standard', () => {});
  assert.equal(log.length, searched, 'a second analysis must come entirely from the cache');
  scheduler.quit();
});

test('an interactive request interrupts background work, which then finishes', async () => {
  const log: { fen: string; depth: number }[] = [];
  const scheduler = createScheduler(fakeEngine(log, 200), 1, memoryCache());
  const order: string[] = [];
  const slow = scheduler.search('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'standard', PRIORITY.background).then(() => order.push('background'));
  await wait(() => log.length === 1);
  await scheduler.search('4k3/8/8/8/8/8/3P4/4K3 w - - 0 1', 'fast', PRIORITY.interactive).then(() => order.push('interactive'));
  await slow;
  assert.deepEqual(order, ['interactive', 'background']);
  assert.equal(scheduler.stats.preemptions, 1);
  scheduler.quit();
});

test('server: one analysis per game, shared by both players, statistics never count twice', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nc-'));
  const app = createApp({ database: join(dir, 'db.sqlite'), engine: fakeEngine(), depth: 'standard' });
  const base = `http://localhost:${await app.start(0)}`;
  const post = (games: string[]) => fetch(`${base}/api/games`, { method: 'POST', body: JSON.stringify({ games }) }).then((r) => r.json() as Promise<{ added: number; analyses: object }>);
  assert.equal((await post([FOOL, SCHOLAR])).added, 2);
  assert.equal((await post([FOOL])).added, 0);
  const stats = () => fetch(`${base}/api/stats/global`).then((r) => r.json() as Promise<{ games: number; analyzed: number; queued: number; accuracyGames: number; results: { white: number; black: number } }>);
  await wait(async () => (await stats()).queued === 0);
  const s = await stats();
  assert.deepEqual([s.games, s.analyzed, s.accuracyGames, s.results.white, s.results.black], [2, 2, 4, 1, 1]);
  const again = await post([FOOL]);
  assert.equal(Object.keys(again.analyses)[0], fingerprint(FOOL));
  assert.equal((await fetch(`${base}/api/analysis/${fingerprint(FOOL)}`)).status, 200);
  assert.equal((await fetch(`${base}/api/games`, { method: 'POST', body: '{"games":"x"}' })).status, 400);
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('server: an interrupted job is resumed after a restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nc-'));
  const file = join(dir, 'db.sqlite');
  const first = createApp({ database: file, engine: fakeEngine([], 500) });
  const base = `http://localhost:${await first.start(0)}`;
  await fetch(`${base}/api/games`, { method: 'POST', body: JSON.stringify({ games: [SCHOLAR] }) });
  assert.equal(first.db.one<{ status: string }>('SELECT status FROM jobs')!.status, 'running');
  await first.close();
  const second = createApp({ database: file, engine: fakeEngine() });
  await second.start(0);
  await wait(() => second.db.one<{ status: string }>('SELECT status FROM jobs')!.status === 'done');
  await second.close();
  await rm(dir, { recursive: true, force: true });
});

test('server engine speaks UCI to a child process', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nc-'));
  const script = join(dir, 'engine.cjs');
  await writeFile(script, `require('readline').createInterface({ input: process.stdin }).on('line', (l) => {
    if (l === 'uci') console.log('id name Echo\\nuciok'); if (l === 'isready') console.log('readyok');
    if (l.startsWith('go')) console.log('info depth 3 multipv 1 score cp 21 pv e2e4\\nbestmove e2e4'); if (l === 'quit') process.exit(0); });`);
  const engine = await createProcessEngine(script);
  const result = await engine.search('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 3, 100);
  assert.deepEqual([engine.name, result.best, result.lines[0].cp], ['Echo', 'e2e4', 21]);
  engine.quit();
  await rm(dir, { recursive: true, force: true });
});
