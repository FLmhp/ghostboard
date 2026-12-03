-- Bound third-party requests across all anonymous sessions in this project.
-- The single bucket also avoids accumulating a row for every busy minute.
create table public.digest_budget (
  singleton boolean primary key check (singleton),
  window_start timestamptz not null,
  requests integer not null check (requests > 0)
);

alter table public.digest_budget enable row level security;
revoke all on table public.digest_budget from public, anon, authenticated;

create or replace function public.claim_digest_slot()
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_window timestamptz := pg_catalog.date_trunc('minute', v_now, 'UTC');
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  insert into public.digest_slots as slot (user_id, last_requested_at)
  values (v_user_id, v_now)
  on conflict (user_id) do update
    set last_requested_at = excluded.last_requested_at
    where slot.last_requested_at <= excluded.last_requested_at - interval '30 seconds';

  if not found then
    raise exception 'digest rate limit exceeded' using errcode = '54000';
  end if;

  insert into public.digest_budget as budget (singleton, window_start, requests)
  values (true, v_window, 1)
  on conflict (singleton) do update
    set window_start = excluded.window_start,
        requests = case when budget.window_start < excluded.window_start then 1
                        else budget.requests + 1 end
    where budget.window_start < excluded.window_start
       or (budget.window_start = excluded.window_start and budget.requests < 12);

  -- A denied global claim rolls back the per-user slot in the same statement.
  if not found then
    raise exception 'digest rate limit exceeded' using errcode = '54000';
  end if;
end;
$fn$;

revoke all on function public.claim_digest_slot() from public, anon, authenticated;
grant execute on function public.claim_digest_slot() to authenticated;
