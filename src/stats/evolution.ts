/** How the player changed: earlier half against recent half of the analyses made the same way. */
import { archetypes } from './archetypes';
import { comparableGroup } from './comparable';
import { performance } from './progress';
import type { Analyzed } from './stats';

/** Below this, a half of the history is too small to say that something changed. */
export const MIN_HALF = 15;

/** Earlier half against recent half of the analyses made the same way: real changes only, with their samples. */
export function evolution(analyzed: Analyzed[]) {
  const same = comparableGroup(analyzed).kept.sort((a, b) => a.game.endTime - b.game.endTime);
  if (same.length < 2 * MIN_HALF) return null;
  const half = Math.floor(same.length / 2), early = same.slice(0, half), late = same.slice(half);
  const perf = (l: Analyzed[]) => performance(l.map((a) => a.game), l);
  const had = (l: Analyzed[]) => new Set(archetypes(l).filter((x) => x.status === 'oui').map((x) => x.key));
  const before = had(early), now = had(late);
  return {
    early: perf(early), late: perf(late), n: [early.length, late.length] as const,
    span: [early[0].game.endTime, early.at(-1)!.game.endTime, late[0].game.endTime, late.at(-1)!.game.endTime] as const,
    appeared: [...now].filter((k) => !before.has(k)), faded: [...before].filter((k) => !now.has(k)), kept: [...now].filter((k) => before.has(k)),
  };
}

