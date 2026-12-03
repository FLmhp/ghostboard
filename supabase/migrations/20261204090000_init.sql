-- GhostBoard idempotent sync schema.
--
-- Read surface: the five fixed boards and a bounded set of public post
-- columns. `posts.author_id` is internal and never granted to anon or
-- authenticated, so PostgREST can never return it.
-- Write surface: only the two security-definer RPCs below. Direct table
-- writes are revoked, and the RPCs are executable by `authenticated` only.

-- ---------------------------------------------------------------------------
-- Shared helper: trim exactly the code-point set that JavaScript's
-- String.prototype.trim() removes (ECMAScript WhiteSpace + LineTerminator).
-- ---------------------------------------------------------------------------
create or replace function public.gb_js_trim(p_value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $fn$
  select pg_catalog.btrim(
    coalesce(p_value, ''),
    E'\u0009\u000A\u000B\u000C\u000D\u0020\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
  );
$fn$;

comment on function public.gb_js_trim(text) is
  'Trims the ECMAScript WhiteSpace + LineTerminator set, matching String.prototype.trim().';

revoke all on function public.gb_js_trim(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Boards: exactly the five fixed ids/slugs used by the client seed data.
-- ---------------------------------------------------------------------------
create table if not exists public.boards (
  id uuid primary key,
  slug text not null unique,
  name text not null,
  description text not null,
  created_at timestamptz not null default now()
);

insert into public.boards (id, slug, name, description) values
  ('00000000-0000-4000-8000-000000000001', 'announcements', 'Announcements', 'Official community announcements.'),
  ('00000000-0000-4000-8000-000000000002', 'campus', 'Campus', 'Campus news and facilities.'),
  ('00000000-0000-4000-8000-000000000003', 'events', 'Events', 'Upcoming events and meetups.'),
  ('00000000-0000-4000-8000-000000000004', 'general', 'General', 'General discussion.'),
  ('00000000-0000-4000-8000-000000000005', 'help', 'Help', 'Ask for help.')
on conflict (id) do update set
  slug = excluded.slug,
  name = excluded.name,
  description = excluded.description;

-- ---------------------------------------------------------------------------
-- Posts: mutation_id is the primary key, so one authored mutation maps to at
-- most one row no matter how many times the client retries.
-- ---------------------------------------------------------------------------
create table if not exists public.posts (
  mutation_id uuid primary key,
  board_id uuid not null references public.boards (id),
  author_id uuid not null,
  author_label text not null default 'GUEST',
  title text not null,
  content text not null,
  tags text[] not null default '{}',
  client_created_at timestamptz not null,
  server_created_at timestamptz not null default now(),
  constraint posts_title_len check (
    pg_catalog.char_length(public.gb_js_trim(title)) between 1 and 100
  ),
  constraint posts_content_len check (
    pg_catalog.char_length(public.gb_js_trim(content)) between 1 and 2000
  ),
  constraint posts_tags_max check (pg_catalog.cardinality(tags) <= 5)
);

create index if not exists posts_recent_idx
  on public.posts (server_created_at desc, mutation_id);

create index if not exists posts_board_recent_idx
  on public.posts (board_id, server_created_at desc, mutation_id);

alter table public.boards enable row level security;
alter table public.posts enable row level security;

drop policy if exists boards_read on public.boards;
create policy boards_read on public.boards
  for select
  using (true);

drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts
  for select
  using (true);

-- Column-level SELECT grants: `author_id` stays unreachable, and `select *`
-- on posts fails loudly instead of leaking the author identity.
revoke all on table public.boards from public, anon, authenticated;
revoke all on table public.posts from public, anon, authenticated;

grant select (id, slug, name, description) on table public.boards
  to anon, authenticated;
grant select (
  mutation_id,
  board_id,
  author_label,
  title,
  content,
  tags,
  client_created_at,
  server_created_at
) on table public.posts
  to anon, authenticated;

-- ---------------------------------------------------------------------------
-- sync_post: bounded, authenticated, idempotent acknowledgement.
--
-- Validation mirrors the client (src/lib/post-validator.ts): JS trimming,
-- Unicode code-point lengths, at most five non-blank tags of 1-32 code points,
-- a browser-representable client timestamp, and a known board. Identity is auth.uid(); the
-- author label is fixed to GUEST so a client cannot pick one.
--
-- The insert uses ON CONFLICT DO NOTHING and the acknowledgement row is read
-- afterwards in a separate statement, which stays correct when two identical
-- submissions race: the loser waits for the winner's commit, skips the insert,
-- and reads the committed row in a new snapshot.
-- ---------------------------------------------------------------------------
create or replace function public.sync_post(
  p_mutation_id uuid,
  p_board_id uuid,
  p_title text,
  p_content text,
  p_tags text[] default '{}',
  p_client_created_at timestamptz default now(),
  p_author_label text default 'GUEST'
)
returns table (
  mutation_id uuid,
  board_id uuid,
  author_label text,
  title text,
  content text,
  tags text[],
  client_created_at timestamptz,
  server_created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_author_id uuid := auth.uid();
  v_title text;
  v_content text;
  v_tags text[] := '{}'::text[];
  v_tag text;
  v_existing public.posts%rowtype;
begin
  if v_author_id is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if p_mutation_id is null then
    raise exception 'mutation id is required' using errcode = '22023';
  end if;

  v_title := public.gb_js_trim(p_title);
  if pg_catalog.char_length(v_title) not between 1 and 100 then
    raise exception 'title must be 1-100 characters after trimming' using errcode = '22023';
  end if;

  v_content := public.gb_js_trim(p_content);
  if pg_catalog.char_length(v_content) not between 1 and 2000 then
    raise exception 'content must be 1-2000 characters after trimming' using errcode = '22023';
  end if;

  if p_tags is not null then
    if pg_catalog.cardinality(p_tags) > 5 then
      raise exception 'a post may have at most 5 tags' using errcode = '22023';
    end if;

    foreach v_tag in array p_tags loop
      v_tag := public.gb_js_trim(v_tag);
      if pg_catalog.char_length(v_tag) = 0 then
        raise exception 'tags must not be blank' using errcode = '22023';
      end if;
      if pg_catalog.char_length(v_tag) > 32 then
        raise exception 'tags must be 1-32 characters' using errcode = '22023';
      end if;
      v_tags := v_tags || v_tag;
    end loop;
  end if;

  if p_client_created_at is null
     or not pg_catalog.isfinite(p_client_created_at)
     or p_client_created_at < '0001-01-01T00:00:00Z'::pg_catalog.timestamptz
     or p_client_created_at >= '10000-01-01T00:00:00Z'::pg_catalog.timestamptz
  then
    raise exception 'client_created_at must be in the supported ISO timestamp range' using errcode = '22023';
  end if;

  if not exists (select 1 from public.boards b where b.id = p_board_id) then
    raise exception 'board not found' using errcode = '23503';
  end if;

  insert into public.posts (
    mutation_id,
    board_id,
    author_id,
    author_label,
    title,
    content,
    tags,
    client_created_at
  ) values (
    p_mutation_id,
    p_board_id,
    v_author_id,
    'GUEST',
    v_title,
    v_content,
    v_tags,
    p_client_created_at
  )
  on conflict on constraint posts_pkey do nothing;

  select p.*
    into v_existing
    from public.posts p
   where p.mutation_id = p_mutation_id;

  if v_existing.author_id is distinct from v_author_id
     or v_existing.board_id is distinct from p_board_id
     or v_existing.title is distinct from v_title
     or v_existing.content is distinct from v_content
     or v_existing.tags is distinct from v_tags
     or v_existing.client_created_at is distinct from p_client_created_at
  then
    raise exception 'mutation id already used with a different payload'
      using errcode = '22023';
  end if;

  return query
    select v_existing.mutation_id,
           v_existing.board_id,
           v_existing.author_label,
           v_existing.title,
           v_existing.content,
           v_existing.tags,
           v_existing.client_created_at,
           v_existing.server_created_at;
end;
$fn$;

revoke all on function public.sync_post(uuid, uuid, text, text, text[], timestamptz, text)
  from public, anon, authenticated;

grant execute on function public.sync_post(uuid, uuid, text, text, text[], timestamptz, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Digest claims: private data, no direct table access, atomic 30s limit.
-- ---------------------------------------------------------------------------
create table if not exists public.digest_slots (
  user_id uuid primary key,
  last_requested_at timestamptz not null default now()
);

alter table public.digest_slots enable row level security;

revoke all on table public.digest_slots from public, anon, authenticated;

create or replace function public.claim_digest_slot()
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_claimed integer;
begin
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  -- Conditional upsert: the conflicting row is locked, the WHERE clause is
  -- re-evaluated against the committed value, and row_count tells us whether
  -- this caller won the 30s window. Concurrent claims serialize on the row.
  insert into public.digest_slots as d (user_id, last_requested_at)
  values (v_user_id, v_now)
  on conflict (user_id) do update
    set last_requested_at = excluded.last_requested_at
    where d.last_requested_at <= excluded.last_requested_at - interval '30 seconds';

  get diagnostics v_claimed = row_count;

  if v_claimed = 0 then
    raise exception 'digest rate limit exceeded' using errcode = '54000';
  end if;
end;
$fn$;

revoke all on function public.claim_digest_slot() from public, anon, authenticated;

grant execute on function public.claim_digest_slot() to authenticated;
