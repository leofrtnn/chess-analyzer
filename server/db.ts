/** Central database (SQLite, built into Node 22). One row per unique game; a game belongs to both of its players. */
import { DatabaseSync } from 'node:sqlite';
import type { Analysis } from '../src/analysis/analyze';
import type { CachedSearch, PositionCache } from '../src/analysis/position';
import type { ImportedPgn } from '../src/library/pgnfile';

export const PRIORITY_INTERACTIVE = 0, PRIORITY_BACKGROUND = 10;
export type JobStatus = 'queued' | 'running' | 'quick' | 'done' | 'error';

export function openDatabase(file: string) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS games (
      fp TEXT PRIMARY KEY, pgn TEXT NOT NULL, start_fen TEXT, moves TEXT NOT NULL, white TEXT, black TEXT, white_elo INTEGER, black_elo INTEGER,
      result TEXT, time_control TEXT, played_at TEXT, eco TEXT, opening TEXT, source TEXT, added_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS games_white ON games(white); CREATE INDEX IF NOT EXISTS games_black ON games(black);
    CREATE TABLE IF NOT EXISTS jobs (
      fp TEXT PRIMARY KEY REFERENCES games(fp), status TEXT NOT NULL, priority INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS jobs_next ON jobs(status, priority);
    CREATE TABLE IF NOT EXISTS analyses (
      fp TEXT PRIMARY KEY REFERENCES games(fp), engine TEXT, depth TEXT, stage TEXT, json TEXT NOT NULL,
      white_accuracy REAL, black_accuracy REAL, white_blunders INTEGER, black_blunders INTEGER, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS positions (key TEXT PRIMARY KEY, depth INTEGER NOT NULL, engine TEXT, json TEXT NOT NULL);
  `);
  const one = <T>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as T | undefined;
  const all = <T>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as T[];
  const run = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).run(...p);

  const positions: PositionCache = {
    async get(key) {
      const r = one<{ json: string }>('SELECT json FROM positions WHERE key = ?', key);
      return r ? (JSON.parse(r.json) as CachedSearch) : undefined;
    },
    async put(key, v) {
      run('INSERT INTO positions VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET depth=excluded.depth, engine=excluded.engine, json=excluded.json WHERE excluded.depth >= positions.depth',
        key, v.depth, v.engine, JSON.stringify(v));
    },
  };

  return {
    positions, one, all, run,
    close: () => db.close(),
    /** Inserts the game if unknown and queues it. An interactive request moves it to the front. */
    addGame(g: ImportedPgn, priority: number): boolean {
      const h = g.headers, lower = (v?: string) => v?.trim().toLowerCase() ?? null;
      const added = run('INSERT OR IGNORE INTO games VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', g.fp, g.pgn, h.FEN ?? null, g.parsed.moves.map((m) => m.uci).join(' '),
        lower(h.White), lower(h.Black), Number(h.WhiteElo) || null, Number(h.BlackElo) || null, h.Result ?? '*', h.TimeControl ?? null, h.UTCDate ?? h.Date ?? null,
        h.ECO ?? null, h.ECOUrl?.split('/').pop()?.replace(/-/g, ' ').replace(/\s\d+\..*$/, '') ?? h.Opening ?? null, h.Site ?? 'pgn', Date.now()).changes > 0;
      run('INSERT OR IGNORE INTO jobs (fp, status, priority, updated_at) VALUES (?,?,?,?)', g.fp, 'queued', priority, Date.now());
      run('UPDATE jobs SET priority = MIN(priority, ?) WHERE fp = ?', priority, g.fp);
      return added;
    },
    analysis(fp: string): Analysis | undefined {
      const r = one<{ json: string }>('SELECT json FROM analyses WHERE fp = ?', fp);
      return r ? (JSON.parse(r.json) as Analysis) : undefined;
    },
    saveAnalysis(fp: string, a: Analysis, accuracy: [number | null, number | null]) {
      const blunders = (c: 'w' | 'b') => a.moves.filter((m) => m.color === c && m.category === 'blunder').length;
      run('INSERT OR REPLACE INTO analyses VALUES (?,?,?,?,?,?,?,?,?,?)', fp, a.engine, a.depth, a.stage ?? 'final', JSON.stringify(a), accuracy[0], accuracy[1], blunders('w'), blunders('b'), Date.now());
    },
    /** Jobs that were running when the process stopped go back to the queue. */
    recover: () => Number(run("UPDATE jobs SET status = 'queued' WHERE status = 'running'").changes),
    /** Takes the most urgent job: interactive first, then the most recently played games. A node process is single threaded, so this cannot race. */
    claim(): { fp: string; pgn: string; priority: number } | undefined {
      const job = one<{ fp: string; pgn: string; priority: number }>(
        "SELECT j.fp, g.pgn, j.priority FROM jobs j JOIN games g USING (fp) WHERE j.status = 'queued' ORDER BY j.priority, g.played_at DESC, g.added_at LIMIT 1");
      if (job) run("UPDATE jobs SET status = 'running', updated_at = ? WHERE fp = ?", Date.now(), job.fp);
      return job;
    },
    finish(fp: string, status: JobStatus, error: string | null = null) {
      run('UPDATE jobs SET status = ?, error = ?, updated_at = ?, attempts = attempts + ? WHERE fp = ?', status, error, Date.now(), status === 'error' ? 1 : 0, fp);
    },
  };
}
export type Database = ReturnType<typeof openDatabase>;
