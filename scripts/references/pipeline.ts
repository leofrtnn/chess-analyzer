/**
 * The reference pipeline: sample public games, store them once, analyse them with the site's own code, aggregate by band.
 * Every step is incremental and can be stopped at any time: the database says what is left to do.
 */
import { createHash, createHmac } from 'node:crypto';
import { analyzeGame, DEPTHS } from '../../src/analysis/analyze';
import { parsePgn } from '../../src/chess/pgn';
import type { Engine } from '../../src/engine/stockfish';
import { aggregate, band, CADENCES, METHOD_VERSION, REF_DEPTH_KEY, sideFacts, THRESHOLDS, type Cadence, type ReferenceFile, type SideFacts } from '../../src/references/model';
import type { RateLimitedClient } from './client';
import type { Store } from './store';

export interface RawPlayer { username: string; rating: number; result: string; }
export interface RawGame { url: string; pgn?: string; time_control: string; time_class?: string; end_time: number; rated: boolean; rules: string; initial_setup?: string; white: RawPlayer; black: RawPlayer; }

/** Usernames are never stored: only a keyed hash, so that a player can be counted once without being identifiable. */
export function hasher(salt: string | undefined) {
  if (!salt || salt.length < 16) throw new Error('REFERENCE_SALT (16 characters or more) is required.');
  return (username: string) => createHmac('sha256', salt).update(username.trim().toLowerCase()).digest('hex').slice(0, 24);
}
export const fingerprint = (url: string) => createHash('sha256').update(`chess.com|${url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}`).digest('hex').slice(0, 32);

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export function cadenceOf(g: Pick<RawGame, 'time_class' | 'time_control'>): Cadence | null {
  if (g.time_class && (CADENCES as readonly string[]).includes(g.time_class)) return g.time_class as Cadence;
  if (g.time_class === 'daily' || g.time_control.includes('/')) return null;
  const [base, inc = '0'] = g.time_control.split('+'), total = Number(base) + 40 * Number(inc);
  if (!Number.isFinite(total)) return null;
  return total < 180 ? 'bullet' : total < 600 ? 'blitz' : 'rapid';
}

export interface Row { fp: string; played_at: number; cadence: Cadence; time_control: string; white: string; black: string; white_elo: number; black_elo: number; result: string; moves: string; }
/** Keeps only what the analysis and the statistics need. Returns the reason when a game is not usable. */
export function toRow(g: RawGame, hash: (u: string) => string): Row | string {
  if (g.rules !== 'chess') return 'variante';
  if (!g.rated) return 'non classée';
  if (!g.pgn) return 'sans PGN';
  const cadence = cadenceOf(g);
  if (!cadence) return 'différé ou cadence inconnue';
  if (g.initial_setup && g.initial_setup !== START) return 'position de départ modifiée';
  if (!(g.white?.rating > 0) || !(g.black?.rating > 0)) return 'classement manquant';
  const parsed = parsePgn(g.pgn, g.time_control);
  if (parsed.headers.SetUp === '1' || (parsed.headers.FEN && parsed.headers.FEN !== START)) return 'position de départ modifiée';
  if (parsed.moves.length < THRESHOLDS.minPlies) return 'partie trop courte';
  const res = parsed.headers.Result ?? (g.white.result === 'win' ? '1-0' : g.black.result === 'win' ? '0-1' : '1/2-1/2');
  if (!['1-0', '0-1', '1/2-1/2'].includes(res)) return 'résultat inconnu';
  return { fp: fingerprint(g.url), played_at: g.end_time, cadence, time_control: g.time_control, white: hash(g.white.username), black: hash(g.black.username), white_elo: g.white.rating, black_elo: g.black.rating, result: res, moves: parsed.moves.map((m) => m.san).join(' ') };
}

export interface CollectConfig { countries: string[]; maxPlayers: number; maxNewGames?: number; gamesPerPlayer: number; targetPerCell: number; maxAgeDays: number; monthsBack: number; deadline: number; }
export interface CollectSummary { requests: number; throttled: number; candidates: number; players: number; used: number; added: number; duplicates: number; rejected: Record<string, number>; stoppedBy: string; }

/** Deterministic shuffle, so that a run can be reproduced from its seed. */
export function shuffle<T>(list: T[], seed: number) {
  const a = [...list];
  let s = seed >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i--) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; const j = (s >>> 0) % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Side counts per cadence and band: the quotas follow what is still missing. */
async function cellCounts(store: Store) {
  const rows = await store.all<{ cadence: string; elo: number; n: number }>(`SELECT cadence, white_elo AS elo, 1 AS n FROM ref_games UNION ALL SELECT cadence, black_elo, 1 FROM ref_games`);
  const m = new Map<string, number>();
  for (const r of rows) { const k = `${r.cadence}|${band(r.elo).key}`; m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}

export async function collect(d: { store: Store; client: RateLimitedClient; hash: (u: string) => string; cfg: CollectConfig; seed: number; run: string; now?: () => number; log?: (m: string) => void }): Promise<CollectSummary> {
  const now = d.now ?? Date.now, log = d.log ?? (() => {});
  const s: CollectSummary = { requests: 0, throttled: 0, candidates: 0, players: 0, used: 0, added: 0, duplicates: 0, rejected: {}, stoppedBy: 'fin de la liste' };
  const counts = await cellCounts(d.store);
  const candidates: string[] = [];
  for (const c of d.cfg.countries) {
    const list = await d.client.get<{ players: string[] }>(`https://api.chess.com/pub/country/${encodeURIComponent(c)}/players`);
    candidates.push(...(list?.players ?? []));
  }
  const pool = shuffle([...new Set(candidates.map((u) => u.toLowerCase()))], d.seed);
  s.candidates = pool.length;
  const sampled = new Set((await d.store.all<{ player: string }>(`SELECT player FROM ref_players`)).map((r) => r.player));
  for (const user of pool) {
    if (s.players >= d.cfg.maxPlayers) { s.stoppedBy = 'nombre de joueurs atteint'; break; }
    if (d.cfg.maxNewGames !== undefined && s.added >= d.cfg.maxNewGames) { s.stoppedBy = 'nombre de parties atteint'; break; }
    if (now() > d.cfg.deadline) { s.stoppedBy = 'temps écoulé'; break; }
    const me = d.hash(user);
    if (sampled.has(me)) continue;
    s.players++;
    const enc = encodeURIComponent(user);
    const archives = await d.client.get<{ archives: string[] }>(`https://api.chess.com/pub/player/${enc}/games/archives`);
    const months = (archives?.archives ?? []).slice(-d.cfg.monthsBack).reverse();
    let taken = 0;
    const perCadence = new Map<string, number>();
    for (const month of months) {
      if (taken >= d.cfg.gamesPerPlayer) break;
      if (!month.startsWith('https://api.chess.com/pub/player/')) continue;
      const data = await d.client.get<{ games: RawGame[] }>(month);
      for (const g of [...(data?.games ?? [])].sort((a, b) => b.end_time - a.end_time)) {
        if (taken >= d.cfg.gamesPerPlayer || (d.cfg.maxNewGames !== undefined && s.added >= d.cfg.maxNewGames)) break;
        if (now() / 1000 - g.end_time > d.cfg.maxAgeDays * 86400) { s.rejected['trop ancienne'] = (s.rejected['trop ancienne'] ?? 0) + 1; continue; }
        const row = toRow(g, d.hash);
        if (typeof row === 'string') { s.rejected[row] = (s.rejected[row] ?? 0) + 1; continue; }
        // stratified quota: a band that is already full for this cadence gets no more games
        const mine = row.white === me ? row.white_elo : row.black_elo;
        if ((counts.get(`${row.cadence}|${band(mine).key}`) ?? 0) >= d.cfg.targetPerCell) { s.rejected['tranche déjà remplie'] = (s.rejected['tranche déjà remplie'] ?? 0) + 1; continue; }
        const r = await d.store.run(`INSERT INTO ref_games (fp, source, played_at, cadence, time_control, white, black, white_elo, black_elo, result, moves, added_at, run)
          VALUES (?, 'chess.com', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(fp) DO NOTHING`,
        [row.fp, row.played_at, row.cadence, row.time_control, row.white, row.black, row.white_elo, row.black_elo, row.result, row.moves, now(), d.run]);
        if (!r.changes) { s.duplicates++; continue; }
        taken++; s.added++;
        perCadence.set(row.cadence, (perCadence.get(row.cadence) ?? 0) + 1);
        for (const [elo] of [[row.white_elo], [row.black_elo]]) { const k = `${row.cadence}|${band(elo).key}`; counts.set(k, (counts.get(k) ?? 0) + 1); }
      }
    }
    await d.store.run(`INSERT INTO ref_players (player, sampled_at, outcome) VALUES (?, ?, ?) ON CONFLICT(player) DO NOTHING`, [me, now(), taken ? `${taken} partie(s)` : 'aucune partie retenue']);
    sampled.add(me);
    if (taken) s.used++;
    log(`joueur ${s.players}/${d.cfg.maxPlayers} : ${taken} partie(s) retenue(s)`);
  }
  s.requests = d.client.requests; s.throttled = d.client.throttled;
  return s;
}

export interface AnalyseSummary { analysed: number; failed: number; retried: number; shallow: number; stoppedBy: string; errors: string[]; }
/** Longer than one game's analysis (about 30 s), short enough for a stuck game to come back within the next run. */
export const LEASE_MS = 8 * 60 * 1000;
/** Takes one game to analyse. A game whose lease expired (a run that died) is taken again. */
export async function claim(store: Store, now: number) {
  const [row] = await store.all<Row & { attempts: number }>(`UPDATE ref_games SET status = 'running', lease_until = ?, attempts = attempts + 1
    WHERE fp = (SELECT fp FROM ref_games WHERE status = 'pending' OR (status = 'running' AND lease_until < ?) ORDER BY added_at, fp LIMIT 1)
    RETURNING fp, played_at, cadence, time_control, white, black, white_elo, black_elo, result, moves, attempts`, [now + LEASE_MS, now]);
  return row ?? null;
}

/** The analysis must reach the full depth at every position: the site's time cap is lifted, and shallower searches are counted. */
export function fullDepth(engine: Engine, depth: number, onShallow: () => void): Engine {
  return {
    get name() { return engine.name; }, quit: () => engine.quit(), stop: () => engine.stop(),
    search: async (fen, d, _maxMs, signal, multipv) => {
      const r = await engine.search(fen, d, 120000, signal, multipv);
      const reached = r.lines[0]?.depth ?? 0;
      if (reached < depth && r.lines[0]?.mate === undefined && r.lines.length) onShallow();
      return r;
    },
  };
}

export async function analyse(d: { store: Store; engines: Engine[]; deadline: number; maxGames: number; now?: () => number; log?: (m: string) => void }): Promise<AnalyseSummary> {
  const now = d.now ?? Date.now, log = d.log ?? (() => {});
  const s: AnalyseSummary = { analysed: 0, failed: 0, retried: 0, shallow: 0, stoppedBy: 'plus rien à analyser', errors: [] };
  const depth = DEPTHS[REF_DEPTH_KEY].depth;
  let started = 0;
  const worker = async (raw: Engine) => {
    const engine = fullDepth(raw, depth, () => s.shallow++);
    for (;;) {
      if (started >= d.maxGames) { s.stoppedBy = 'nombre de parties atteint'; return; }
      if (now() > d.deadline) { s.stoppedBy = 'temps écoulé'; return; }
      const g = await claim(d.store, now());
      if (!g) return;
      started++;
      try {
        const parsed = parsePgn(g.moves);
        const a = await analyzeGame(engine, parsed, REF_DEPTH_KEY, () => {});
        const side = (c: 'w' | 'b'): SideFacts => sideFacts(a, c, {
          fp: g.fp, player: c === 'w' ? g.white : g.black, rating: c === 'w' ? g.white_elo : g.black_elo, opponentRating: c === 'w' ? g.black_elo : g.white_elo,
          cadence: g.cadence, date: g.played_at, depth, result: g.result === '1/2-1/2' ? 'draw' : (g.result === '1-0') === (c === 'w') ? 'win' : 'loss',
        });
        for (const c of ['w', 'b'] as const) {
          const f = side(c);
          await d.store.run(`INSERT INTO ref_sides (fp, color, json, engine, depth, method) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(fp, color) DO UPDATE SET json = excluded.json, engine = excluded.engine, depth = excluded.depth, method = excluded.method`,
            [g.fp, c, JSON.stringify(f), f.engine, depth, METHOD_VERSION]);
        }
        await d.store.run(`UPDATE ref_games SET status = 'done', error = NULL, lease_until = 0 WHERE fp = ?`, [g.fp]);
        s.analysed++;
        log(`analysée ${s.analysed} (${parsed.moves.length} demi-coups)`);
      } catch (e) {
        const msg = (e as Error).message.slice(0, 300);
        const final = g.attempts >= 3;
        await d.store.run(`UPDATE ref_games SET status = ?, error = ?, lease_until = 0 WHERE fp = ?`, [final ? 'failed' : 'pending', msg, g.fp]);
        if (final) s.failed++; else s.retried++;
        s.errors.push(msg);
        log(`échec d’analyse (${final ? 'abandon' : 'sera réessayée'}) : ${msg}`);
        if (/exited|stopped responding|did not start/.test(msg)) return;
      }
    }
  };
  await Promise.all(d.engines.map(worker));
  return s;
}

/** Rebuilds every reference from the stored sides: cheap, so it is always done from scratch. */
export async function buildReference(store: Store, opts: { engine?: string; validatedDataset?: string; now?: number }): Promise<ReferenceFile> {
  const rows = await store.all<{ json: string }>(`SELECT json FROM ref_sides ORDER BY fp, color`);
  const facts = rows.map((r) => JSON.parse(r.json) as SideFacts);
  const engines = [...facts.reduce((m, f) => m.set(f.engine, (m.get(f.engine) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const engine = opts.engine ?? engines[0]?.[0] ?? '';
  const depth = DEPTHS[REF_DEPTH_KEY].depth;
  const { cells, excluded, kept } = aggregate(facts, engine, depth);
  const dataset = createHash('sha256').update(`${METHOD_VERSION}|${engine}|${depth}|` + kept.map((f) => `${f.fp}${f.color}`).sort().join(',')).digest('hex').slice(0, 16);
  const games = new Set(kept.map((f) => f.fp)).size;
  return {
    version: 1, generatedAt: opts.now ?? Date.now(), dataset, validated: !!opts.validatedDataset && opts.validatedDataset === dataset,
    source: 'Parties publiques Chess.com (API publique en lecture seule), classées, cadences bullet, blitz et rapide.',
    sampling: 'Joueurs tirés au hasard dans les listes publiques par pays, quotas par tranche et cadence, parties récentes ; chaque partie compte pour ses deux joueurs ; au plus 10 parties par joueur et par case ; chaque joueur pèse autant (médiane des moyennes par joueur). Échantillon non représentatif de tous les joueurs.',
    method: { engine, depth, depthKey: REF_DEPTH_KEY, methodVersion: METHOD_VERSION, note: 'Même code d’analyse et de classement des coups que le site. Différence : la profondeur 14 est atteinte à chaque position, alors que le site s’arrête après 2 s par position sur un appareil lent.' },
    totals: { games, sides: kept.length, players: new Set(kept.map((f) => f.player)).size, excluded },
    cells,
  };
}
