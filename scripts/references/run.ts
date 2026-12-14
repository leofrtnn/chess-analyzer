/**
 * Runs the reference pipeline. Used by .github/workflows/references.yml, never by the site.
 * The request file says what to do:  { "mode": "check" | "pilot" | "run", "config": {...overrides}, "collect": true }
 *   check: secrets, database, schema, persistence; nothing collected
 *   pilot: throw-away SQLite database, small sample
 *   run:   persistent D1 database, within the limits of the request
 * Locally: tsx scripts/references/run.ts --request file.json --out out [--store sqlite:file.db]
 */
import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createProcessEngine } from '../../server/uci';
import { RateLimitedClient } from './client';
import { analyse, buildReference, collect, hasher, shuffle } from './pipeline';
import { redactor, SECRET_NAMES } from './secrets';
import { infrastructure, resolveD1 } from './cloudflare';
import { acquireWaiting, d1Store, inspect, migrate, release, sqliteStore, type Store } from './store';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const out = opt('--out') ?? 'out';
const engineFile = opt('--engine') ?? 'public/engine/stockfish-19-lite-single.js';
// the salt may also come from the database: it joins the masked values as soon as it is read
const hidden: string[] = [];
const base = redactor(process.env);
const redact = (t: string) => hidden.reduce((x, v) => x.split(v).join('***'), base(t));
const LOCK_TTL = 10 * 60000;

async function main() {
  await mkdir(out, { recursive: true });
  const logFile = join(out, 'journal.txt');
  const log = (m: string) => { const line = redact(`${new Date().toISOString()} ${m}`); console.log(line); void appendFile(logFile, line + '\n'); };
  const request = JSON.parse(await readFile(opt('--request') ?? 'references/request.json', 'utf8')) as { mode: 'check' | 'pilot' | 'run'; config?: Record<string, unknown>; collect?: boolean; why?: string; createDatabase?: boolean };
  const cfg = { ...JSON.parse(await readFile('references/config.json', 'utf8')), ...(request.config ?? {}) };
  const mode = request.mode;
  const started = Date.now(), deadline = started + Number(cfg.budgetMinutes) * 60000;
  const run = process.env.GITHUB_RUN_ID ? `gh-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT ?? 1}` : `local-${started}`;
  const summary: Record<string, unknown> = { run, mode, started, limits: cfg };
  log(`Exécution ${run}, mode ${mode}.${request.why ? ` ${request.why}` : ''}`);

  // 1. secrets: present or not, never their value or length
  const secrets = Object.fromEntries([...SECRET_NAMES, 'CLOUDFLARE_ACCOUNT_ID', 'D1_DATABASE_ID'].map((k) => [k, process.env[k] ? 'présent' : 'absent']));
  summary.secrets = secrets;
  log(`Secrets : ${Object.entries(secrets).map(([k, v]) => `${k} ${v}`).join(', ')}.`);

  // usernames seen during this run stay in memory only, to check afterwards that none reached a log or a report
  const seen = new Set<string>();
  let store: Store | null = null, owner = '', beat: NodeJS.Timeout | undefined;
  try {
    const kind = mode === 'pilot' ? `sqlite:${join(out, 'pilot.db')}` : opt('--store') ?? 'd1';
    if (kind === 'd1') {
      const r = await resolveD1(process.env, { name: String(cfg.d1Name ?? 'neuillechess'), create: mode === 'check' || request.createDatabase === true, log });
      summary.cloudflare = { tokenStatus: r.tokenStatus, databaseCreated: r.created };
      if (mode === 'check') {
        const infra = await infrastructure(process.env, r.account, 'neuillechess.com');
        log(`Infrastructure : ${Object.entries(infra).map(([k, v]) => `${k} = ${v}`).join(' · ')}.`);
        (summary as Record<string, unknown>).infrastructure = infra;
      }
      store = d1Store({ ...process.env, CLOUDFLARE_ACCOUNT_ID: r.account, D1_DATABASE_ID: r.database });
    } else store = sqliteStore(kind.slice(7));
    const t0 = Date.now();
    await store.all(`SELECT 1 AS ok`);
    summary.database = { kind: store.kind, reachableMs: Date.now() - t0 };
    log(`Base ${store.kind} accessible (${Date.now() - t0} ms).`);
    const m = await migrate(store);
    const shape = await inspect(store);
    summary.schema = { version: m.version, applied: m.applied, ...shape };
    log(`Schéma version ${m.version}${m.applied.length ? ` (appliquées : ${m.applied.join(', ')})` : ' (déjà à jour)'} · tables : ${shape.tables.join(', ')} · index : ${shape.indexes.join(', ')}${shape.missing.length ? ` · MANQUANT : ${shape.missing.join(', ')}` : ''}.`);
    if (shape.missing.length) throw new Error(`Schéma incomplet : ${shape.missing.join(', ')}`);

    owner = `${run}-${randomBytes(4).toString('hex')}`;
    if (!(await acquireWaiting(store, owner, LOCK_TTL, mode === 'check' ? 0 : 12 * 60000, log))) { log('Une autre exécution tient le verrou : arrêt sans rien faire.'); summary.stoppedBy = 'verrou'; owner = ''; return; }
    beat = setInterval(() => { void store!.run(`UPDATE ref_locks SET until = ? WHERE name = 'pipeline' AND owner = ?`, [Date.now() + LOCK_TTL, owner]).catch(() => undefined); }, 2 * 60000);
    const before = await counts(store);
    summary.before = before;
    const previous = await store.all<{ id: string; mode: string; started: number; finished: number | null }>(`SELECT id, mode, started, finished FROM ref_runs ORDER BY started`);
    summary.previousRuns = previous;
    log(`Avant : ${JSON.stringify(before)} · exécutions précédentes enregistrées : ${previous.length}${previous.length ? ` (dernière : ${previous.at(-1)!.id}, ${previous.at(-1)!.finished ? 'terminée' : 'interrompue'})` : ''}.`);
    await store.run(`INSERT INTO ref_runs (id, started, mode) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING`, [run, started, mode]);

    if (mode !== 'check') {
      if (request.collect !== false) {
        const salt = process.env.REFERENCE_SALT || (mode === 'pilot' ? randomBytes(24).toString('hex') : await storedSalt(store));
        const base = hasher(salt);
        const hash = (u: string) => { seen.add(u.toLowerCase()); return base(u); };
        const client = new RateLimitedClient({ userAgent: cfg.userAgent, minIntervalMs: cfg.minIntervalMs, log });
        const seed = Number(process.env.GITHUB_RUN_ID ?? started) % 2 ** 31;
        const countries = Array.isArray(request.config?.countries) ? cfg.countries : shuffle(cfg.countries as string[], seed).slice(0, cfg.countriesPerRun);
        log(`Collecte : pays ${countries.join(', ')}, au plus ${cfg.maxPlayers} joueurs, ${cfg.gamesPerPlayer} parties par joueur, ${cfg.maxNewGames ?? '∞'} nouvelles parties.`);
        summary.collect = await collect({ store, client, hash, seed, run, log, cfg: { countries, maxPlayers: cfg.maxPlayers, maxNewGames: cfg.maxNewGames, gamesPerPlayer: cfg.gamesPerPlayer, targetPerCell: cfg.targetPerCell, maxAgeDays: cfg.maxAgeDays, monthsBack: cfg.monthsBack, deadline: started + (deadline - started) * 0.3 } });
        log(`Collecte terminée : ${JSON.stringify(summary.collect)}`);
      }
      const engines = await Promise.all(Array.from({ length: Number(cfg.workers) }, () => createProcessEngine(engineFile)));
      log(`Moteur : ${engines[0].name}, ${engines.length} processus.`);
      try { summary.analyse = await analyse({ store, engines, deadline: deadline - 5 * 60000, maxGames: Number(cfg.maxGames), log }); }
      finally { for (const e of engines) e.quit(); }
      log(`Analyse terminée : ${JSON.stringify(summary.analyse)}`);
    }

    const after = await counts(store);
    summary.after = after;
    log(`Après : ${JSON.stringify(after)}`);
    const validated = JSON.parse(await readFile('references/validated.json', 'utf8')).dataset ?? undefined;
    const ref = await buildReference(store, { validatedDataset: validated });
    summary.reference = { dataset: ref.dataset, validated: ref.validated, totals: ref.totals, reliableCells: ref.cells.filter((c) => c.reliable).length, cells: ref.cells.length };
    await writeFile(join(out, 'elo-bands.json'), JSON.stringify(ref, null, 1));
    const lines = ref.cells.filter((c) => c.color === 'all').map((c) => `| ${c.cadence} | ${c.bandLabel} | ${c.players} | ${c.games} | ${c.metrics.accuracy ? c.metrics.accuracy.median.toFixed(1) : '—'} | ${c.metrics.errors ? c.metrics.errors.median.toFixed(2) : '—'} | ${c.metrics.blunders ? c.metrics.blunders.median.toFixed(2) : '—'} | ${c.metrics.cpLoss ? c.metrics.cpLoss.median.toFixed(0) : '—'} | ${c.reliable ? 'oui' : c.reasons.join(', ')} |`);
    const report = [`# Références par tranche Elo, exécution ${run} (${mode})`, '', `Moteur : ${ref.method.engine || '—'}, profondeur ${ref.method.depth}. Jeu de données ${ref.dataset} (${ref.validated ? 'validé' : 'non validé'}).`,
      `Parties : ${ref.totals.games}, côtés : ${ref.totals.sides}, joueurs : ${ref.totals.players}. Exclus : ${JSON.stringify(ref.totals.excluded)}.`, '',
      '| Cadence | Tranche | Joueurs | Parties | Précision (méd.) | Erreurs+gaffes/partie (méd.) | Gaffes/partie (méd.) | Perte cp (méd.) | Fiable |', '|---|---|---|---|---|---|---|---|---|', ...lines, ''].join('\n');
    await writeFile(join(out, 'rapport.md'), report);
    console.log(report);
    await store.run(`UPDATE ref_runs SET finished = ?, summary = ? WHERE id = ?`, [Date.now(), JSON.stringify({ collect: summary.collect, analyse: summary.analyse, after }), run]);
  } catch (e) {
    summary.error = redact((e as Error).message ?? String(e));
    log(`ERREUR : ${summary.error}`);
    process.exitCode = 1;
  } finally {
    if (beat) clearInterval(beat);
    if (store) {
      if (owner) await release(store, owner).catch(() => undefined);
      summary.usage = store.usage;
      log(`Volumes ${store.kind} pour cette exécution : ${store.usage.queries} requêtes, ${store.usage.rowsRead} lignes lues, ${store.usage.rowsWritten} lignes écrites${store.usage.sizeBytes !== null ? `, taille de la base ${(store.usage.sizeBytes / 1024).toFixed(0)} Ko` : ''}.`);
      store.close();
    }
    summary.finished = Date.now();
    summary.minutes = +((Date.now() - started) / 60000).toFixed(1);
    const text = redact(JSON.stringify(summary, null, 1));
    // last check: no username of this run and no secret in what is kept
    const journal = await readFile(logFile, 'utf8').catch(() => '');
    const leaks = leaked([...seen], journal + text);
    const secretLeak = [...SECRET_NAMES.map((k) => process.env[k]), ...hidden].some((v) => !!v && v.length >= 8 && (journal + text).includes(v));
    log(`Contrôle des journaux : ${seen.size} pseudos vus en mémoire, ${leaks} retrouvé(s) dans le journal ou le résumé, secret retrouvé : ${secretLeak ? 'OUI' : 'non'}.`);
    if (leaks || secretLeak) process.exitCode = 1;
    await writeFile(join(out, 'resume.json'), text);
  }
}

/** How many of these usernames appear as a whole word in the text (kept apart so that it can be tested). */
export function leaked(names: string[], text: string) {
  const lower = text.toLowerCase();
  return names.filter((u) => u.length >= 3 && new RegExp(`(^|[^a-z0-9_-])${u.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9_-]|$)`).test(lower)).length;
}

/** Without a REFERENCE_SALT secret, the salt is drawn once and kept in the database, so that no person has to create it. */
async function storedSalt(store: Store) {
  const [row] = await store.all<{ value: string }>(`SELECT value FROM ref_meta WHERE key = 'salt'`);
  if (row) { hidden.push(row.value); return row.value; }
  const salt = randomBytes(32).toString('hex');
  await store.run(`INSERT INTO ref_meta (key, value) VALUES ('salt', ?) ON CONFLICT(key) DO NOTHING`, [salt]);
  const [kept] = await store.all<{ value: string }>(`SELECT value FROM ref_meta WHERE key = 'salt'`);
  hidden.push(kept.value);
  return kept.value;
}

async function counts(store: Store) {
  const one = async (sql: string) => Number((await store.all<{ n: number }>(sql))[0]?.n ?? 0);
  const status = await store.all<{ status: string; n: number }>(`SELECT status, COUNT(*) AS n FROM ref_games GROUP BY status`);
  return {
    games: await one(`SELECT COUNT(*) AS n FROM ref_games`),
    duplicatesInTable: await one(`SELECT COUNT(*) - COUNT(DISTINCT fp) AS n FROM ref_games`),
    byStatus: Object.fromEntries(status.map((s) => [s.status, Number(s.n)])),
    retried: await one(`SELECT COUNT(*) AS n FROM ref_games WHERE attempts > 1`),
    sides: await one(`SELECT COUNT(*) AS n FROM ref_sides`),
    playersSampled: await one(`SELECT COUNT(*) AS n FROM ref_players`),
    distinctPlayersInGames: await one(`SELECT COUNT(*) AS n FROM (SELECT white AS p FROM ref_games UNION SELECT black FROM ref_games)`),
    doneWithoutTwoSides: await one(`SELECT COUNT(*) AS n FROM ref_games g WHERE g.status = 'done' AND (SELECT COUNT(*) FROM ref_sides s WHERE s.fp = g.fp) <> 2`),
  };
}
if (process.argv[1]?.endsWith('run.ts')) void main();
