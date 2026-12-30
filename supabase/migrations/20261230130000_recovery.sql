-- A second email address for getting back in after losing the first one. It counts once a code sent to it has been
-- typed in, and adding it takes the account's password. Using it makes it the sign-in email. Someone with an
-- authenticator app also needs their password for that, so one stolen inbox isn't enough to get past the app.
-- Only the "recovery" function uses these tables.
create table private.recovery_emails (
  user_id uuid primary key references auth.users on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 200),
  added_at timestamptz not null default now()
);
create table private.recovery_codes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  use text not null check (use in ('add', 'get-in')),
  email text not null,
  code_hash bytea not null,
  tries smallint not null default 0,
  sent_at timestamptz not null default now()
);
create index recovery_codes_user_id_idx on private.recovery_codes (user_id, use, id);
create index recovery_codes_sent_at_idx on private.recovery_codes (sent_at);
alter table private.recovery_emails enable row level security;
alter table private.recovery_codes enable row level security;

create function private.new_recovery_code(p_user uuid, p_use text, p_email text, p_code text) returns text language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727275);
  delete from private.recovery_codes c where c.sent_at < now() - interval '1 day';
  if (select count(*) from private.recovery_codes c where c.user_id = p_user and c.use = p_use and c.sent_at > now() - interval '1 hour') >= 5
    or (select count(*) from private.recovery_codes) >= 300 -- a day, for everyone
  then return 'limit'; end if;
  insert into private.recovery_codes (user_id, use, email, code_hash) values (p_user, p_use, p_email, sha256(convert_to(p_user || p_use || p_code, 'UTF8')));
  return 'send';
end $$;
-- The last code only, for 15 minutes, with 5 wrong tries
create function private.right_recovery_code(p_user uuid, p_use text, p_code text) returns text language plpgsql set search_path = '' as $$
declare c private.recovery_codes;
begin
  select * into c from private.recovery_codes x where x.user_id = p_user and x.use = p_use order by x.id desc limit 1 for update;
  if c.id is null or c.tries >= 5 or c.sent_at < now() - interval '15 minutes' then return null; end if;
  if c.code_hash <> sha256(convert_to(p_user || p_use || p_code, 'UTF8')) then update private.recovery_codes set tries = tries + 1 where id = c.id; return null; end if;
  return c.email;
end $$;

-- Adding one
create function private.start_recovery_email(p_user uuid, p_email text, p_code text) returns text language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from auth.users u where u.id = p_user and lower(u.email) = lower(p_email)) then return 'same'; end if;
  return private.new_recovery_code(p_user, 'add', lower(p_email), p_code);
end $$;
create function private.finish_recovery_email(p_user uuid, p_code text) returns text language plpgsql set search_path = '' as $$
declare e text := private.right_recovery_code(p_user, 'add', p_code);
begin
  if e is null then return 'wrong'; end if;
  delete from private.recovery_codes where user_id = p_user and use = 'add';
  if exists (select 1 from auth.users u where lower(u.email) = e) then return 'taken'; end if; -- it's their inbox, so they can know
  insert into private.recovery_emails (user_id, email) values (p_user, e) on conflict (user_id) do update set email = excluded.email, added_at = now();
  delete from private.recovery_codes where user_id = p_user; -- codes sent to the one before
  insert into private.notices (user_id, kind) values (p_user, 'recovery_added');
  return 'done';
end $$;

-- Getting in with it
create function private.start_recovery(p_email text, p_code text, out state text, out send_to text) language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select r.user_id, r.email into u, send_to from private.recovery_emails r join auth.users a on a.id = r.user_id where lower(a.email) = lower(p_email) and a.email_confirmed_at is not null;
  state := case when u is null then 'none' else private.new_recovery_code(u, 'get-in', send_to, p_code) end;
end $$;
create function private.check_recovery(p_email text, p_code text, out user_id uuid, out new_email text, out has_app boolean) language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select a.id into u from auth.users a where lower(a.email) = lower(p_email);
  new_email := private.right_recovery_code(u, 'get-in', p_code);
  if new_email is null then return; end if;
  user_id := u; has_app := exists (select 1 from auth.mfa_factors f where f.user_id = u and f.status = 'verified');
end $$;
create function private.recovery_try_failed(p_user uuid) returns void language sql set search_path = '' as $$
  update private.recovery_codes set tries = tries + 1 where id = (select max(id) from private.recovery_codes where user_id = p_user and use = 'get-in')
$$;
-- After the sign-in email has changed: sign out everywhere, and tell the old address
create function private.finish_recovery(p_user uuid, p_old_email text) returns void language plpgsql set search_path = '' as $$
begin
  delete from auth.sessions where user_id = p_user;
  delete from private.recovery_codes where user_id = p_user;
  delete from private.recovery_emails where user_id = p_user;
  insert into private.notices (user_id, kind, send_to) values (p_user, 'recovered', p_old_email);
end $$;

-- What the account page shows, with most of the address hidden
create function private.recovery_email() returns text language sql stable security definer set search_path = '' as $$
  select left(r.email, 1) || '•••' || substr(r.email, strpos(r.email, '@')) from private.recovery_emails r where r.user_id = (select auth.uid())
$$;
create function public.recovery_email() returns text language sql stable set search_path = '' as $$ select private.recovery_email() $$;

revoke all on private.recovery_emails, private.recovery_codes from public, anon, authenticated;
revoke all on function private.new_recovery_code(uuid, text, text, text), private.right_recovery_code(uuid, text, text), private.start_recovery_email(uuid, text, text), private.finish_recovery_email(uuid, text), private.start_recovery(text, text), private.check_recovery(text, text), private.recovery_try_failed(uuid), private.finish_recovery(uuid, text), private.recovery_email(), public.recovery_email() from public, anon, authenticated;
grant execute on function private.recovery_email(), public.recovery_email() to authenticated;
