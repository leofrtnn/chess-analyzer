-- NeuilleChess: shared analysis database on Supabase.
-- Applied to the Supabase project « neuillechess » (haphlfhhbumihlihczih) on 15 December 2026.
-- The security advisor warns that anon may call a SECURITY DEFINER function: intended, it is the only way to write.
-- Run once in the Supabase SQL editor (Project > SQL Editor > New query > paste > Run). Running it again is harmless.
--
-- Anyone may read analyses. Nobody may write the table directly: uploads go through publish_analysis(), which checks
-- the size and the shape and never lets a shallower analysis replace a deeper one. The server cannot re-compute the
-- scores, so every browser re-checks an analysis on a few positions with Stockfish before using it
-- (src/library/verify.ts). Only games from Chess.com are shared, never imported PGN files; no account data is stored.

create table if not exists public.shared_analyses (
  fp text primary key check (fp ~ '^[0-9a-f]{32}$'),        -- fingerprint of the game (moves, players, date)
  rank integer not null,                                     -- 100 if finished, plus the depth
  engine text not null,
  depth text not null,
  analysis jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.shared_analyses enable row level security;
drop policy if exists "anyone reads" on public.shared_analyses;
create policy "anyone reads" on public.shared_analyses for select to anon, authenticated using (true);
-- Supabase grants every right on new tables to anon by default: read only here
revoke all on public.shared_analyses from anon, authenticated;
grant select on public.shared_analyses to anon, authenticated;

create or replace function public.publish_analysis(p_fp text, p_analysis jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  d text := p_analysis->>'depth';
  st text := coalesce(p_analysis->>'stage', 'final');
  n integer;
  r integer;
begin
  if p_fp !~ '^[0-9a-f]{32}$' or octet_length(p_analysis::text) > 600000 then return false; end if;
  if (p_analysis->>'version') is distinct from '1' or d not in ('fast', 'standard', 'deep') or st not in ('final', 'quick') then return false; end if;
  if jsonb_typeof(p_analysis->'moves') <> 'array' then return false; end if;
  n := jsonb_array_length(p_analysis->'moves');
  if n < 1 or n > 700 or length(coalesce(p_analysis->>'engine', '')) not between 1 and 60 then return false; end if;
  r := (case when st = 'final' then 100 else 0 end) + (case d when 'fast' then 10 when 'standard' then 14 else 18 end);
  insert into shared_analyses as s (fp, rank, engine, depth, analysis, updated_at)
  values (p_fp, r, p_analysis->>'engine', d, p_analysis, now())
  on conflict (fp) do update set rank = excluded.rank, engine = excluded.engine, depth = excluded.depth,
    analysis = excluded.analysis, updated_at = now()
  -- an equal analysis replaces the stored one: a browser that refused a forged analysis re-computes the game and
  -- publishes its own, which repairs the shared copy
  where excluded.rank >= s.rank;
  return true;
end;
$$;

revoke all on function public.publish_analysis(text, jsonb) from public;
grant execute on function public.publish_analysis(text, jsonb) to anon, authenticated;
