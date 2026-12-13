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
if (!ok) { console.error('SERVER ENGINE FAILED'); process.exit(1); }
console.log('SERVER ENGINE OK');
