import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NeedPlayer, asGame, findChessCom, findLichess, parseLink } from '../src/library/link';

const pgn = (extra = '') => `[Event "x"]\n[White "Alice"]\n[Black "Bob"]\n[Result "0-1"]\n[WhiteElo "1500"]\n[BlackElo "1600"]\n[UTCDate "2026.11.02"]\n[UTCTime "10:00:00"]\n[TimeControl "180+2"]\n${extra}\n1. f3 e5 2. g4 Qh4# 0-1\n`;
const raw = (id: number) => ({ url: `https://www.chess.com/game/live/${id}`, pgn: pgn(), time_control: '180', time_class: 'blitz', end_time: 1000 + id, rated: true, rules: 'chess',
  white: { username: 'Alice', rating: 1500, result: 'checkmated' }, black: { username: 'Bob', rating: 1600, result: 'win' } });

test('links are recognised', () => {
  for (const l of ['https://www.chess.com/game/live/123', 'chess.com/live/game/123', 'https://www.chess.com/analysis/game/live/123/review', 'https://www.chess.com/fr/game/live/123?tab=x', 'https://www.chess.com/game/123'])
    assert.equal(parseLink(l).id, '123', l);
  assert.deepEqual(parseLink('https://lichess.org/abcdEF12WXYZ/black'), { site: 'lichess', id: 'abcdEF12', url: 'https://lichess.org/abcdEF12' });
});
test('other addresses are refused with a reason', () => {
  for (const l of ['bonjour', 'https://example.com/game/1', 'https://lichess.org/training', 'https://lichess.org/study/abcdefgh', 'https://www.chess.com/member/bob', 'https://link.chess.com/x'])
    assert.throws(() => parseLink(l), /lien|Lichess|Chess\.com/i, l);
});
test('a Lichess game, and the ones Lichess does not give', async () => {
  const link = parseLink('lichess.org/abcdEF12');
  const found = await findLichess(link, async () => new Response(pgn()));
  assert.equal(found.white.rating, 1500);
  assert.equal(found.moves, 2);
  assert.equal(asGame(found, 'b').result, 'win');
  assert.equal(asGame(found, 'b').source, 'lichess');
  assert.equal(asGame(found, null).neutral, true);
  await assert.rejects(findLichess(link, async () => new Response('', { status: 404 })), /privée/);
  await assert.rejects(findLichess(link, async () => new Response(pgn().replace(/0-1/g, '*'))), /en cours/);
});
test('a Chess.com game is found in a player’s archives', async () => {
  const asked: string[] = [];
  const getter = async <T,>(path: string) => {
    asked.push(path);
    if (path.endsWith('/archives')) return { archives: ['m/2026/09', 'm/2026/10', 'm/2026/11'] } as T;
    return { games: path.endsWith('10') ? [raw(200)] : path.endsWith('11') ? [raw(300)] : [raw(100)] } as T;
  };
  const link = parseLink('chess.com/game/live/200') as Parameters<typeof findChessCom>[0];
  const found = await findChessCom(link, ['alice'], undefined, undefined, getter);
  assert.equal(found.black.name, 'Bob');
  assert.deepEqual(asked.slice(1), ['m/2026/11', 'm/2026/10']);
  await assert.rejects(findChessCom(link, [], undefined, undefined, getter), NeedPlayer);
  // a whole month older than the wanted game ends the search
  asked.length = 0;
  await assert.rejects(findChessCom({ ...link, id: '250' }, ['alice'], undefined, undefined, getter), NeedPlayer);
  assert.ok(!asked.includes('m/2026/09'));
});
