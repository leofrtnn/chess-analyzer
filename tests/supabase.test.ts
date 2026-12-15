import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supabaseClient } from '../src/library/supabase';
import type { Analysis } from '../src/analysis/analyze';

const A = { version: 1, engine: 'E', depth: 'standard', date: 0, moves: [] } as unknown as Analysis;
const fp = (c: string) => c.repeat(32);

test('reads shared analyses by fingerprint and publishes through the database function, with the public key only', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const store = new Map<string, Analysis>([[fp('a'), A]]);
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('/rpc/publish_analysis')) { const b = JSON.parse(String(init!.body)); store.set(b.p_fp, b.p_analysis); return new Response('true'); }
    const wanted = decodeURIComponent(url).match(/fp=in\.\(([^)]*)\)/)![1].split(',');
    return new Response(JSON.stringify(wanted.filter((f) => store.has(f)).map((f) => ({ fp: f, analysis: store.get(f) }))));
  }) as typeof fetch;
  const db = supabaseClient({ url: 'https://p.supabase.co/', key: 'public-key' }, fake);
  const found = await db.lookup([fp('a'), fp('b'), 'not-a-fingerprint', fp('a')]);
  assert.deepEqual([...found.keys()], [fp('a')]);
  assert.equal(calls[0].url, `https://p.supabase.co/rest/v1/shared_analyses?select=fp,analysis&fp=in.(${fp('a')},${fp('b')})`, 'bad fingerprints never reach the query');
  assert.equal((calls[0].init!.headers as Record<string, string>).apikey, 'public-key');
  assert.equal(await db.publish(fp('b'), A), true);
  assert.ok(store.has(fp('b')));
});

test('a database that is down or refuses changes nothing', async () => {
  const down = (async () => { throw new Error('offline'); }) as typeof fetch;
  const db = supabaseClient({ url: 'https://p.supabase.co', key: 'k' }, down);
  assert.equal((await db.lookup([fp('a')])).size, 0);
  assert.equal(await db.publish(fp('a'), A), false);
  const refused = supabaseClient({ url: 'https://p.supabase.co', key: 'k' }, (async () => new Response('false')) as typeof fetch);
  assert.equal(await refused.publish(fp('a'), A), false);
});
