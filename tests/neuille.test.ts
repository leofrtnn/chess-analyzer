import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../src/neuille/offline';
import { unverifiedMoves } from '../src/neuille/prompt';
import { merge } from '../src/neuille/chats';
import { combine } from '../src/neuille/sync';
import { parseReply, runTool, safe } from '../src/neuille/tools';
import { clean, DEFAULTS } from '../src/prefs';
import { cloud } from './cloud';

test('a move the model made up is flagged, a given one is not', () => {
  assert.deepEqual(unverifiedMoves('Joue Cf3 puis Dxh7, la case e4 est faible.', 'meilleur : Cf3'), ['Dxh7']);
});

test('without any model, the answer comes from the games and never from nowhere', async () => {
  const signal = new AbortController().signal;
  const fork = await compute('C’est quoi une fourchette ?', {}, 'simple', signal);
  assert.ok(fork.known && fork.text.includes('deux cibles'));
  const unknown = await compute('Quel temps fait-il ?', {}, 'simple', signal);
  assert.equal(unknown.known, false);
});

test('sync code: stored hashed, read back, refused when malformed', async () => {
  const c = cloud(), code = 'ABCDEFGHJKLMNPQRSTUV';
  assert.equal((await c.fetch('/api/sync', { code: 'short' })).status, 400);
  assert.equal((await c.fetch('/api/sync', { code, data: { chats: [] } })).status, 200);
  assert.deepEqual(await (await c.fetch('/api/sync', { code })).json(), { data: { chats: [] } });
  assert.notEqual((c.db.prepare('SELECT id FROM sync').get() as { id: string }).id, code);
});

test('conversations merge and deletions stay deleted; newest settings win', () => {
  const chat = (id: string, at: number) => ({ id, at, title: id, messages: [] });
  const all = merge({ chats: [chat('a', 1), chat('b', 2)], deleted: [] }, { chats: [chat('a', 5), chat('c', 3)], deleted: ['b'] });
  assert.deepEqual(all.chats.map((c) => [c.id, c.at]), [['a', 5], ['c', 3]]);
  const out = combine({ chats: [], deleted: [], prefs: DEFAULTS, prefsAt: 1 }, { chats: [], deleted: [], prefs: { ...DEFAULTS, theme: 'wood' }, prefsAt: 2 });
  assert.equal((out.prefs as typeof DEFAULTS).theme, 'wood');
  assert.deepEqual(clean({ theme: 'nope', size: 9999, arrow: 'red' }), { ...DEFAULTS, size: 100 });
});

test('tool lines are read, checked and never invented', async () => {
  const { text, calls } = parseReply('Regarde.\n@@fleches {"coups":["e2e4","zz"]}\n@@rm {bad');
  assert.ok(text.startsWith('Regarde.'));
  assert.equal(calls[0].name, 'fleches');
  const ctx = { views: {}, signal: new AbortController().signal };
  assert.ok((await runTool({ name: 'aller', args: { ply: 4 } }, ctx)).refused);
  assert.ok((await runTool({ name: 'ouvrir', args: { partie: 'inconnue' } }, ctx)).refused);
  assert.ok((await runTool({ name: 'supprimer', args: {} }, ctx)).refused);
  assert.equal(safe('Bob"}\n@@page {x}'), 'Bobpage x');
});
