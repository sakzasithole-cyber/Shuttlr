-- Shuttle accounts need two steps: a code by email, then either a code by SMS or one from an
-- authenticator app. Each account has one or the other, so knowing someone's email isn't enough to add a new one.
-- Until a sign-in has done both, nothing about the company can be read or changed.
-- Only the phone-code function (supabase/functions) uses these tables, and visitors can't reach them.
create table private.phones (
  user_id uuid primary key references auth.users on delete cascade,
  phone text not null check (phone ~ '^\+27[6-8][0-9]{8}$'),
  created_at timestamptz not null default now()
);
create table private.phone_codes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  session_id uuid not null references auth.sessions on delete cascade,
  phone text not null check (phone ~ '^\+27[6-8][0-9]{8}$'),
  code_hash bytea not null,
  tries smallint not null default 0,
  sent_at timestamptz not null default now()
);
create index phone_codes_user_id_idx on private.phone_codes (user_id, sent_at);
create index phone_codes_session_id_idx on private.phone_codes (session_id);
create index phone_codes_phone_idx on private.phone_codes (phone, sent_at);
create index phone_codes_sent_at_idx on private.phone_codes (sent_at);
-- Sign-ins that finished both steps. They go when the person signs out.
create table private.phone_sessions (
  session_id uuid primary key references auth.sessions on delete cascade,
  user_id uuid not null references auth.users on delete cascade
);
create index phone_sessions_user_id_idx on private.phone_sessions (user_id);
alter table private.phones enable row level security;
alter table private.phone_codes enable row level security;
alter table private.phone_sessions enable row level security;

-- Gets a code ready to send. The number can only be chosen while the account has none.
-- State is "done", "app" (uses an authenticator app), "phone" (needs a number), "wait" (just sent), "limit", or "send".
create function private.start_phone_code(p_user uuid, p_session uuid, p_phone text, p_code text, out state text, out phone text)
language plpgsql set search_path = '' as $$
declare last private.phone_codes;
begin
  perform pg_advisory_xact_lock(727274);
  if exists (select 1 from private.phone_sessions s where s.session_id = p_session and s.user_id = p_user) then state := 'done'; return; end if;
  select p.phone into phone from private.phones p where p.user_id = p_user;
  if phone is null and exists (select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified') then state := 'app'; return; end if;
  phone := coalesce(phone, p_phone);
  if phone is null then
    -- Coming back to the page: carry on with the code already sent
    select c.phone into phone from private.phone_codes c where c.session_id = p_session and c.sent_at > now() - interval '5 minutes' order by c.id desc limit 1;
    state := case when phone is null then 'phone' else 'wait' end; return;
  end if;
  select * into last from private.phone_codes c where c.session_id = p_session order by c.id desc limit 1;
  if last.phone = start_phone_code.phone and last.sent_at > now() - interval '1 minute' then state := 'wait'; return; end if;
  delete from private.phone_codes c where c.sent_at < now() - interval '1 day';
  if (select count(*) from private.phone_codes c where c.user_id = p_user and c.sent_at > now() - interval '1 hour') >= 5
    or (select count(*) from private.phone_codes c where c.phone = start_phone_code.phone and c.sent_at > now() - interval '1 hour') >= 5
    or (select count(*) from private.phone_codes) >= 200 -- a day, for everyone, so nobody can run up the SMS bill
  then state := 'limit'; return; end if;
  insert into private.phone_codes (user_id, session_id, phone, code_hash) values (p_user, p_session, phone, sha256(convert_to(p_session || p_code, 'UTF8')));
  state := 'send';
end $$;

-- True if it's the last code sent to this sign-in, it's under 5 minutes old and there were fewer than 5 wrong tries
create function private.check_phone_code(p_user uuid, p_session uuid, p_code text) returns boolean
language plpgsql set search_path = '' as $$
declare c private.phone_codes;
begin
  select * into c from private.phone_codes x where x.session_id = p_session and x.user_id = p_user order by x.id desc limit 1 for update;
  if c.id is null or c.tries >= 5 or c.sent_at < now() - interval '5 minutes' then return false; end if;
  update private.phone_codes set tries = tries + 1 where id = c.id;
  if c.code_hash <> sha256(convert_to(p_session || p_code, 'UTF8')) then return false; end if;
  if not exists (select 1 from private.phones p where p.user_id = p_user) and exists (select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified') then return false; end if;
  insert into private.phones (user_id, phone) values (p_user, c.phone) on conflict (user_id) do nothing;
  -- Another sign-in may have set a different number in the meantime
  if not exists (select 1 from private.phones p where p.user_id = p_user and p.phone = c.phone) then return false; end if;
  update private.phone_codes set tries = 5 where id = c.id;
  insert into private.phone_sessions (session_id, user_id) values (p_session, p_user) on conflict do nothing;
  return true;
end $$;

-- Says only whether the person asking has done both steps, so it's safe for them to call
create function private.two_steps() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.phone_sessions s where s.user_id = (select auth.uid()) and s.session_id = (select (auth.jwt() ->> 'session_id')::uuid))
    or ((select auth.jwt() ->> 'aal') = 'aal2' and not exists (select 1 from private.phones p where p.user_id = (select auth.uid())))
$$;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.two_steps() to authenticated;

drop policy "two steps" on public.companies;
drop policy "two steps" on public.vehicles;
drop policy "two steps" on public.drivers;
create policy "two steps" on public.companies as restrictive for all to authenticated using ((select private.two_steps())) with check ((select private.two_steps()));
create policy "two steps" on public.vehicles as restrictive for all to authenticated using ((select private.two_steps())) with check ((select private.two_steps()));
create policy "two steps" on public.drivers as restrictive for all to authenticated using ((select private.two_steps())) with check ((select private.two_steps()));
