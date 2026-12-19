-- Secret Santa database schema.
-- Tables live in the private "santa" schema, which the Supabase Data API does not expose.
-- Row Level Security is on with no policies, so nobody can read the tables with the public key.
-- The app talks to the database only through the SECURITY DEFINER functions below (prefix ss_),
-- and every function checks a session token, the member code or the admin PIN.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists santa;
revoke all on schema santa from public;
revoke all on schema santa from anon, authenticated;

create table if not exists santa.settings (
  id int primary key default 1 check (id = 1),
  admin_pin_hash text,
  admin_member_id uuid,
  status text not null default 'setup' check (status in ('setup', 'drawn', 'revealed')),
  reveal_at timestamptz,
  drawn_at timestamptz,
  revealed_at timestamptz,
  theme text not null default 'evergreen' check (theme in ('evergreen', 'frost', 'candy')),
  budget text check (budget is null or char_length(budget) <= 60),
  group_name text not null default 'Secret Santa' check (char_length(group_name) between 1 and 40)
);
insert into santa.settings (id) values (1) on conflict (id) do nothing;

create table if not exists santa.members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  code text not null unique,
  created_at timestamptz not null default now(),
  first_login_at timestamptz,
  last_seen_at timestamptz,
  spun_at timestamptz,
  giftee_id uuid references santa.members (id) on delete set null
);
create unique index if not exists members_name_unique on santa.members (lower(name));

create table if not exists santa.exclusions (
  a uuid not null references santa.members (id) on delete cascade,
  b uuid not null references santa.members (id) on delete cascade,
  primary key (a, b),
  check (a < b)
);

create table if not exists santa.sessions (
  token_hash text primary key,
  member_id uuid references santa.members (id) on delete cascade,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists santa.attempts (
  id bigint generated always as identity primary key,
  kind text not null,
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists attempts_kind_at on santa.attempts (kind, at);

create table if not exists santa.messages (
  id bigint generated always as identity primary key,
  santa_id uuid not null references santa.members (id) on delete cascade,
  giftee_id uuid not null references santa.members (id) on delete cascade,
  from_santa boolean not null,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists messages_pair on santa.messages (santa_id, giftee_id, created_at);

alter table santa.settings enable row level security;
alter table santa.members enable row level security;
alter table santa.exclusions enable row level security;
alter table santa.sessions enable row level security;
alter table santa.attempts enable row level security;
alter table santa.messages enable row level security;

-- ---------------------------------------------------------------------------
-- Private helpers (schema santa, not callable through the API)
-- ---------------------------------------------------------------------------

create or replace function santa.hash_token(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

create or replace function santa.new_token() returns text
language sql volatile set search_path = '' as $$
  select encode(extensions.gen_random_bytes(32), 'hex')
$$;

-- 6 characters, no look-alike letters or digits (no O, 0, I, 1, L).
create or replace function santa.new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  result text;
  b bytea;
  i int;
  v int;
begin
  loop
    result := '';
    while char_length(result) < 6 loop
      b := extensions.gen_random_bytes(12);
      for i in 0..11 loop
        v := get_byte(b, i);
        -- 248 = 8 * 31, reject the top bytes so every character is equally likely
        if v < 248 and char_length(result) < 6 then
          result := result || substr(alphabet, (v % 31) + 1, 1);
        end if;
      end loop;
    end loop;
    exit when not exists (select 1 from santa.members m where m.code = result);
  end loop;
  return result;
end
$$;

create or replace function santa.fail(p_code text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code using errcode = 'P0001';
end
$$;

-- Returns the member id for a member session, or raises not_logged_in.
create or replace function santa.session_member(p_token text) returns uuid
language plpgsql set search_path = '' as $$
declare
  mid uuid;
begin
  select s.member_id into mid
  from santa.sessions s
  where s.token_hash = santa.hash_token(p_token)
    and s.is_admin = false
    and s.expires_at > now();
  if mid is null then
    perform santa.fail('not_logged_in');
  end if;
  update santa.members set last_seen_at = now() where id = mid;
  return mid;
end
$$;

create or replace function santa.require_admin(p_token text) returns void
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from santa.sessions s
    where s.token_hash = santa.hash_token(p_token)
      and s.is_admin = true
      and s.expires_at > now()
  ) then
    perform santa.fail('not_admin');
  end if;
end
$$;

create or replace function santa.too_many_failures(p_kind text, p_max int, p_window interval) returns boolean
language sql stable set search_path = '' as $$
  select count(*) >= p_max
  from santa.attempts a
  where a.kind = p_kind and a.ok = false and a.at > now() - p_window
$$;

create or replace function santa.status() returns text
language sql stable set search_path = '' as $$
  select status from santa.settings where id = 1
$$;

-- ---------------------------------------------------------------------------
-- Public API (prefix ss_). Called by the Next.js server with the publishable key.
-- ---------------------------------------------------------------------------

create or replace function public.ss_public_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'admin_ready', s.admin_pin_hash is not null,
    'status', s.status,
    'theme', s.theme,
    'group_name', s.group_name
  )
  from santa.settings s where s.id = 1
$$;

create or replace function public.ss_admin_setup(p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s santa.settings;
  mid uuid;
  tok text;
  nm text := btrim(coalesce(p_name, ''));
begin
  select * into s from santa.settings where id = 1 for update;
  if s.admin_pin_hash is not null then
    perform santa.fail('already_setup');
  end if;
  if char_length(nm) < 1 or char_length(nm) > 40 then
    perform santa.fail('bad_name');
  end if;
  if p_pin is null or char_length(p_pin) < 6 or char_length(p_pin) > 64 then
    perform santa.fail('bad_pin');
  end if;
  insert into santa.members (name, code) values (nm, santa.new_code()) returning id into mid;
  update santa.settings
    set admin_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)),
        admin_member_id = mid
    where id = 1;
  tok := santa.new_token();
  insert into santa.sessions (token_hash, is_admin, expires_at)
    values (santa.hash_token(tok), true, now() + interval '7 days');
  return jsonb_build_object('token', tok);
end
$$;

create or replace function public.ss_admin_login(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  tok text;
begin
  if santa.too_many_failures('admin', 10, interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  select admin_pin_hash into h from santa.settings where id = 1;
  if h is null then
    return jsonb_build_object('ok', false, 'error', 'not_setup');
  end if;
  if p_pin is null or extensions.crypt(p_pin, h) <> h then
    insert into santa.attempts (kind, ok) values ('admin', false);
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;
  insert into santa.attempts (kind, ok) values ('admin', true);
  delete from santa.sessions where expires_at < now();
  tok := santa.new_token();
  insert into santa.sessions (token_hash, is_admin, expires_at)
    values (santa.hash_token(tok), true, now() + interval '7 days');
  return jsonb_build_object('ok', true, 'token', tok);
end
$$;

create or replace function public.ss_member_login(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m santa.members;
  tok text;
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if santa.too_many_failures('member', 30, interval '10 minutes') then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  if char_length(c) <> 6 then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  select * into m from santa.members where code = c;
  if m.id is null then
    insert into santa.attempts (kind, ok) values ('member', false);
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  update santa.members
    set first_login_at = coalesce(first_login_at, now()), last_seen_at = now()
    where id = m.id;
  delete from santa.sessions where expires_at < now();
  tok := santa.new_token();
  insert into santa.sessions (token_hash, member_id, is_admin, expires_at)
    values (santa.hash_token(tok), m.id, false, now() + interval '180 days');
  return jsonb_build_object('ok', true, 'token', tok, 'name', m.name);
end
$$;

create or replace function public.ss_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from santa.sessions where token_hash = santa.hash_token(p_token)
$$;

create or replace function public.ss_admin_state(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s santa.settings;
begin
  perform santa.require_admin(p_token);
  select * into s from santa.settings where id = 1;
  return jsonb_build_object(
    'status', s.status,
    'reveal_at', s.reveal_at,
    'drawn_at', s.drawn_at,
    'theme', s.theme,
    'budget', s.budget,
    'group_name', s.group_name,
    'admin_member_id', s.admin_member_id,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'name', m.name,
        'code', m.code,
        'is_admin', m.id = s.admin_member_id,
        'logged_in', m.first_login_at is not null,
        'spun', m.spun_at is not null,
        'last_seen_at', m.last_seen_at
      ) order by m.created_at)
      from santa.members m), '[]'::jsonb),
    'exclusions', coalesce((
      select jsonb_agg(jsonb_build_object('a', e.a, 'b', e.b))
      from santa.exclusions e), '[]'::jsonb)
  );
end
$$;

create or replace function public.ss_admin_add_member(p_token text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  nm text := btrim(coalesce(p_name, ''));
  mid uuid;
begin
  perform santa.require_admin(p_token);
  if santa.status() <> 'setup' then perform santa.fail('locked'); end if;
  if char_length(nm) < 1 or char_length(nm) > 40 then perform santa.fail('bad_name'); end if;
  if (select count(*) from santa.members) >= 50 then perform santa.fail('too_many_members'); end if;
  if exists (select 1 from santa.members where lower(name) = lower(nm)) then
    perform santa.fail('duplicate_name');
  end if;
  insert into santa.members (name, code) values (nm, santa.new_code()) returning id into mid;
  return jsonb_build_object('id', mid);
end
$$;

create or replace function public.ss_admin_remove_member(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  if santa.status() <> 'setup' then perform santa.fail('locked'); end if;
  if p_id = (select admin_member_id from santa.settings where id = 1) then
    perform santa.fail('cannot_remove_admin');
  end if;
  delete from santa.members where id = p_id;
end
$$;

create or replace function public.ss_admin_add_exclusion(p_token text, p_a uuid, p_b uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  if santa.status() <> 'setup' then perform santa.fail('locked'); end if;
  if p_a is null or p_b is null or p_a = p_b then perform santa.fail('bad_pair'); end if;
  if (select count(*) from santa.members where id in (p_a, p_b)) <> 2 then
    perform santa.fail('bad_pair');
  end if;
  insert into santa.exclusions (a, b) values (least(p_a, p_b), greatest(p_a, p_b))
    on conflict do nothing;
end
$$;

create or replace function public.ss_admin_remove_exclusion(p_token text, p_a uuid, p_b uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  if santa.status() <> 'setup' then perform santa.fail('locked'); end if;
  delete from santa.exclusions where a = least(p_a, p_b) and b = greatest(p_a, p_b);
end
$$;

-- Stores a draw computed by the server. Checks every rule again before saving.
-- p_pairs: [{"santa": uuid, "giftee": uuid}, ...]
create or replace function public.ss_admin_commit_draw(p_token text, p_pairs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n int;
  k int;
begin
  perform santa.require_admin(p_token);
  perform 1 from santa.settings where id = 1 for update;
  if santa.status() <> 'setup' then perform santa.fail('already_drawn'); end if;

  select count(*) into n from santa.members;
  if n < 3 then perform santa.fail('need_three'); end if;
  if jsonb_typeof(p_pairs) <> 'array' or jsonb_array_length(p_pairs) <> n then
    perform santa.fail('bad_draw');
  end if;

  create temporary table tmp_draw on commit drop as
    select (e->>'santa')::uuid as santa_id, (e->>'giftee')::uuid as giftee_id
    from jsonb_array_elements(p_pairs) e;

  -- every member gives exactly once and receives exactly once
  select count(distinct t.santa_id) into k from tmp_draw t join santa.members m on m.id = t.santa_id;
  if k <> n then perform santa.fail('bad_draw'); end if;
  select count(distinct t.giftee_id) into k from tmp_draw t join santa.members m on m.id = t.giftee_id;
  if k <> n then perform santa.fail('bad_draw'); end if;
  -- nobody gets themselves
  if exists (select 1 from tmp_draw where santa_id = giftee_id) then perform santa.fail('bad_draw'); end if;
  -- no A->B and B->A
  if exists (
    select 1 from tmp_draw x join tmp_draw y on x.santa_id = y.giftee_id and x.giftee_id = y.santa_id
  ) then perform santa.fail('bad_draw'); end if;
  -- exclusion pairs respected
  if exists (
    select 1 from tmp_draw t join santa.exclusions e
      on e.a = least(t.santa_id, t.giftee_id) and e.b = greatest(t.santa_id, t.giftee_id)
  ) then perform santa.fail('bad_draw'); end if;

  update santa.members m set giftee_id = t.giftee_id, spun_at = null
    from tmp_draw t where m.id = t.santa_id;
  update santa.settings set status = 'drawn', drawn_at = now() where id = 1;
  drop table tmp_draw;
  return jsonb_build_object('ok', true, 'count', n);
end
$$;

create or replace function public.ss_admin_reset_draw(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  perform 1 from santa.settings where id = 1 for update;
  if santa.status() <> 'drawn' then perform santa.fail('not_drawn'); end if;
  if exists (select 1 from santa.members where spun_at is not null) then
    perform santa.fail('already_revealed_by_someone');
  end if;
  delete from santa.messages;
  update santa.members set giftee_id = null, spun_at = null;
  update santa.settings set status = 'setup', drawn_at = null where id = 1;
end
$$;

-- p_patch keys (all optional): theme, budget, group_name, reveal_at (ISO string or null)
create or replace function public.ss_admin_update_settings(p_token text, p_patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  if p_patch ? 'theme' then
    if (p_patch->>'theme') not in ('evergreen', 'frost', 'candy') then perform santa.fail('bad_theme'); end if;
    update santa.settings set theme = p_patch->>'theme' where id = 1;
  end if;
  if p_patch ? 'budget' then
    update santa.settings set budget = nullif(btrim(left(coalesce(p_patch->>'budget', ''), 60)), '') where id = 1;
  end if;
  if p_patch ? 'group_name' then
    update santa.settings
      set group_name = coalesce(nullif(btrim(left(coalesce(p_patch->>'group_name', ''), 40)), ''), 'Secret Santa')
      where id = 1;
  end if;
  if p_patch ? 'reveal_at' then
    update santa.settings set reveal_at = (p_patch->>'reveal_at')::timestamptz where id = 1;
  end if;
end
$$;

create or replace function public.ss_admin_reveal_all(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  if santa.status() <> 'drawn' then perform santa.fail('not_drawn'); end if;
  update santa.settings set status = 'revealed', revealed_at = now() where id = 1;
end
$$;

-- Full list "who was whose Santa". Only after Reveal all.
create or replace function santa.reveal_list() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('santa', m.name, 'giftee', g.name) order by m.created_at), '[]'::jsonb)
  from santa.members m join santa.members g on g.id = m.giftee_id
$$;

create or replace function public.ss_admin_reveal_list(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  if santa.status() <> 'revealed' then perform santa.fail('not_revealed'); end if;
  return santa.reveal_list();
end
$$;

create or replace function public.ss_member_state(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mid uuid;
  m santa.members;
  s santa.settings;
  santa_exists boolean;
begin
  mid := santa.session_member(p_token);
  select * into m from santa.members where id = mid;
  select * into s from santa.settings where id = 1;
  santa_exists := exists (select 1 from santa.members x where x.giftee_id = mid);
  return jsonb_build_object(
    'me', m.name,
    'status', s.status,
    'reveal_at', s.reveal_at,
    'theme', s.theme,
    'budget', s.budget,
    'group_name', s.group_name,
    'is_admin', mid = s.admin_member_id,
    'names', coalesce((select jsonb_agg(x.name order by x.created_at, x.id) from santa.members x where x.id <> mid), '[]'::jsonb),
    'can_spin', s.status <> 'setup' and m.giftee_id is not null,
    'spun', m.spun_at is not null,
    'giftee', case when m.spun_at is not null then (select g.name from santa.members g where g.id = m.giftee_id) end,
    'has_santa', s.status <> 'setup' and santa_exists,
    'reveal', case when s.status = 'revealed' then santa.reveal_list() end
  );
end
$$;

create or replace function public.ss_member_spin(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mid uuid;
  gid uuid;
begin
  mid := santa.session_member(p_token);
  if santa.status() = 'setup' then perform santa.fail('not_started'); end if;
  select giftee_id into gid from santa.members where id = mid;
  if gid is null then perform santa.fail('not_started'); end if;
  update santa.members set spun_at = coalesce(spun_at, now()) where id = mid;
  return jsonb_build_object('giftee', (select name from santa.members where id = gid));
end
$$;

create or replace function public.ss_member_messages(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mid uuid;
  gid uuid;
  sid uuid;
  spun boolean;
begin
  mid := santa.session_member(p_token);
  if santa.status() = 'setup' then
    return jsonb_build_object('to_giftee', '[]'::jsonb, 'from_santa', '[]'::jsonb, 'can_message_giftee', false, 'can_message_santa', false);
  end if;
  select giftee_id, spun_at is not null into gid, spun from santa.members where id = mid;
  select id into sid from santa.members where giftee_id = mid;
  return jsonb_build_object(
    'can_message_giftee', gid is not null and spun,
    'can_message_santa', sid is not null,
    'to_giftee', case when gid is not null and spun then coalesce((
      select jsonb_agg(jsonb_build_object('mine', x.from_santa, 'body', x.body, 'at', x.created_at) order by x.created_at, x.id)
      from santa.messages x where x.santa_id = mid and x.giftee_id = gid), '[]'::jsonb) else '[]'::jsonb end,
    'from_santa', case when sid is not null then coalesce((
      select jsonb_agg(jsonb_build_object('mine', not x.from_santa, 'body', x.body, 'at', x.created_at) order by x.created_at, x.id)
      from santa.messages x where x.santa_id = sid and x.giftee_id = mid), '[]'::jsonb) else '[]'::jsonb end
  );
end
$$;

-- p_to: 'giftee' (I am the Santa writing to my person) or 'santa' (I reply to my Santa)
create or replace function public.ss_member_send(p_token text, p_to text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mid uuid;
  gid uuid;
  sid uuid;
  spun boolean;
  b text := btrim(coalesce(p_body, ''));
begin
  mid := santa.session_member(p_token);
  if santa.status() = 'setup' then perform santa.fail('not_started'); end if;
  if char_length(b) < 1 or char_length(b) > 300 then perform santa.fail('bad_message'); end if;
  if (
    select count(*) from santa.messages x
    where x.created_at > now() - interval '1 hour'
      and ((x.santa_id = mid and x.from_santa) or (x.giftee_id = mid and not x.from_santa))
  ) >= 30 then
    perform santa.fail('slow_down');
  end if;
  if p_to = 'giftee' then
    select giftee_id, spun_at is not null into gid, spun from santa.members where id = mid;
    if gid is null or not spun then perform santa.fail('spin_first'); end if;
    insert into santa.messages (santa_id, giftee_id, from_santa, body) values (mid, gid, true, b);
  elsif p_to = 'santa' then
    select id into sid from santa.members where giftee_id = mid;
    if sid is null then perform santa.fail('not_started'); end if;
    insert into santa.messages (santa_id, giftee_id, from_santa, body) values (sid, mid, false, b);
  else
    perform santa.fail('bad_target');
  end if;
end
$$;

-- Only the ss_ functions are callable from outside, and only by the API roles.
revoke execute on all functions in schema santa from public, anon, authenticated;
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'ss\_%'
  loop
    execute format('revoke execute on function %s from public', f.sig);
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Device lock, reset device(s), delete group (also in migrations_device_lock_delete_group.sql)
-- ---------------------------------------------------------------------------
-- Device lock for member codes, reset device(s), and delete group.
-- Safe to run more than once. Does not change any pairs or draw data.

alter table santa.members add column if not exists device_hash text;

drop function if exists public.ss_member_login(text);

create or replace function public.ss_member_login(p_code text, p_device text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m santa.members;
  tok text;
  dh text;
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if santa.too_many_failures('member', 30, interval '10 minutes') then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  if char_length(c) <> 6 then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  if p_device is null or char_length(p_device) < 32 or char_length(p_device) > 128 then
    return jsonb_build_object('ok', false, 'error', 'bad_device');
  end if;
  dh := santa.hash_token(p_device);
  select * into m from santa.members where code = c for update;
  if m.id is null then
    insert into santa.attempts (kind, ok) values ('member', false);
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  -- a code belongs to the first phone that used it, until the admin resets it
  if m.device_hash is not null and m.device_hash <> dh then
    return jsonb_build_object('ok', false, 'error', 'code_in_use');
  end if;
  update santa.members
    set first_login_at = coalesce(first_login_at, now()), last_seen_at = now(),
        device_hash = coalesce(device_hash, dh)
    where id = m.id;
  delete from santa.sessions where expires_at < now();
  tok := santa.new_token();
  insert into santa.sessions (token_hash, member_id, is_admin, expires_at)
    values (santa.hash_token(tok), m.id, false, now() + interval '180 days');
  return jsonb_build_object('ok', true, 'token', tok, 'name', m.name);
end
$$;

create or replace function public.ss_admin_state(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s santa.settings;
begin
  perform santa.require_admin(p_token);
  select * into s from santa.settings where id = 1;
  return jsonb_build_object(
    'status', s.status,
    'reveal_at', s.reveal_at,
    'drawn_at', s.drawn_at,
    'theme', s.theme,
    'budget', s.budget,
    'group_name', s.group_name,
    'admin_member_id', s.admin_member_id,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'name', m.name,
        'code', m.code,
        'is_admin', m.id = s.admin_member_id,
        'logged_in', m.first_login_at is not null,
        'device_locked', m.device_hash is not null,
        'spun', m.spun_at is not null,
        'last_seen_at', m.last_seen_at
      ) order by m.created_at)
      from santa.members m), '[]'::jsonb),
    'exclusions', coalesce((
      select jsonb_agg(jsonb_build_object('a', e.a, 'b', e.b))
      from santa.exclusions e), '[]'::jsonb)
  );
end
$$;

-- Frees one code so it can be used on a new phone. The old phone is logged out.
create or replace function public.ss_admin_reset_device(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  if not exists (select 1 from santa.members where id = p_id) then
    perform santa.fail('not_found');
  end if;
  update santa.members set device_hash = null where id = p_id;
  delete from santa.sessions where member_id = p_id and not is_admin;
end
$$;

create or replace function public.ss_admin_reset_all_devices(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform santa.require_admin(p_token);
  update santa.members set device_hash = null where device_hash is not null;
  delete from santa.sessions where not is_admin;
end
$$;

-- Wipes the group (people, codes, pairs, keep-apart pairs, messages, phones,
-- member logins) and resets the settings. The admin keeps their name and PIN,
-- and gets a new player code.
create or replace function public.ss_admin_delete_group(p_token text, p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  aid uuid;
begin
  perform santa.require_admin(p_token);
  if coalesce(p_confirm, '') <> 'DELETE' then
    perform santa.fail('confirm_delete');
  end if;
  select admin_member_id into aid from santa.settings where id = 1 for update;
  delete from santa.messages;
  delete from santa.exclusions;
  delete from santa.sessions where not is_admin;
  update santa.members set giftee_id = null;
  delete from santa.members where aid is null or id <> aid;
  update santa.members
    set code = santa.new_code(), first_login_at = null, last_seen_at = null,
        spun_at = null, giftee_id = null, device_hash = null
    where id = aid;
  delete from santa.attempts;
  update santa.settings
    set status = 'setup', reveal_at = null, drawn_at = null, revealed_at = null,
        theme = 'evergreen', budget = null, group_name = 'Secret Santa'
    where id = 1;
end
$$;

revoke execute on all functions in schema santa from public, anon, authenticated;
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'ss\_%'
  loop
    execute format('revoke execute on function %s from public', f.sig);
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Login lockout fix (also in migrations_login_lockout.sql)
-- ---------------------------------------------------------------------------
-- Login lockout fix. Safe to run more than once. Does not change any pairs,
-- codes, phones or draw data.
--
-- Before: failed logins were counted for everyone together, so one stranger
-- typing 30 wrong codes blocked every member's login for 10 minutes (and 10
-- wrong PINs blocked the admin), again and again.
-- Now:
--  * failures are counted per caller (a hash of the IP the server sends),
--    with a much higher shared limit as the brute-force guard;
--  * a phone that is already linked to a code always gets back in;
--  * admin logins last 30 days, so the PIN is not asked again on reveal day.
--
-- Run this BEFORE deploying the app version that sends p_ip. The old app
-- keeps working with it, because p_ip is optional.

alter table santa.attempts add column if not exists who text;
create index if not exists attempts_kind_who_at on santa.attempts (kind, who, at);

create or replace function santa.too_many_failures_from(p_kind text, p_who text, p_max int, p_window interval) returns boolean
language sql stable set search_path = '' as $$
  select p_who is not null and count(*) >= p_max
  from santa.attempts a
  where a.kind = p_kind and a.who = p_who and a.ok = false and a.at > now() - p_window
$$;

drop function if exists public.ss_member_login(text, text);

create or replace function public.ss_member_login(p_code text, p_device text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m santa.members;
  tok text;
  dh text;
  who text := case when nullif(btrim(coalesce(p_ip, '')), '') is null then null else santa.hash_token(btrim(p_ip)) end;
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if char_length(c) <> 6 then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  if p_device is null or char_length(p_device) < 32 or char_length(p_device) > 128 then
    return jsonb_build_object('ok', false, 'error', 'bad_device');
  end if;
  dh := santa.hash_token(p_device);
  select * into m from santa.members where code = c for update;
  -- The phone already linked to this code always gets back in, even during a lockout.
  if not coalesce(m.id is not null and m.device_hash = dh, false) then
    if santa.too_many_failures_from('member', who, 30, interval '10 minutes')
       or santa.too_many_failures('member', 300, interval '10 minutes') then
      return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
    end if;
    if m.id is null then
      insert into santa.attempts (kind, ok, who) values ('member', false, who);
      return jsonb_build_object('ok', false, 'error', 'bad_code');
    end if;
    -- a code belongs to the first phone that used it, until the admin resets it
    if m.device_hash is not null and m.device_hash <> dh then
      return jsonb_build_object('ok', false, 'error', 'code_in_use');
    end if;
  end if;
  update santa.members
    set first_login_at = coalesce(first_login_at, now()), last_seen_at = now(),
        device_hash = coalesce(device_hash, dh)
    where id = m.id;
  delete from santa.sessions where expires_at < now();
  delete from santa.attempts where at < now() - interval '1 day';
  tok := santa.new_token();
  insert into santa.sessions (token_hash, member_id, is_admin, expires_at)
    values (santa.hash_token(tok), m.id, false, now() + interval '180 days');
  return jsonb_build_object('ok', true, 'token', tok, 'name', m.name);
end
$$;

drop function if exists public.ss_admin_login(text);

create or replace function public.ss_admin_login(p_pin text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  tok text;
  who text := case when nullif(btrim(coalesce(p_ip, '')), '') is null then null else santa.hash_token(btrim(p_ip)) end;
begin
  if santa.too_many_failures_from('admin', who, 10, interval '15 minutes')
     or santa.too_many_failures('admin', 30, interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  select admin_pin_hash into h from santa.settings where id = 1;
  if h is null then
    return jsonb_build_object('ok', false, 'error', 'not_setup');
  end if;
  if p_pin is null or extensions.crypt(p_pin, h) <> h then
    insert into santa.attempts (kind, ok, who) values ('admin', false, who);
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;
  insert into santa.attempts (kind, ok, who) values ('admin', true, who);
  delete from santa.sessions where expires_at < now();
  tok := santa.new_token();
  insert into santa.sessions (token_hash, is_admin, expires_at)
    values (santa.hash_token(tok), true, now() + interval '30 days');
  return jsonb_build_object('ok', true, 'token', tok);
end
$$;

-- Same as before, but the first admin login also lasts 30 days.
create or replace function public.ss_admin_setup(p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s santa.settings;
  mid uuid;
  tok text;
  nm text := btrim(coalesce(p_name, ''));
begin
  select * into s from santa.settings where id = 1 for update;
  if s.admin_pin_hash is not null then
    perform santa.fail('already_setup');
  end if;
  if char_length(nm) < 1 or char_length(nm) > 40 then
    perform santa.fail('bad_name');
  end if;
  if p_pin is null or char_length(p_pin) < 6 or char_length(p_pin) > 64 then
    perform santa.fail('bad_pin');
  end if;
  insert into santa.members (name, code) values (nm, santa.new_code()) returning id into mid;
  update santa.settings
    set admin_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)),
        admin_member_id = mid
    where id = 1;
  tok := santa.new_token();
  insert into santa.sessions (token_hash, is_admin, expires_at)
    values (santa.hash_token(tok), true, now() + interval '30 days');
  return jsonb_build_object('token', tok);
end
$$;

revoke execute on all functions in schema santa from public, anon, authenticated;
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'ss\_%'
  loop
    execute format('revoke execute on function %s from public', f.sig);
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Stay signed in until Log out (also in migrations_sessions_never_expire.sql)
-- ---------------------------------------------------------------------------
-- Stay signed in until Log out. Safe to run more than once. Keeps all data.
--
-- Member and admin logins no longer run out (no time limit, no idle limit).
-- A login ends only when the person presses Log out, or when the admin
-- presses Reset phone, Reset all phones, Delete group or removes the person.
-- The app renews its cookie on every visit (browsers keep cookies 400 days).
--
-- Order does not matter: the app does not depend on this change.

-- logins that are still valid now never run out
update santa.sessions set expires_at = 'infinity' where expires_at > now() and expires_at <> 'infinity';

create or replace function public.ss_member_login(p_code text, p_device text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m santa.members;
  tok text;
  dh text;
  who text := case when nullif(btrim(coalesce(p_ip, '')), '') is null then null else santa.hash_token(btrim(p_ip)) end;
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if char_length(c) <> 6 then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  if p_device is null or char_length(p_device) < 32 or char_length(p_device) > 128 then
    return jsonb_build_object('ok', false, 'error', 'bad_device');
  end if;
  dh := santa.hash_token(p_device);
  select * into m from santa.members where code = c for update;
  -- The phone already linked to this code always gets back in, even during a lockout.
  if not coalesce(m.id is not null and m.device_hash = dh, false) then
    if santa.too_many_failures_from('member', who, 30, interval '10 minutes')
       or santa.too_many_failures('member', 300, interval '10 minutes') then
      return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
    end if;
    if m.id is null then
      insert into santa.attempts (kind, ok, who) values ('member', false, who);
      return jsonb_build_object('ok', false, 'error', 'bad_code');
    end if;
    -- a code belongs to the first phone that used it, until the admin resets it
    if m.device_hash is not null and m.device_hash <> dh then
      return jsonb_build_object('ok', false, 'error', 'code_in_use');
    end if;
  end if;
  update santa.members
    set first_login_at = coalesce(first_login_at, now()), last_seen_at = now(),
        device_hash = coalesce(device_hash, dh)
    where id = m.id;
  delete from santa.sessions where expires_at < now();
  delete from santa.attempts where at < now() - interval '1 day';
  tok := santa.new_token();
  insert into santa.sessions (token_hash, member_id, is_admin, expires_at)
    values (santa.hash_token(tok), m.id, false, 'infinity'::timestamptz);
  return jsonb_build_object('ok', true, 'token', tok, 'name', m.name);
end
$$;

create or replace function public.ss_admin_login(p_pin text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  h text;
  tok text;
  who text := case when nullif(btrim(coalesce(p_ip, '')), '') is null then null else santa.hash_token(btrim(p_ip)) end;
begin
  if santa.too_many_failures_from('admin', who, 10, interval '15 minutes')
     or santa.too_many_failures('admin', 30, interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts');
  end if;
  select admin_pin_hash into h from santa.settings where id = 1;
  if h is null then
    return jsonb_build_object('ok', false, 'error', 'not_setup');
  end if;
  if p_pin is null or extensions.crypt(p_pin, h) <> h then
    insert into santa.attempts (kind, ok, who) values ('admin', false, who);
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;
  insert into santa.attempts (kind, ok, who) values ('admin', true, who);
  delete from santa.sessions where expires_at < now();
  tok := santa.new_token();
  insert into santa.sessions (token_hash, is_admin, expires_at)
    values (santa.hash_token(tok), true, 'infinity'::timestamptz);
  return jsonb_build_object('ok', true, 'token', tok);
end
$$;

-- Same as before, but the first admin login never runs out either.
create or replace function public.ss_admin_setup(p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s santa.settings;
  mid uuid;
  tok text;
  nm text := btrim(coalesce(p_name, ''));
begin
  select * into s from santa.settings where id = 1 for update;
  if s.admin_pin_hash is not null then
    perform santa.fail('already_setup');
  end if;
  if char_length(nm) < 1 or char_length(nm) > 40 then
    perform santa.fail('bad_name');
  end if;
  if p_pin is null or char_length(p_pin) < 6 or char_length(p_pin) > 64 then
    perform santa.fail('bad_pin');
  end if;
  insert into santa.members (name, code) values (nm, santa.new_code()) returning id into mid;
  update santa.settings
    set admin_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)),
        admin_member_id = mid
    where id = 1;
  tok := santa.new_token();
  insert into santa.sessions (token_hash, is_admin, expires_at)
    values (santa.hash_token(tok), true, 'infinity'::timestamptz);
  return jsonb_build_object('token', tok);
end
$$;

revoke execute on all functions in schema santa from public, anon, authenticated;
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'ss\_%'
  loop
    execute format('revoke execute on function %s from public', f.sig);
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end
$$;
