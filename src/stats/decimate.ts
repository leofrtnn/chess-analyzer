/** Keeps the extremes of each slice, so that peaks survive when there are more points than pixels. */
export function decimate<T extends [number, number]>(p: T[], max: number): T[] {
  if (p.length <= max) return p;
  const size = (p.length - 2) / Math.max(1, Math.floor((max - 2) / 2)), out: T[] = [p[0]];
  for (let start = 1; start < p.length - 1; start += size) {
    const end = Math.min(p.length - 1, Math.floor(start + size));
    let lo = Math.floor(start), hi = lo;
    for (let i = lo + 1; i < end; i++) { if (p[i][1] < p[lo][1]) lo = i; if (p[i][1] > p[hi][1]) hi = i; }
    out.push(p[Math.min(lo, hi)]);
    if (lo !== hi) out.push(p[Math.max(lo, hi)]);
  }
  out.push(p[p.length - 1]);
  return out;
}
