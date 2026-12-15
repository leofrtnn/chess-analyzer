import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Analysis } from '../src/analysis/analyze';
import { engineCount } from '../src/engine/scheduler';
import { complete, eta, engineMajor, obsolete, plan, readCampaign, recordSpeed, writeCampaign, type Item } from '../src/analysis/campaign';

// a tiny localStorage for the persistence tests
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };

const A = (o: Partial<Analysis> = {}): Analysis => ({ version: 1, engine: 'Stockfish 19 Lite WASM', depth: 'standard', date: 0, stage: 'final', moves: [], reached: 14, ...o });
const items = (n: number, o: Partial<Item> = {}): Item[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, fp: `f${i}`, endTime: 1000 + i, status: 'pending', ...o }));
const C = { mode: 'standard' as const, redoErrors: false, redoObsolete: false };

test('a complete, compatible analysis is never redone; deeper modes deepen shallower ones', () => {
  assert.equal(complete(A(), 'standard'), true);
  assert.equal(complete(A({ depth: 'fast', reached: 10 }), 'standard'), false, 'fast analysis, standard campaign');
  assert.equal(complete(A({ depth: 'fast', reached: 10 }), 'fast'), true);
  assert.equal(complete(A({ depth: 'deep', reached: 18 }), 'standard'), true, 'deeper than asked');
  assert.equal(complete(A({ stage: 'partial', depth: 'fast', reached: 10 }), 'fast'), false, 'a pass in progress is not an analysis');
  // the fast mode ends on the quick pass: it must count as done, or the campaign analyses the same game forever
  assert.equal(complete(A({ stage: 'quick', depth: 'fast', reached: 10 }), 'fast'), true, 'fast campaign, fast result');
  assert.equal(complete(A({ stage: 'quick', depth: 'fast', reached: 10 }), 'standard'), false, 'standard campaign deepens it');
  assert.equal(complete(undefined, 'fast'), false);
});

test('obsolete analyses: old Stockfish, or a depth not reached on a slow device', () => {
  assert.equal(engineMajor('Stockfish 19 Lite WASM'), 19);
  assert.equal(obsolete(A({ engine: 'Stockfish 10' })), true);
  assert.equal(obsolete(A({ reached: 9 })), true);
  assert.equal(obsolete(A({ reached: undefined })), false, 'older analyses without the information are kept');
  assert.equal(obsolete(A()), false);
});

test('counts and queue: done, pending, running, errors, obsolete; each game once; open game first, then newest', () => {
  const list = [...items(6), { id: 'dup', fp: 'f0', endTime: 9999, status: 'pending' }];
  list[4].status = 'error'; list[4].error = 'boom';
  const results = new Map<string, Analysis>([['f0', A()], ['f1', A({ engine: 'Stockfish 10' })], ['f2', A({ depth: 'fast', reached: 10 })]]);
  const p = plan(list, results, C, new Set(['r3']), 'r2');
  assert.deepEqual(p.counts, { done: 1, pending: 2, running: 1, error: 1, obsolete: 1 });
  assert.equal(p.total, 6, 'the duplicate fingerprint is counted once');
  assert.deepEqual(p.queue.map((i) => i.id), ['r2', 'r5'], 'the game on screen first, then the newest');
  assert.deepEqual(p.errors.map((i) => i.id), ['r4']);
  const again = plan(list, results, { ...C, redoErrors: true, redoObsolete: true }, new Set(), undefined);
  assert.deepEqual(again.queue.map((i) => i.id).sort(), ['r1', 'r2', 'r3', 'r4', 'r5'].sort(), 'errors and obsolete only when asked');
});

test('thousands of games are planned quickly', () => {
  const list = items(5000), results = new Map<string, Analysis>();
  for (let i = 0; i < 5000; i += 2) results.set(`f${i}`, A());
  const t = Date.now(), p = plan(list, results, C, new Set(), 'r4999');
  assert.ok(Date.now() - t < 200);
  assert.equal(p.counts.done, 2500);
  assert.equal(p.queue.length, 2500);
  assert.equal(p.queue[0].id, 'r4999');
});

test('the campaign survives a reload; the old background setting becomes a campaign; speed gives an estimate', () => {
  store.clear();
  assert.equal(readCampaign(), null);
  store.set('background', 'fast');
  assert.equal(readCampaign()!.mode, 'standard', 'former automatic analysis kept, now in the deep mode');
  writeCampaign({ mode: 'standard', paused: true, started: 5, redoErrors: false, redoObsolete: true });
  assert.equal(store.has('background'), false);
  assert.deepEqual(readCampaign(), { mode: 'standard', paused: true, started: 5, redoErrors: false, redoObsolete: true });
  store.set('campaign', JSON.stringify({ mode: 'fast', paused: false, started: 7 }));
  assert.equal(readCampaign()!.mode, 'standard', 'a campaign left in the former fast mode goes on in the deep mode');
  writeCampaign(null);
  assert.equal(readCampaign(), null, 'cancelled');
  assert.equal(eta(10, 'standard', 2), null, 'no estimate before a few timed games');
  for (const ms of [4000, 6000, 5000]) recordSpeed('standard', ms);
  assert.equal(eta(10, 'standard', 2), 25000);
});

test('engines: one per core minus the page, fewer on phones and small-memory devices', () => {
  assert.equal(engineCount(2, false), 1);
  assert.equal(engineCount(8, false), 7);
  assert.equal(engineCount(16, false), 8);
  assert.equal(engineCount(8, true), 3);
  assert.equal(engineCount(4, true), 2);
  assert.equal(engineCount(2, true), 1);
  assert.equal(engineCount(8, false, 2), 2);
});
