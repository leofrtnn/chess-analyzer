/** Takes jobs from the queue and analyzes them: quick pass saved first, then the full depth. */
import type { Analysis, DepthKey } from '../src/analysis/analyze';
import { analyzeProgressive } from '../src/analysis/progressive';
import { parsePgn } from '../src/chess/pgn';
import { PRIORITY, createScheduler, type Scheduler } from '../src/engine/scheduler';
import type { Engine } from '../src/engine/stockfish';
import { accuracy } from '../src/stats/stats';
import { PRIORITY_INTERACTIVE, type Database } from './db';

export function createWorkers(db: Database, factory: () => Promise<Engine>, { workers = 1, depth = 'standard' as DepthKey, onAnalysis = (_fp: string, _a: Analysis) => {} } = {}) {
  const scheduler: Scheduler = createScheduler(factory, workers, db.positions);
  const active = new Map<string, { abort: AbortController; priority: number }>();
  const metrics = { completed: 0, failed: 0, interrupted: 0, startedAt: Date.now() };
  let stopped = false;

  const save = (fp: string, a: Analysis) => {
    db.saveAnalysis(fp, a, [accuracy(a.moves.filter((m) => m.color === 'w')), accuracy(a.moves.filter((m) => m.color === 'b'))]);
    onAnalysis(fp, a);
  };

  const run = async (job: { fp: string; pgn: string; priority: number }) => {
    const abort = new AbortController();
    active.set(job.fp, { abort, priority: job.priority });
    let quick = false;
    try {
      const interactive = job.priority === PRIORITY_INTERACTIVE;
      const final = await analyzeProgressive(scheduler, parsePgn(job.pgn), depth, (a) => {
        if (a.stage === 'quick' && !quick && !abort.signal.aborted) { quick = true; save(job.fp, a); }
      }, { signal: abort.signal, priority: interactive ? PRIORITY.interactive : PRIORITY.background });
      save(job.fp, final);
      db.finish(job.fp, final.stage === 'quick' ? 'quick' : 'done');
      metrics.completed++;
    } catch (e) {
      if ((e as Error).name === 'AbortError') { metrics.interrupted++; db.finish(job.fp, 'queued'); }
      else {
        metrics.failed++;
        const tries = db.one<{ attempts: number }>('SELECT attempts FROM jobs WHERE fp = ?', job.fp)?.attempts ?? 0;
        db.finish(job.fp, tries < 2 ? 'queued' : 'error', (e as Error).message);
        if (tries < 2) db.run('UPDATE jobs SET attempts = attempts + 1 WHERE fp = ?', job.fp);
      }
    } finally { active.delete(job.fp); pump(); }
  };

  /** One game per engine. An interactive job interrupts a background one, which is queued again. */
  function pump() {
    if (stopped) return;
    const urgent = db.one<{ n: number }>("SELECT COUNT(*) n FROM jobs WHERE status = 'queued' AND priority = ?", PRIORITY_INTERACTIVE)!.n;
    if (urgent && active.size >= workers) {
      const victim = [...active.values()].find((j) => j.priority > PRIORITY_INTERACTIVE && !j.abort.signal.aborted);
      victim?.abort.abort();
      return;
    }
    while (active.size < workers) {
      const job = db.claim();
      if (!job) return;
      void run(job);
    }
  }

  return {
    pump,
    metrics: () => ({ ...metrics, active: active.size, workers, ...scheduler.stats }),
    stop() {
      stopped = true;
      for (const j of active.values()) j.abort.abort();
      scheduler.quit();
    },
  };
}
