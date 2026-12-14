/**
 * Analyses compared with each other must come from the same engine at the same depth, and be final:
 * a quick depth-10 pass and a depth-14 pass do not give the same accuracy. This keeps the largest such group.
 */
import { isProvisional } from '../analysis/analyze';
import type { Analyzed } from './stats';

export const methodKey = (a: Analyzed) => `${a.analysis.engine}|${a.analysis.depth}`;
export function comparableGroup(list: Analyzed[]) {
  const final = list.filter((a) => !isProvisional(a.analysis));
  const counts = new Map<string, number>();
  for (const a of final) counts.set(methodKey(a), (counts.get(methodKey(a)) ?? 0) + 1);
  const key = [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]?.[0] ?? null;
  const kept = key === null ? [] : final.filter((a) => methodKey(a) === key);
  return { key, kept, keep: (l: Analyzed[]) => l.filter((a) => !isProvisional(a.analysis) && methodKey(a) === key), dropped: { provisional: list.length - final.length, otherMethod: final.length - kept.length } };
}
