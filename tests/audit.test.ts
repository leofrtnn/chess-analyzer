import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnalyzedMove, Category, Phase } from '../src/analysis/analyze';
import { toGame, type Game, type RawGame } from '../src/api/chesscom';
import { fingerprint } from '../src/library/pgnfile';
import { comparableGroup } from '../src/stats/comparable';
import { tacticalChance } from '../src/stats/style';
import type { Analyzed } from '../src/stats/stats';
import { wrapped } from '../src/stats/wrapped';

const NOW = Date.UTC(2026, 11, 14) / 1000, DAY = 86400;
let id = 0;
const game = (daysAgo: number, o: Partial<Game> = {}): Game => ({ id: `a${id++}`, url: '', pgn: '', timeControl: '180', timeClass: 'blitz', endTime: NOW - daysAgo * DAY, rated: true, color: 'w', opponent: 'o', opponentRating: 1200, rating: 1200, result: 'win', termination: '', opening: 'x', ...o });
const an = (g: Game, cat: Category, depth: 'fast' | 'standard', stage: 'final' | 'quick' = 'final'): Analyzed => ({ game: g, analysis: { version: 1, engine: 'E', depth, date: 0, stage, moves: Array.from({ length: 60 }, (_, i) => ({ ply: i + 1, color: i % 2 ? 'b' : 'w', san: 'a3', uci: 'a2a3', bestUci: 'a2a3', bestSan: 'a3', category: i % 2 ? 'best' : cat, accuracy: i % 2 ? 100 : cat === 'best' ? 100 : 45, cpLoss: 0, phase: 'middlegame' as Phase, winBefore: 50, winAfter: 50, before: { cp: 0 }, after: { cp: 0 }, pv: [], altPv: [], from: 0, to: 0, fenBefore: '', fenAfter: '', missedMate: false, missedTactic: false } as AnalyzedMove)) } });

test('tactical chances are counted the same way whether found or missed', () => {
  const m = (o: Partial<AnalyzedMove>) => ({ bestSan: 'Nxe5', gap: 12, uci: 'a', bestUci: 'a', missedTactic: false, ...o }) as AnalyzedMove;
  assert.equal(tacticalChance(m({})), true, 'found, clear');
  assert.equal(tacticalChance(m({ uci: 'b', missedTactic: true })), true, 'missed, clear');
  assert.equal(tacticalChance(m({ gap: 5, uci: 'b', missedTactic: true })), false, 'missed but not clearly better: not a chance');
  assert.equal(tacticalChance(m({ gap: 5 })), false, 'found but not clearly better: not a chance either');
  assert.equal(tacticalChance(m({ bestSan: 'Nf3' })), false, 'quiet best move');
});

test('analyses made differently are never compared over time', () => {
  const early = Array.from({ length: 6 }, (_, i) => an(game(300 - i), 'mistake', 'fast'));
  const late = Array.from({ length: 18 }, (_, i) => an(game(200 - i * 5), 'best', 'standard'));
  const quick = an(game(10), 'best', 'standard', 'quick');
  const g = comparableGroup([...early, ...late, quick]);
  assert.equal(g.key, 'E|standard');
  assert.deepEqual(g.dropped, { provisional: 1, shallow: 0, otherMethod: 6 });
  const all = [...early, ...late, quick];
  const w = wrapped(all.map((a) => a.game), all, { key: 'all', label: 'Tout', from: 0, to: NOW });
  // depth-10 games full of mistakes must not make the depth-14 games look like progress
  assert.equal(w.progression!.early.accuracy, w.progression!.late.accuracy);
  assert.equal(w.progression!.early.n + w.progression!.late.n, 12);
});

test('a game synchronised by the account server and the same game read from Chess.com are one game', () => {
  const raw: RawGame = { url: 'https://www.chess.com/game/live/42', pgn: '[White "Alice"]\n[Black "bob"]\n[UTCDate "2026.12.01"]\n[UTCTime "10:00:00"]\n[Result "1-0"]\n\n1. e4 {[%clk 0:02:59]} 1... e5 {[%clk 0:02:58]} 2. Qh5 1-0',
    time_control: '180', time_class: 'blitz', end_time: NOW, rated: true, rules: 'chess', white: { username: 'Alice', rating: 1200, result: 'win' }, black: { username: 'bob', rating: 1190, result: 'checkmated' } } as RawGame;
  // what the server keeps and sends back (server-account/service.ts, slim)
  const fromServer = JSON.parse(JSON.stringify({ url: raw.url, end_time: raw.end_time, pgn: raw.pgn, time_class: raw.time_class, time_control: raw.time_control, rated: raw.rated, rules: raw.rules, white: raw.white, black: raw.black })) as RawGame;
  const a = toGame(raw, 'alice')!, b = toGame(fromServer, 'alice')!;
  assert.equal(a.id, b.id);
  assert.equal(fingerprint(a.pgn), fingerprint(b.pgn), 'the library deduplicates by this fingerprint');
  assert.equal(fingerprint(a.pgn), fingerprint(a.pgn.replace(/\{[^}]*\}/g, '').replace(/\n\n/, '\n\n ')), 'formatting does not change it');
});
