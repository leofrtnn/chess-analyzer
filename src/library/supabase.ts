/**
 * Shared analyses on Supabase (supabase/shared.sql). The browser talks to Supabase directly with the project's
 * publishable ("anon") key, which is public by design: what it may do is limited by the database itself (read the
 * table, call publish_analysis). The service_role key is never used here.
 */
import type { Analysis } from '../analysis/analyze';

export interface SupabaseConfig { url: string; key: string }

export function supabaseClient({ url, key }: SupabaseConfig, fetcher: typeof fetch = fetch) {
  const base = url.replace(/\/$/, '') + '/rest/v1';
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  return {
    /** Analyses already shared for these games, by fingerprint. */
    async lookup(fps: string[]): Promise<Map<string, Analysis>> {
      const found = new Map<string, Analysis>();
      const clean = [...new Set(fps)].filter((fp) => /^[0-9a-f]{32}$/.test(fp));
      for (let i = 0; i < clean.length; i += 50) {
        try {
          const res = await fetcher(`${base}/shared_analyses?select=fp,analysis&fp=in.(${clean.slice(i, i + 50).join(',')})`, { headers });
          if (!res.ok) break;
          for (const row of (await res.json()) as { fp: string; analysis: Analysis }[]) found.set(row.fp, row.analysis);
        } catch { break; }
      }
      return found;
    },
    /** Offers an analysis to everyone; the database keeps it only if it is deeper than the one it has. */
    async publish(fp: string, analysis: Analysis): Promise<boolean> {
      try {
        const res = await fetcher(`${base}/rpc/publish_analysis`, { method: 'POST', headers, body: JSON.stringify({ p_fp: fp, p_analysis: analysis }) });
        return res.ok && (await res.json()) === true;
      } catch { return false; }
    },
  };
}
