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
