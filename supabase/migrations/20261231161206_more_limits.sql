-- The rest of the security scan's findings that the database can fix.

-- 1. A sign-in stops working the moment it's signed out, not when its token runs out an hour later
create function private.live_session() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = auth.uid())
$$;
revoke all on function private.live_session() from public, anon, authenticated;
grant execute on function private.live_session() to authenticated;
create policy "still signed in" on public.profiles as restrictive for all to authenticated using ((select private.live_session())) with check ((select private.live_session()));
create policy "still signed in" on public.ride_requests as restrictive for all to authenticated using ((select private.live_session())) with check ((select private.live_session()));
create policy "still signed in" on public.companies as restrictive for all to authenticated using ((select private.live_session())) with check ((select private.live_session()));
create policy "still signed in" on public.vehicles as restrictive for all to authenticated using ((select private.live_session())) with check ((select private.live_session()));
create policy "still signed in" on public.drivers as restrictive for all to authenticated using ((select private.live_session())) with check ((select private.live_session()));
create or replace function private.start_email_step() returns text language plpgsql security definer set search_path = '' as $$
declare t text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  if auth.uid() is null or not private.live_session() or not private.signed_in_with(array['password']) then return null; end if;
  insert into private.email_tickets (session_id, user_id, ticket_hash, used_app)
    values ((auth.jwt() ->> 'session_id')::uuid, auth.uid(), sha256(convert_to(t, 'UTF8')), coalesce(auth.jwt() ->> 'aal' = 'aal2', false))
    on conflict (session_id) do update set ticket_hash = excluded.ticket_hash, used_app = excluded.used_app, made_at = now();
  return t;
end $$;
create or replace function private.finish_email_step(ticket text) returns boolean language plpgsql security definer set search_path = '' as $$
declare app boolean;
begin
  if auth.uid() is null or not private.live_session() or not private.signed_in_with(array['otp', 'magiclink', 'recovery', 'email/signup']) then return false; end if;
  delete from private.email_tickets t where t.user_id = auth.uid() and t.ticket_hash = sha256(convert_to(ticket, 'UTF8')) and t.made_at > now() - interval '1 hour' returning t.used_app into app;
  if not found then return false; end if;
  insert into private.email_sessions (session_id, user_id) values ((auth.jwt() ->> 'session_id')::uuid, auth.uid()) on conflict do nothing;
  if app then insert into private.trusted_apps (factor_id, user_id) select f.id, f.user_id from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified' on conflict do nothing; end if;
  return true;
end $$;
create or replace function private.two_steps() returns boolean language sql stable security definer set search_path = '' as $$
  select ((select auth.jwt() ->> 'aal') = 'aal2' and private.live_session() and (
      not exists (select 1 from public.companies c where c.owner_id = (select auth.uid()))
      or exists (select 1 from private.trusted_apps t join auth.mfa_factors f on f.id = t.factor_id where t.user_id = (select auth.uid()) and f.status = 'verified')))
    or exists (select 1 from private.phone_sessions s where s.user_id = (select auth.uid()) and s.session_id = (select (auth.jwt() ->> 'session_id')::uuid))
    or exists (select 1 from private.email_sessions s where s.user_id = (select auth.uid()) and s.session_id = (select (auth.jwt() ->> 'session_id')::uuid))
$$;

create or replace function private.recovery_email() returns text language sql stable security definer set search_path = '' as $$
  select left(r.email, 1) || '•••' || substr(r.email, strpos(r.email, '@')) from private.recovery_emails r where r.user_id = (select auth.uid()) and private.live_session()
$$;

-- 2. Typing in an ID number doesn't stop anyone else using it. Only a number that has passed the check is "in use".
create or replace function private.pass_on_id() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(encode(old.id_hash, 'hex'), 0));
  if not exists (select 1 from private.identities i join auth.users u on u.id = i.user_id where i.id_hash = old.id_hash) then
    update public.profiles p set status = 'unverified', help_asked_at = null from private.id_numbers i where i.id_hash = old.id_hash and i.user_id = p.id and p.status = 'in_use';
  end if;
  return null;
end $$;
update public.profiles p set status = 'unverified', help_asked_at = null from private.id_numbers i
  where i.user_id = p.id and p.status = 'in_use' and not exists (select 1 from private.identities d where d.id_hash = i.id_hash);
create or replace function private.save_details(p_name text, p_surname text, p_mobile text, p_id text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n text := nullif(regexp_replace(coalesce(p_id, ''), '\s', '', 'g'), ''); born date; k text; h bytea; had bytea; mine public.profiles;
begin
  if me is null or not private.live_session() then raise exception 'Please sign in again.'; end if;
  if exists (select 1 from public.profiles p where p.id = me and p.status = 'blocked') then raise exception 'This account is blocked, so its details can''t be changed.'; end if;
  if n is not null then
    born := private.id_birth_date(n);
    if born is null then raise exception 'Check the ID number. One of the numbers looks wrong.'; end if;
    if born > current_date - interval '18 years' then raise exception 'You need to be 18 or older to have an account. Please ask a parent or guardian to sign up.'; end if;
    select decrypted_secret into strict k from vault.decrypted_secrets where name = 'id_number_key';
    h := extensions.hmac(n, k, 'sha256');
    select i.id_hash into had from private.id_numbers i where i.user_id = me;
    if had <> h and (select i.changes from private.id_numbers i where i.user_id = me) >= 5 then raise exception 'You''ve changed your ID number too many times. Please contact us.'; end if;
    -- The numbers are always locked before any account, and in the same order, so two people saving at once can't block each other
    perform pg_advisory_xact_lock(x) from (select distinct hashtextextended(encode(b, 'hex'), 0) x from unnest(array[h, had]) b where b is not null order by 1) l;
  end if;
  insert into public.profiles (id, name, surname, mobile) values (me, btrim(p_name), btrim(p_surname), p_mobile)
    on conflict (id) do update set name = excluded.name, surname = excluded.surname, mobile = excluded.mobile returning * into mine;
  if n is null then
    if not mine.has_id then raise exception 'Please fill in your ID number.'; end if;
    return mine;
  end if;
  if mine.status in ('live', 'paused', 'blocked') then raise exception 'Your ID can''t be changed here. Please contact us.'; end if;
  if had = h then return mine; end if; -- same number again, so they keep their place
  update public.profiles set has_id = true, help_asked_at = null, status = case when exists (
      select 1 from private.identities i where i.id_hash = h and i.user_id <> me) then 'in_use' else 'unverified' end
    where id = me returning * into mine;
  insert into private.id_numbers as i (user_id, id_hash, locked) values (me, h, extensions.pgp_sym_encrypt(n, k))
    on conflict (user_id) do update set id_hash = excluded.id_hash, locked = excluded.locked, saved_at = now(), changes = i.changes + 1;
  return mine;
end $$;
create or replace function private.ask_for_help() returns public.profiles language plpgsql security definer set search_path = '' as $$
declare mine public.profiles;
begin
  if not private.live_session() then raise exception 'Please sign in again.'; end if;
  select * into mine from public.profiles p where p.id = auth.uid() for update;
  if mine.status = 'in_use' and mine.help_asked_at is null then
    update public.profiles set help_asked_at = now() where id = mine.id returning * into mine;
    insert into private.notices (user_id, kind) values (mine.id, 'help');
  elsif mine.status = 'blocked' and mine.review_asked_at is null then
    if mine.blocked_at < now() - interval '30 days' then raise exception 'The 30 days to ask for a review are over.'; end if;
    update public.profiles set review_asked_at = now() where id = mine.id returning * into mine;
    insert into private.notices (user_id, kind) values (mine.id, 'review');
  end if;
  return mine;
end $$;
create function private.lock_id(p_user uuid) returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(encode(i.id_hash, 'hex'), 0)) from private.id_numbers i where i.user_id = p_user
$$;

-- 3. Admins. The invitation needs a code that's handed over in person, so a stolen password or inbox can't take it:
--   select private.invite_admin('name@example.com');
-- The app has to be the one used for this very sign-in.
alter table private.admins add column invite_code text, add column invite_tries smallint not null default 0;
create function private.invite_admin(p_email text) returns text language plpgsql set search_path = '' as $$
declare u uuid; c text := encode(extensions.gen_random_bytes(5), 'hex');
begin
  select a.id into u from auth.users a where lower(a.email) = lower(btrim(p_email)) and a.email_confirmed_at is not null;
  if u is null then raise exception 'No confirmed account for that email.'; end if;
  insert into private.admins (user_id, invite_code) values (u, c) on conflict (user_id) do update set factor_id = null, invited_at = now(), invite_code = c, invite_tries = 0;
  return c;
end $$;
create or replace function private.admin_state() returns text language plpgsql security definer set search_path = '' as $$
declare a private.admins; used uuid; fresh boolean;
begin
  select * into a from private.admins x where x.user_id = auth.uid();
  if a.user_id is null then return 'no'; end if;
  if a.factor_id is null then
    if a.invited_at < now() - interval '1 day' or a.invite_code is null or a.invite_tries >= 5 then return 'no'; end if;
    if not exists (select 1 from auth.mfa_factors m where m.user_id = a.user_id and m.status = 'verified' and m.factor_type = 'totp') then return 'setup'; end if;
  elsif not exists (select 1 from auth.mfa_factors m where m.id = a.factor_id and m.user_id = a.user_id and m.status = 'verified' and m.factor_type = 'totp') then return 'no'; end if;
  select m.id into used from auth.sessions s join auth.mfa_factors m on m.id = s.factor_id
    where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = a.user_id and m.user_id = a.user_id and m.status = 'verified' and m.factor_type = 'totp';
  fresh := coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) m
    where m ->> 'method' = 'totp' and (m ->> 'timestamp')::numeric > extract(epoch from now()) - 43200);
  if used is null or not fresh then return 'code'; end if;
  if a.factor_id is null then return 'invite'; end if;
  return case when used = a.factor_id then 'ok' else 'code' end;
end $$;
create function private.admin_join(p_code text) returns text language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from private.admins x where x.user_id = auth.uid() for update;
  if private.admin_state() <> 'invite' then return private.admin_state(); end if;
  if not exists (select 1 from private.admins x where x.user_id = auth.uid() and x.invite_code = lower(btrim(p_code))) then
    update private.admins set invite_tries = invite_tries + 1 where user_id = auth.uid(); return 'wrong';
  end if;
  update private.admins set invite_code = null, factor_id = (select s.factor_id from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid) where user_id = auth.uid();
  insert into private.admin_log (admin_email, act, about) select u.email, 'joined', u.email from auth.users u where u.id = auth.uid();
  return private.admin_state();
end $$;
create function public.admin_join(p_code text) returns text language sql set search_path = '' as $$ select private.admin_join(p_code) $$;

-- An approval is for what the admin saw. If it changed after they opened the page, it's refused.
drop function public.admin_do(text, uuid, text, date, text);
drop function private.admin_do(text, uuid, text, date, text);
create function private.admin_do(p_act text, p_id uuid, p_note text, p_until date, p_id_number text, p_seen text) returns text language plpgsql security definer set search_path = '' as $$
declare about text; was text; mail text; note text := nullif(btrim(p_note), ''); did text := 'done';
begin
  perform private.admin_only();
  if char_length(note) > 500 then raise exception 'Keep the note under 500 letters.'; end if;
  if p_act in ('verify', 'pause', 'unpause', 'let_back', 'keep_blocked') then
    perform private.lock_id(p_id);
    select u.email, p.status into mail, was from auth.users u join public.profiles p on p.id = u.id where u.id = p_id for update of p;
    if mail is null then raise exception 'We can''t find that account.'; end if;
    about := mail;
    if p_id = auth.uid() and p_act <> 'unpause' then raise exception 'You can''t do that to your own account.'; end if;
    if note is null then raise exception 'Write a short note about why.'; end if;
    if p_act = 'verify' then
      if was not in ('unverified', 'in_use') then raise exception 'That account can''t be verified right now.'; end if;
      if not exists (select 1 from private.id_numbers i where i.user_id = p_id) then raise exception 'They haven''t given an ID number yet.'; end if;
      -- The number on the ID that was checked must be the one they typed in. The account is locked above, so it can't change in between.
      if not exists (select 1 from private.id_numbers i where i.user_id = p_id and i.id_hash = extensions.hmac(regexp_replace(coalesce(p_id_number, ''), '\s', '', 'g'),
        (select decrypted_secret from vault.decrypted_secrets where name = 'id_number_key'), 'sha256')) then raise exception 'That isn''t the ID number on this account, so don''t verify it. Check what you typed, then ask them which ID number they gave.'; end if;
      if private.identity_passed(p_id) <> 'live' then raise exception 'Another verified account already has this ID number, so this one can''t be verified.'; end if;
    elsif p_act = 'pause' then
      if was not in ('unverified', 'live') then raise exception 'That account can''t be paused right now.'; end if;
      update public.profiles set status = 'paused' where id = p_id;
    elsif p_act = 'unpause' then
      if was <> 'paused' then raise exception 'That account isn''t paused.'; end if;
      update public.profiles set status = case when exists (select 1 from private.identities i where i.user_id = p_id) then 'live' else 'unverified' end where id = p_id;
    else
      if was <> 'blocked' then raise exception 'That account isn''t blocked.'; end if;
      did := private.finish_review(mail, p_act = 'let_back');
    end if;
  elsif p_act in ('company_approve', 'company_pause') then
    update public.companies set status = case p_act when 'company_approve' then 'approved' else 'paused' end where id = p_id and (p_act <> 'company_approve' or name = p_seen) returning name into about;
  elsif p_act in ('vehicle_approve', 'vehicle_pause', 'driver_approve', 'driver_pause') then
    if p_act like '%approve' and (p_until is null or p_until < current_date) then raise exception 'Choose the date the first document runs out. It must be in the future.'; end if;
    if p_act like 'vehicle%' then
      update public.vehicles v set status = case when p_act = 'vehicle_approve' then 'approved' else 'paused' end, checked_until = case when p_act = 'vehicle_approve' then p_until else v.checked_until end
        from public.companies c where v.id = p_id and c.id = v.company_id and (p_act <> 'vehicle_approve' or concat_ws('|', v.plate, v.make, v.seats) = p_seen) returning v.plate || ' (' || c.name || ')' into about;
    else
      update public.drivers d set status = case when p_act = 'driver_approve' then 'approved' else 'paused' end, checked_until = case when p_act = 'driver_approve' then p_until else d.checked_until end
        from public.companies c where d.id = p_id and c.id = d.company_id and (p_act <> 'driver_approve' or d.name = p_seen) returning d.name || ' (' || c.name || ')' into about;
    end if;
    if p_act like '%approve' then note := concat_ws('. ', 'Until ' || p_until, note); end if;
  else raise exception 'We don''t know how to do that.'; end if;
  if about is null then raise exception 'It''s been changed or removed since you opened this page. Refresh the page and check it again.'; end if;
  insert into private.admin_log (admin_email, act, about, note) select u.email, p_act, about, note from auth.users u where u.id = auth.uid();
  return did;
end $$;
create function public.admin_do(p_act text, p_id uuid, p_note text default null, p_until date default null, p_id_number text default null, p_seen text default null) returns text language sql set search_path = '' as $$ select private.admin_do(p_act, p_id, p_note, p_until, p_id_number, p_seen) $$;
revoke all on function private.lock_id(uuid), private.invite_admin(text), private.admin_join(text), public.admin_join(text), private.admin_do(text, uuid, text, date, text, text), public.admin_do(text, uuid, text, date, text, text) from public, anon, authenticated;
grant execute on function private.admin_join(text), public.admin_join(text), private.admin_do(text, uuid, text, date, text, text), public.admin_do(text, uuid, text, date, text, text) to authenticated;

-- 4. Recovery codes belong to the browser that asked for them, so a stranger can't use up the owner's tries, and
-- signed-out requests and signed-in ones have their own daily totals. "asker" is a scrambled internet address.
alter table private.recovery_codes add column ticket uuid, add column asker bytea;
create index recovery_codes_asker_idx on private.recovery_codes (asker, sent_at) where asker is not null;
drop function private.start_recovery(text, text);
drop function private.check_recovery(text, text);
drop function private.recovery_try_failed(uuid);
drop function private.new_recovery_code(uuid, text, text, text);
create function private.new_recovery_code(p_user uuid, p_use text, p_email text, p_code text, p_ticket uuid default null, p_asker bytea default null) returns text language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727275);
  delete from private.recovery_codes c where c.sent_at < now() - interval '1 day';
  if (select count(*) from private.recovery_codes c where c.user_id = p_user and c.use = p_use and c.sent_at > now() - interval '1 hour') >= (case p_use when 'add' then 5 else 15 end)
    or (select count(*) from private.recovery_codes c where c.user_id = p_user and c.use = p_use) >= (case p_use when 'add' then 10 else 40 end)
    or (select count(*) from private.recovery_codes c where c.asker = p_asker and c.sent_at > now() - interval '1 hour') >= 5
    or (select count(*) from private.recovery_codes c where c.use = p_use) >= (case p_use when 'add' then 300 else 500 end) -- a day, for everyone
  then return 'limit'; end if;
  insert into private.recovery_codes (user_id, use, email, code_hash, ticket, asker) values (p_user, p_use, p_email, sha256(convert_to(p_user || p_use || p_code, 'UTF8')), p_ticket, p_asker);
  return 'send';
end $$;
create function private.start_recovery(p_email text, p_code text, p_ticket uuid, p_asker bytea, out state text, out send_to text) language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select r.user_id, r.email into u, send_to from private.recovery_emails r join auth.users a on a.id = r.user_id
    where lower(a.email) = lower(p_email) and a.email_confirmed_at is not null and r.added_at < now() - interval '3 days';
  state := case when u is null then 'none' else private.new_recovery_code(u, 'get-in', send_to, p_code, p_ticket, p_asker) end;
end $$;
create function private.check_recovery(p_email text, p_code text, p_ticket uuid, out user_id uuid, out new_email text, out has_app boolean) language plpgsql set search_path = '' as $$
declare c private.recovery_codes;
begin
  select x.* into c from private.recovery_codes x join auth.users a on a.id = x.user_id where lower(a.email) = lower(p_email) and x.use = 'get-in' and x.ticket = p_ticket order by x.id desc limit 1 for update of x;
  if c.id is null or c.tries >= 5 or c.sent_at < now() - interval '15 minutes' then return; end if;
  if c.code_hash <> sha256(convert_to(c.user_id || c.use || p_code, 'UTF8')) then update private.recovery_codes set tries = tries + 1 where id = c.id; return; end if;
  user_id := c.user_id; new_email := c.email; has_app := exists (select 1 from auth.mfa_factors f where f.user_id = c.user_id and f.status = 'verified');
end $$;
create function private.recovery_try_failed(p_ticket uuid) returns void language sql set search_path = '' as $$ update private.recovery_codes set tries = tries + 1 where ticket = p_ticket $$;
revoke all on function private.new_recovery_code(uuid, text, text, text, uuid, bytea), private.start_recovery(text, text, uuid, bytea), private.check_recovery(text, text, uuid), private.recovery_try_failed(uuid) from public, anon, authenticated;

-- 5. SMS codes. Signing out no longer wipes the count, and an account with a company takes its first number only after the email step.
alter table private.phone_codes drop constraint phone_codes_session_id_fkey, add column first boolean not null default true;
create function private.needs_email_first(p_user uuid, p_session uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.companies c where c.owner_id = p_user) and not exists (select 1 from private.email_sessions s where s.session_id = p_session and s.user_id = p_user)
$$;
revoke all on function private.needs_email_first(uuid, uuid) from public, anon, authenticated;
create or replace function private.start_phone_code(p_user uuid, p_session uuid, p_phone text, p_code text, out state text, out phone text)
language plpgsql set search_path = '' as $$
declare last private.phone_codes; saved boolean;
begin
  perform pg_advisory_xact_lock(727274);
  if exists (select 1 from private.phone_sessions s where s.session_id = p_session and s.user_id = p_user) then state := 'done'; return; end if;
  select p.phone into phone from private.phones p where p.user_id = p_user;
  if phone is null and exists (select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified') then state := 'app'; return; end if;
  saved := phone is not null;
  if not saved and private.needs_email_first(p_user, p_session) then state := 'email'; return; end if;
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
    or (select count(*) from private.phone_codes c where not saved and c.phone = start_phone_code.phone and c.sent_at > now() - interval '1 hour') >= 5
    -- A day, for everyone, so nobody can run up the SMS bill. New numbers have their own share, so they can't use up everyone else's.
    or (select count(*) from private.phone_codes c where c.first = not saved) >= 100
  then state := 'limit'; return; end if;
  insert into private.phone_codes (user_id, session_id, phone, first, code_hash) values (p_user, p_session, phone, not saved, sha256(convert_to(p_session || p_code, 'UTF8')));
  state := 'send';
end $$;
create or replace function private.check_phone_code(p_user uuid, p_session uuid, p_code text) returns boolean
language plpgsql set search_path = '' as $$
declare c private.phone_codes;
begin
  select * into c from private.phone_codes x where x.session_id = p_session and x.user_id = p_user order by x.id desc limit 1 for update;
  if c.id is null or c.tries >= 5 or c.sent_at < now() - interval '5 minutes' then return false; end if;
  update private.phone_codes set tries = tries + 1 where id = c.id;
  if c.code_hash <> sha256(convert_to(p_session || p_code, 'UTF8')) then return false; end if;
  if not exists (select 1 from private.phones p where p.user_id = p_user) and exists (select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified') then return false; end if;
  if not exists (select 1 from private.phones p where p.user_id = p_user) and private.needs_email_first(p_user, p_session) then return false; end if;
  insert into private.phones (user_id, phone) values (p_user, c.phone) on conflict (user_id) do nothing;
  -- Another sign-in may have set a different number in the meantime
  if not exists (select 1 from private.phones p where p.user_id = p_user and p.phone = c.phone) then return false; end if;
  update private.phone_codes set tries = 5 where id = c.id;
  insert into private.phone_sessions (session_id, user_id) values (p_session, p_user) on conflict do nothing;
  return true;
end $$;

-- 6. If someone else signed up with a person's email first, "Forgot password" confirms the email. Their password goes at that same moment.
create function private.drop_old_password() returns trigger language plpgsql set search_path = '' as $$ begin new.encrypted_password := null; return new; end $$;
revoke all on function private.drop_old_password() from public, anon, authenticated;
create trigger drop_old_password before update of email_confirmed_at on auth.users for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null and old.recovery_sent_at is not null) execute function private.drop_old_password();

-- 7. A paused vehicle or driver stays put until Shuttlr unpauses it
create function private.paused_stays() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and old.status = 'paused' then raise exception 'This is paused, so it can''t be changed or removed. Please contact us.' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.paused_stays() from public, anon, authenticated;
create trigger a_paused_stays before update or delete on public.vehicles for each row execute function private.paused_stays();
create trigger a_paused_stays before update or delete on public.drivers for each row execute function private.paused_stays();
create or replace function private.limit_rows() returns trigger language plpgsql set search_path = '' as $$
declare n integer;
begin
  if current_user <> 'authenticated' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || coalesce(to_jsonb(new) ->> 'company_id', to_jsonb(new) ->> 'user_id'), 0)); -- so adding many at once can't get past it
  if tg_table_name = 'ride_requests' then select count(*) into n from public.ride_requests where user_id = new.user_id;
  elsif tg_table_name = 'vehicles' then select count(*) into n from public.vehicles where company_id = new.company_id;
  else select count(*) into n from public.drivers where company_id = new.company_id; end if;
  if n >= 50 then raise exception 'You can add up to 50. Contact Shuttlr if you need more.' using errcode = 'P0001'; end if;
  return new;
end $$;

-- 8. Spaces count towards the length too
alter table public.ride_requests add check (char_length(event) <= 160), add check (char_length(leaving_from) <= 100);
alter table public.companies add check (char_length(name) <= 120), add check (char_length(contact_name) <= 100), add check (char_length(area) <= 100);
alter table public.vehicles add check (char_length(make) <= 80);
alter table public.drivers add check (char_length(name) <= 100);
