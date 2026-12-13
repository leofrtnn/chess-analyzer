// Real engine check of the server: the shipped Stockfish analyzes a game posted over HTTP.
import { resolve } from 'node:path';
import { createApp } from '../../server/app';
import { createProcessEngine } from '../../server/uci';

const app = createApp({ database: ':memory:', engine: () => createProcessEngine(resolve('public/engine/stockfish-19-lite-single.js')) });
const base = `http://localhost:${await app.start(0)}`;
await fetch(`${base}/api/games`, { method: 'POST', body: JSON.stringify({ games: ['1. f3 e5 2. g4 Qh4# 0-1'] }) });
for (let i = 0; i < 600 && app.db.one<{ status: string }>('SELECT status FROM jobs')!.status !== 'done'; i++) await new Promise((r) => setTimeout(r, 200));
const row = app.db.one<{ json: string }>('SELECT json FROM analyses');
const a = row && JSON.parse(row.json);
console.log('Engine:', a?.engine, '|', a?.moves.map((m: { san: string; category: string }) => `${m.san}:${m.category}`).join(' '));
const ok = /Stockfish/.test(a?.engine) && a.stage === 'final' && a.moves[2].category === 'blunder';
await app.close();
// the same engine must announce mate distances the way the app reads them
const engine = await createProcessEngine(resolve('public/engine/stockfish-19-lite-single.js'));
for (const [n, fen] of [[1, '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1'], [2, '7k/8/8/8/8/8/R7/1R4K1 w - - 0 1'], [3, '7k/8/8/8/8/R7/1R6/6K1 w - - 0 1']] as const) {
  const found = (await engine.search(fen, 18, 8000)).lines[0]?.mate;
  console.log(`Mate expected ${n}, engine says ${found}`);
  if (found === undefined || found < 1 || found > n) { console.error('SERVER ENGINE FAILED'); process.exit(1); }
}
engine.quit?.();
if (!ok) { console.error('SERVER ENGINE FAILED'); process.exit(1); }
console.log('SERVER ENGINE OK');
process.exit(0);
