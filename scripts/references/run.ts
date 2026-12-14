/**
 * Runs the reference pipeline. Used by .github/workflows/references.yml, never by the site.
 *   tsx scripts/references/run.ts --pilot references/pilot.json --out out/   (throw-away SQLite, small sample)
 *   tsx scripts/references/run.ts --store d1 --out out/ [--no-collect]        (persistent D1 database, needs secrets)
 *   tsx scripts/references/run.ts --store sqlite:file.db --aggregate-only --out out/
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createProcessEngine } from '../../server/uci';
import { RateLimitedClient } from './client';
import { analyse, buildReference, collect, hasher } from './pipeline';
import { redactor } from './secrets';
import { acquire, d1Store, release, SCHEMA, sqliteStore, type Store } from './store';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const flag = (name: string) => args.includes(name);
const out = opt('--out') ?? 'out';
const engineFile = opt('--engine') ?? 'public/engine/stockfish-19-lite-single.js';

const redact = redactor(process.env);

async function main() {
  await mkdir(out, { recursive: true });
  const logFile = join(out, 'journal.txt');
  const log = (m: string) => { const line = redact(`${new Date().toISOString()} ${m}`); console.log(line); void appendFile(logFile, line + '\n'); };
  const config = JSON.parse(await readFile('references/config.json', 'utf8'));
  const pilotFile = opt('--pilot');
  const pilot = pilotFile ? JSON.parse(await readFile(pilotFile, 'utf8')) : null;
  const cfg = { ...config, ...(pilot ?? {}) };
  const started = Date.now(), deadline = started + Number(opt('--budget') ?? cfg.budgetMinutes) * 60000;
  const run = process.env.GITHUB_RUN_ID ? `gh-${process.env.GITHUB_RUN_ID}` : `local-${started}`;

  let store: Store;
  const kind = pilot ? `sqlite:${join(out, 'pilot.db')}` : opt('--store') ?? 'd1';
  if (kind === 'd1') store = d1Store(process.env);
  else store = sqliteStore(kind.slice(7));
  await store.exec(SCHEMA);
  // the pilot's database is thrown away: a salt drawn for this run only makes its hashes useless afterwards
  const salt = process.env.REFERENCE_SALT || (pilot ? randomBytes(24).toString('hex') : undefined);
  if (pilot && !process.env.REFERENCE_SALT) log('Pilote : sel tiré pour cette exécution seulement, jamais enregistré.');

  const owner = `${run}-${randomBytes(4).toString('hex')}`;
  if (!(await acquire(store, owner, Number(cfg.budgetMinutes) * 60000 + 30 * 60000))) { log('Une autre exécution tient le verrou : arrêt sans rien faire.'); return; }
  const summary: Record<string, unknown> = { run, store: store.kind, pilot: !!pilot, started };
  try {
    await store.run(`INSERT INTO ref_runs (id, started, mode) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING`, [run, started, pilot ? 'pilot' : 'run']);
    if (!flag('--aggregate-only') && !flag('--no-collect')) {
      const hash = hasher(salt);
      const client = new RateLimitedClient({ userAgent: cfg.userAgent, minIntervalMs: cfg.minIntervalMs, log });
      const seed = Number(process.env.GITHUB_RUN_ID ?? started) % 2 ** 31;
      const countries = pilot ? cfg.countries : (await import('./pipeline')).shuffle(cfg.countries as string[], seed).slice(0, cfg.countriesPerRun);
      const collectDeadline = started + (deadline - started) * 0.3;
      log(`Collecte : pays ${countries.join(', ')}, au plus ${cfg.maxPlayers} joueurs, ${cfg.gamesPerPlayer} parties par joueur.`);
      summary.collect = await collect({ store, client, hash, seed, run, log, cfg: { countries, maxPlayers: cfg.maxPlayers, gamesPerPlayer: cfg.gamesPerPlayer, targetPerCell: cfg.targetPerCell, maxAgeDays: cfg.maxAgeDays, monthsBack: cfg.monthsBack, deadline: collectDeadline } });
      log(`Collecte terminée : ${JSON.stringify(summary.collect)}`);
    }
    if (!flag('--aggregate-only')) {
      const engines = await Promise.all(Array.from({ length: Number(cfg.workers) }, () => createProcessEngine(engineFile)));
      log(`Moteur : ${engines[0].name}, ${engines.length} processus.`);
      try { summary.analyse = await analyse({ store, engines, deadline: deadline - 5 * 60000, maxGames: Number(cfg.maxGames), log }); }
      finally { for (const e of engines) e.quit(); }
      log(`Analyse terminée : ${JSON.stringify(summary.analyse)}`);
    }
    const validated = JSON.parse(await readFile('references/validated.json', 'utf8')).dataset ?? undefined;
    const ref = await buildReference(store, { validatedDataset: validated });
    const states = await store.all<{ status: string; n: number }>(`SELECT status, COUNT(*) AS n FROM ref_games GROUP BY status`);
    summary.database = Object.fromEntries(states.map((s) => [s.status, s.n]));
    summary.reference = { dataset: ref.dataset, validated: ref.validated, totals: ref.totals, reliableCells: ref.cells.filter((c) => c.reliable).length, cells: ref.cells.length };
    await writeFile(join(out, 'elo-bands.json'), JSON.stringify(ref, null, 1));
    const lines = ref.cells.filter((c) => c.color === 'all').map((c) => `| ${c.cadence} | ${c.bandLabel} | ${c.players} | ${c.games} | ${c.metrics.accuracy ? c.metrics.accuracy.median.toFixed(1) : '—'} | ${c.reliable ? 'oui' : c.reasons.join(', ')} |`);
    const report = [`# Références par tranche Elo, exécution ${run}`, '', `Moteur : ${ref.method.engine}, profondeur ${ref.method.depth}. Jeu de données ${ref.dataset} (${ref.validated ? 'validé' : 'non validé'}).`, `Parties : ${ref.totals.games}, côtés : ${ref.totals.sides}, joueurs : ${ref.totals.players}. Exclus : ${JSON.stringify(ref.totals.excluded)}.`, '', '| Cadence | Tranche | Joueurs | Parties | Précision médiane | Fiable |', '|---|---|---|---|---|---|', ...lines, ''].join('\n');
    await writeFile(join(out, 'rapport.md'), report);
    console.log(report);
    await store.run(`UPDATE ref_runs SET finished = ?, summary = ? WHERE id = ?`, [Date.now(), JSON.stringify(summary), run]);
  } catch (e) {
    summary.error = redact((e as Error).stack ?? String(e));
    log(`ERREUR : ${summary.error}`);
    process.exitCode = 1;
  } finally {
    summary.finished = Date.now();
    await writeFile(join(out, 'resume.json'), redact(JSON.stringify(summary, null, 1)));
    await release(store, owner);
    store.close();
  }
}
void main();
