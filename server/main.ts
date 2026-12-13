import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { DepthKey } from '../src/analysis/analyze';
import { createApp } from './app';
import { createProcessEngine } from './uci';

const env = process.env;
const database = resolve(env.DATABASE_PATH ?? 'data/neuillechess.sqlite');
mkdirSync(dirname(database), { recursive: true });
const stockfish = env.STOCKFISH_PATH ?? resolve('public/engine/stockfish-19-lite-single.js');
const app = createApp({
  database, engine: () => createProcessEngine(stockfish), workers: Number(env.WORKERS) || 1,
  depth: (['fast', 'standard', 'deep'].includes(env.DEPTH ?? '') ? env.DEPTH : 'standard') as DepthKey, origin: env.ALLOWED_ORIGIN ?? '*',
});
const port = await app.start(Number(env.PORT) || 8787);
console.log(`NeuilleChess server on :${port} · engine ${stockfish} · ${app.recovered} interrupted job(s) resumed`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void app.close().then(() => process.exit(0)));
