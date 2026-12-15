/**
 * "Analyser toutes mes parties": which games still need Stockfish, in which order, and the counters shown to the player.
 *
 * Runs in the browser, on this device: the games are analysed while a NeuilleChess tab is open (even in the background),
 * and the campaign resumes by itself when the site is opened again, because both the campaign and the status of every
 * game are stored on the device. Nothing runs while the browser is closed: there is no analysis server.
 */
import { DEPTHS, shallow, type Analysis, type DepthKey } from './analyze';

/** Only the deep mode is offered: fast analyses are not used by the profile, the comparisons or Fair Play. */
export type Mode = 'standard';
export interface Campaign { mode: Mode; paused: boolean; started: number; redoErrors: boolean; redoObsolete: boolean; }
export type State = 'done' | 'pending' | 'running' | 'error' | 'obsolete';
export interface Item { id: string; fp: string; endTime: number; status: string; error?: string; manual?: boolean }

/** Stockfish majors older than this, and analyses that stopped short of their depth, are worth redoing. */
export const CURRENT_MAJOR = 17;
export const engineMajor = (name: string) => Number(name.match(/Stockfish\s+(\d+)/i)?.[1] ?? 0);
export function obsolete(a: Analysis) { return shallow(a) || engineMajor(a.engine) < CURRENT_MAJOR; }
/**
 * A finished pass (not one still in progress) at least as deep as the mode asks, made by a current engine that reached its
 * depth. The fast mode ends on the "quick" pass: for that mode it is the finished analysis, not a provisional one.
 */
export const finished = (a: Analysis) => a.stage !== 'partial';
export function complete(a: Analysis | undefined, mode: DepthKey = 'standard') {
  return !!a && finished(a) && DEPTHS[a.depth].depth >= DEPTHS[mode].depth && !obsolete(a);
}

export function stateOf(item: Item, result: Analysis | undefined, mode: Mode, running: Set<string>): State {
  if (running.has(item.id)) return 'running';
  if (complete(result, mode)) return 'done';
  if (result && finished(result) && obsolete(result)) return 'obsolete';
  // an older, shallower but valid analysis is kept and shown; the campaign deepens it
  if (item.status === 'error') return 'error';
  return 'pending';
}

export interface Plan { counts: Record<State, number>; total: number; queue: Item[]; running: Item[]; errors: Item[]; }
/**
 * The queue, in order: the game open on screen first, then the newest games. Errors and obsolete analyses join it only
 * when the player asked for them. A game appears once: items are unique by fingerprint (the library deduplicates).
 */
export function plan(items: Item[], results: Map<string, Analysis>, c: Pick<Campaign, 'mode' | 'redoErrors' | 'redoObsolete'>, running: Set<string>, openId?: string): Plan {
  const counts: Record<State, number> = { done: 0, pending: 0, running: 0, error: 0, obsolete: 0 };
  const seen = new Set<string>(), queue: Item[] = [], run: Item[] = [], errors: Item[] = [];
  for (const it of items) {
    if (seen.has(it.fp)) continue;
    seen.add(it.fp);
    const s = stateOf(it, results.get(it.fp), c.mode, running);
    counts[s]++;
    if (s === 'running') run.push(it);
    if (s === 'error') errors.push(it);
    if (s === 'pending' || (s === 'error' && c.redoErrors) || (s === 'obsolete' && c.redoObsolete)) queue.push(it);
  }
  queue.sort((a, b) => Number(b.id === openId) - Number(a.id === openId) || b.endTime - a.endTime);
  return { counts, total: seen.size, queue, running: run, errors };
}

// ---------- persistence (this device) ----------

const KEY = 'campaign', SPEED = 'campaign-speed';
export function readCampaign(): Campaign | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    // a campaign started in the former fast mode goes on in the deep mode
    if (v && (v.mode === 'fast' || v.mode === 'standard')) return { paused: false, started: 0, redoErrors: false, redoObsolete: false, ...v, mode: 'standard' };
    // the former "analyse en arrière-plan" setting becomes a campaign
    const old = localStorage.getItem('background');
    if (old === 'fast' || old === 'standard') return { mode: 'standard', paused: false, started: Date.now(), redoErrors: false, redoObsolete: false };
  } catch { /* storage unavailable */ }
  return null;
}
export function writeCampaign(c: Campaign | null) {
  try { if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY); localStorage.removeItem('background'); } catch { /* private mode */ }
}
/** Average seconds per game seen on this device, per mode, for an honest time estimate (none before a few games). */
export function readSpeed(): Record<Mode, { n: number; ms: number }> {
  try { return { standard: { n: 0, ms: 0 }, ...JSON.parse(localStorage.getItem(SPEED) ?? '{}') }; } catch { return { standard: { n: 0, ms: 0 } }; }
}
export function recordSpeed(mode: Mode, ms: number) {
  const s = readSpeed(), cur = s[mode], n = Math.min(cur.n + 1, 50);
  s[mode] = { n, ms: cur.ms + (ms - cur.ms) / n };
  try { localStorage.setItem(SPEED, JSON.stringify(s)); } catch { /* ignore */ }
}
/** Remaining time, in ms, or null when fewer than 3 games were timed in this mode. Games run `parallel` at a time. */
export function eta(left: number, mode: Mode, parallel: number) {
  const s = readSpeed()[mode];
  return s.n < 3 ? null : (left * s.ms) / Math.max(1, parallel);
}
