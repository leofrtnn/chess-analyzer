/** Shares a few engines between everything that needs one, most urgent first. */
import { DEPTHS, MULTIPV, type DepthKey } from '../analysis/analyze';
import { positionKey, type CachedSearch, type PositionCache } from '../analysis/position';
import type { Engine } from './stockfish';

/**
 * How many Stockfish engines run side by side (one per core, each single-threaded: independent positions spread over
 * engines better than threads inside one engine). One core is left to the page; phones keep a second one free and stop
 * at 3 engines (their slower cores must still reach the depth within the time limit), and devices that report little memory keep 2.
 */
export function engineCount(cores: number, phone: boolean, memoryGb?: number) {
  const n = phone ? Math.min(3, cores - 2) : Math.min(8, cores - 1);
  return Math.max(1, memoryGb !== undefined && memoryGb <= 2 ? Math.min(2, n) : n);
}
export const PRIORITY = { interactive: 0, game: 1, precompute: 2, background: 3 } as const;
export type Priority = (typeof PRIORITY)[keyof typeof PRIORITY];

interface Waiter { resolve: (r: CachedSearch) => void; reject: (e: unknown) => void; }
interface Job { id: string; key: string; fen: string; depth: DepthKey; priority: number; order: number; waiters: Set<Waiter>; failures: number; }
interface Slot { engine?: Promise<Engine>; job?: Job; preempted: boolean; }
const abortError = () => new DOMException('Aborted', 'AbortError');

export function createScheduler(factory: () => Promise<Engine>, size: number, cache: PositionCache, multipv = MULTIPV) {
  const slots: Slot[] = Array.from({ length: Math.max(1, size) }, () => ({ preempted: false }));
  const queue = new Map<string, Job>();
  const stats = { searches: 0, cacheHits: 0, preemptions: 0 };
  let order = 0;

  const next = () => [...queue.values()].sort((a, b) => a.priority - b.priority || a.order - b.order)[0];

  const run = async (slot: Slot, job: Job) => {
    slot.job = job; slot.preempted = false;
    try {
      slot.engine ??= factory();
      const engine = await slot.engine;
      if (!job.waiters.size) return;
      const { depth, maxMs } = DEPTHS[job.depth];
      // preempted while the engine was still starting: go back to the queue without searching
      if (slot.preempted) { queue.set(job.id, job); return; }
      stats.searches++;
      const result = await engine.search(job.fen, depth, maxMs, undefined, multipv);
      if (slot.preempted) { queue.set(job.id, job); return; }
      const value: CachedSearch = { ...result, depth, engine: engine.name };
      await cache.put(job.key, value);
      for (const w of job.waiters) w.resolve(value);
    } catch (e) {
      // a broken engine is replaced, and the position is tried once more
      const broken = slot.engine; slot.engine = undefined;
      broken?.then((x) => x.quit(), () => undefined);
      if (++job.failures < 2) queue.set(job.id, job);
      else for (const w of job.waiters) w.reject(e);
    } finally { slot.job = undefined; pump(); }
  };

  const pump = () => {
    for (const slot of slots) {
      if (slot.job) continue;
      const job = next();
      if (!job) return;
      queue.delete(job.id);
      void run(slot, job);
    }
    // an interactive request never waits behind background work
    const urgent = next();
    if (urgent?.priority === PRIORITY.interactive && !slots.some((s) => s.preempted)) {
      const victim = slots.filter((s) => s.job && s.job.priority > PRIORITY.interactive).sort((a, b) => b.job!.priority - a.job!.priority)[0];
      if (victim) { victim.preempted = true; stats.preemptions++; void victim.engine?.then((e) => e.stop()); }
    }
  };

  async function search(fen: string, depth: DepthKey, priority: Priority, signal?: AbortSignal): Promise<CachedSearch> {
    if (signal?.aborted) throw abortError();
    const key = positionKey(fen);
    const hit = await cache.get(key);
    if (hit && hit.depth >= DEPTHS[depth].depth) { stats.cacheHits++; return hit; }
    return new Promise((resolve, reject) => {
      const id = `${depth}|${key}`;
      let job = queue.get(id) ?? slots.find((s) => s.job?.id === id)?.job;
      if (!job) { job = { id, key, fen, depth, priority, order: order++, waiters: new Set(), failures: 0 }; queue.set(id, job); }
      job.priority = Math.min(job.priority, priority);
      const waiter: Waiter = {
        resolve: (r) => { signal?.removeEventListener('abort', abort); resolve(r); },
        reject: (e) => { signal?.removeEventListener('abort', abort); reject(e); },
      };
      const abort = () => {
        job.waiters.delete(waiter);
        if (!job.waiters.size) queue.delete(job.id);
        reject(abortError());
      };
      signal?.addEventListener('abort', abort, { once: true });
      job.waiters.add(waiter);
      pump();
    });
  }

  return {
    search, stats,
    peek: (fen: string) => cache.get(positionKey(fen)),
    pending: () => queue.size + slots.filter((s) => s.job).length,
    quit() {
      for (const s of slots) void s.engine?.then((e) => e.quit(), () => undefined);
      queue.clear();
    },
  };
}
export type Scheduler = ReturnType<typeof createScheduler>;
