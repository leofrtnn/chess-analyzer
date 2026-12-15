/**
 * Analyses compared with each other must come from the same engine (name and version, as Stockfish reports it), at
 * the same depth, be final, and have actually reached that depth: the search is also capped in time, so a slow device
 * can stop short. This keeps the largest such group.
 */
import { isProvisional, shallow } from '../analysis/analyze';
import type { Analyzed } from './stats';

/** Engine, depth and number of lines: analyses with 3 lines (before December 2026) are not mixed with those with 2. */
export const methodKey = (a: Analyzed) => `${a.analysis.engine}|${a.analysis.depth}|${a.analysis.multipv ?? 3}`;
const usable = (a: Analyzed) => !isProvisional(a.analysis) && !shallow(a.analysis);
export function comparableGroup(list: Analyzed[]) {
  const final = list.filter((a) => !isProvisional(a.analysis)), deep = final.filter(usable);
  const counts = new Map<string, number>();
  for (const a of deep) counts.set(methodKey(a), (counts.get(methodKey(a)) ?? 0) + 1);
  const key = [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0] ?? null;
  const kept = key === null ? [] : deep.filter((a) => methodKey(a) === key);
  return { key, kept, keep: (l: Analyzed[]) => l.filter((a) => usable(a) && methodKey(a) === key),
    dropped: { provisional: list.length - final.length, shallow: final.length - deep.length, otherMethod: deep.length - kept.length } };
}
