import { useEffect, useState, type ReactNode } from 'react';

/** Builds its content only once it comes near the screen. */
export function LazyMount({ height, children }: { height: number; children: ReactNode }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!el || seen) return;
    const watch = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setSeen(true); }, { rootMargin: '200px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [el, seen]);
  return <div ref={setEl} style={seen ? undefined : { minHeight: height }}>{seen && children}</div>;
}
