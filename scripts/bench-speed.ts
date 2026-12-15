/**
 * Measures, with the real Stockfish, how long the analysis of a few games takes:
 *  - before: shallow preview pass then the deep pass, with the former number of engines;
 *  - direct pass only (what "Analyser toutes mes parties" now does), same engines;
 *  - direct pass with the new number of engines.
 * Games are made by Stockfish playing itself (depth 6, a random move among its three best), so they look like real games.
 * Usage: npx tsx scripts/bench-speed.ts [games=4]
 */
import { cpus } from 'node:os';
import { createProcessEngine } from '../server/uci';
import { analyzeProgressive } from '../src/analysis/progressive';
import { memoryCache } from '../src/analysis/position';
import { createScheduler, engineCount, PRIORITY } from '../src/engine/scheduler';
import { START_FEN, fromUci, makeMove, parseFen, toFen, toSan, legalMoves } from '../src/chess/chess';
import { parsePgn } from '../src/chess/pgn';
import type { Engine } from '../src/engine/stockfish';
import type { Analysis } from '../src/analysis/analyze';
import { spotCheck } from '../src/library/verify';

const FILE = 'public/engine/stockfish-19-lite-single.js';
const N = Number(process.argv[2] ?? 4), cores = cpus().length;

async function selfPlay(engine: Engine, seed: number) {
  let rand = seed;
  const next = () => ((rand = (rand * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let p = parseFen(START_FEN);
  const san: string[] = [];
  for (let ply = 0; ply < 90 && legalMoves(p).length; ply++) {
    const r = await engine.search(toFen(p), 6, 1000, undefined, 3);
    const lines = r.lines.filter(Boolean), pick = lines[Math.floor(next() * lines.length)] ?? lines[0];
    const m = fromUci(p, pick.pv[0]);
    if (!m) break;
    san.push(`${ply % 2 ? '' : `${ply / 2 + 1}. `}${toSan(p, m)}`);
    p = makeMove(p, m);
  }
  return `[White "A"]\n[Black "B"]\n[Result "*"]\n\n${san.join(' ')} *`;
}

async function time(label: string, engines: number, direct: boolean, pgns: string[], multipv = 2) {
  const pool = await Promise.all(Array.from({ length: engines }, () => createProcessEngine(FILE)));
  let i = 0;
  const scheduler = createScheduler(async () => pool[i++ % pool.length], engines, memoryCache(), multipv);
  const t0 = Date.now();
  // two games at a time, as the page does
  const list = pgns.map((p) => parsePgn(p));
  let reached = 0;
  const analyses: Analysis[] = [];
  for (let k = 0; k < list.length; k += 2) {
    const done = await Promise.all(list.slice(k, k + 2).map((g) => analyzeProgressive(scheduler, g, 'standard', () => undefined, { priority: PRIORITY.background, direct })));
    analyses.push(...done);
    reached += done.reduce((s, a) => s + (a.reached ?? 0), 0);
  }
  const ms = Date.now() - t0;
  for (const e of pool) e.quit();
  console.log(`${label.padEnd(52)} ${(ms / 1000).toFixed(1)} s  (${(ms / list.length / 1000).toFixed(1)} s par partie, profondeur médiane ${(reached / list.length).toFixed(1)})`);
  last = analyses;
  return ms;
}
let last: Analysis[] = [];

const player = await createProcessEngine(FILE);
console.log(`Moteur : ${player.name} · ${cores} cœurs · ${N} parties`);
const pgns: string[] = [];
for (let s = 1; s <= N; s++) pgns.push(await selfPlay(player, s * 7919));
player.quit();
console.log(`Coups par partie : ${pgns.map((p) => parsePgn(p).moves.length).join(', ')}`);
const old = Math.max(1, Math.min(3, cores - 1)), now = engineCount(cores, false);
const a = await time(`avant : passe rapide + approfondie, 3 lignes, ${old} moteur(s)`, old, false, pgns, 3);
const b = await time(`passe approfondie seule, 3 lignes, ${old} moteur(s)`, old, true, pgns, 3);
const c = await time(`passe approfondie seule, 2 lignes, ${now} moteur(s)`, now, true, pgns, 2);
console.log(`Gain : ×${(a / b).toFixed(2)} sans la passe rapide, ×${(a / c).toFixed(2)} en tout (2 lignes et ${now} moteur(s)).`);

// cost of the number of lines (MultiPV) asked at depth 14, on the positions of the first two games, one engine
const fens = pgns.slice(0, 2).flatMap((p) => parsePgn(p).moves.map((m) => m.fenAfter));
for (const mpv of [1, 2, 3]) {
  const e = await createProcessEngine(FILE);
  const t0 = Date.now();
  let depth = 0;
  for (const f of fens) depth += (await e.search(f, 14, 2000, undefined, mpv)).lines[0]?.depth ?? 0;
  e.quit();
  console.log(`MultiPV ${mpv} : ${((Date.now() - t0) / fens.length).toFixed(0)} ms par position (profondeur moyenne ${(depth / fens.length).toFixed(1)})`);
}

// an analysis received from someone else is checked on a few positions: honest ones must pass, quickly
{
  const e = await createProcessEngine(FILE);
  const check = createScheduler(async () => e, 1, memoryCache());
  let ok = 0;
  const t0 = Date.now();
  const reasons: string[] = [];
  for (const a of last) if (await spotCheck(a, (fen) => check.search(fen, 'standard', PRIORITY.background), Math.random, (r) => reasons.push(r))) ok++;
  console.log(`Écarts : ${reasons.join(', ') || 'aucun'}`);
  e.quit();
  console.log(`Vérification d'analyses reçues : ${ok}/${last.length} acceptées, ${((Date.now() - t0) / last.length / 1000).toFixed(1)} s par partie (1 moteur)`);
}
