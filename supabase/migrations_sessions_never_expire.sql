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
