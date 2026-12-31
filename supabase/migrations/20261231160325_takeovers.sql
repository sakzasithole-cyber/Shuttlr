-- Three ways into someone else's account, closed.

-- 1. A new authenticator app doesn't count for an account that already has a company until the person has also
-- done the email step from the sign-in that used the app. Otherwise a password alone could add an app and get in.
create table private.trusted_apps (
  factor_id uuid primary key references auth.mfa_factors on delete cascade,
  user_id uuid not null references auth.users on delete cascade
);
create index trusted_apps_user_id_idx on private.trusted_apps (user_id);
alter table private.trusted_apps enable row level security;
revoke all on private.trusted_apps from public, anon, authenticated;
insert into private.trusted_apps (factor_id, user_id) select f.id, f.user_id from auth.mfa_factors f join public.companies c on c.owner_id = f.user_id where f.status = 'verified';

-- The app used to add the company is trusted from the start
create function private.trust_first_app() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() = new.owner_id and auth.jwt() ->> 'aal' = 'aal2' then
    insert into private.trusted_apps (factor_id, user_id) select f.id, f.user_id from auth.mfa_factors f where f.user_id = new.owner_id and f.status = 'verified' on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function private.trust_first_app() from public, anon, authenticated;
create trigger trust_first_app after insert on public.companies for each row execute function private.trust_first_app();

alter table private.email_tickets add column used_app boolean not null default false;
create or replace function private.start_email_step() returns text language plpgsql security definer set search_path = '' as $$
declare t text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  if auth.uid() is null or not private.signed_in_with(array['password']) then return null; end if;
  insert into private.email_tickets (session_id, user_id, ticket_hash, used_app)
    values ((auth.jwt() ->> 'session_id')::uuid, auth.uid(), sha256(convert_to(t, 'UTF8')), coalesce(auth.jwt() ->> 'aal' = 'aal2', false))
    on conflict (session_id) do update set ticket_hash = excluded.ticket_hash, used_app = excluded.used_app, made_at = now();
  return t;
end $$;
create or replace function private.finish_email_step(ticket text) returns boolean language plpgsql security definer set search_path = '' as $$
declare app boolean;
begin
  if auth.uid() is null or not private.signed_in_with(array['otp', 'magiclink', 'recovery', 'email/signup']) then return false; end if;
  delete from private.email_tickets t where t.user_id = auth.uid() and t.ticket_hash = sha256(convert_to(ticket, 'UTF8')) and t.made_at > now() - interval '1 hour' returning t.used_app into app;
  if not found then return false; end if;
  insert into private.email_sessions (session_id, user_id) values ((auth.jwt() ->> 'session_id')::uuid, auth.uid()) on conflict do nothing;
  if app then insert into private.trusted_apps (factor_id, user_id) select f.id, f.user_id from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified' on conflict do nothing; end if;
  return true;
end $$;
create or replace function private.two_steps() returns boolean language sql stable security definer set search_path = '' as $$
  select ((select auth.jwt() ->> 'aal') = 'aal2' and (
      not exists (select 1 from public.companies c where c.owner_id = (select auth.uid()))
      or exists (select 1 from private.trusted_apps t join auth.mfa_factors f on f.id = t.factor_id where t.user_id = (select auth.uid()) and f.status = 'verified')))
    or exists (select 1 from private.phone_sessions s where s.user_id = (select auth.uid()) and s.session_id = (select (auth.jwt() ->> 'session_id')::uuid))
    or exists (select 1 from private.email_sessions s where s.user_id = (select auth.uid()) and s.session_id = (select (auth.jwt() ->> 'session_id')::uuid))
$$;

-- 2. A recovery email starts working after 3 days, and changing the password removes it. The person gets an email
-- when one is added, so they have time to stop someone who only knows their password.
create or replace function private.start_recovery(p_email text, p_code text, out state text, out send_to text) language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select r.user_id, r.email into u, send_to from private.recovery_emails r join auth.users a on a.id = r.user_id
    where lower(a.email) = lower(p_email) and a.email_confirmed_at is not null and r.added_at < now() - interval '3 days';
  state := case when u is null then 'none' else private.new_recovery_code(u, 'get-in', send_to, p_code) end;
end $$;
create function private.password_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from private.recovery_emails where user_id = new.id;
  update private.recovery_codes set tries = 5 where user_id = new.id;
  return null;
end $$;
revoke all on function private.password_changed() from public, anon, authenticated;
create trigger password_changed after update of encrypted_password on auth.users for each row
  when (old.encrypted_password is distinct from new.encrypted_password) execute function private.password_changed();

-- 3. To verify someone, the admin types the number from the ID they checked. It's compared, and never saved.
drop function public.admin_do(text, uuid, text, date);
drop function private.admin_do(text, uuid, text, date);
create function private.admin_do(p_act text, p_id uuid, p_note text, p_until date, p_id_number text) returns text language plpgsql security definer set search_path = '' as $$
declare about text; was text; mail text; note text := nullif(btrim(p_note), ''); did text := 'done';
begin
  perform private.admin_only();
  if char_length(note) > 500 then raise exception 'Keep the note under 500 letters.'; end if;
  if p_act in ('verify', 'pause', 'unpause', 'let_back', 'keep_blocked') then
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
    update public.companies set status = case p_act when 'company_approve' then 'approved' else 'paused' end where id = p_id returning name into about;
  elsif p_act in ('vehicle_approve', 'vehicle_pause', 'driver_approve', 'driver_pause') then
    if p_act like '%approve' and (p_until is null or p_until < current_date) then raise exception 'Choose the date the first document runs out. It must be in the future.'; end if;
    if p_act like 'vehicle%' then
      update public.vehicles v set status = case when p_act = 'vehicle_approve' then 'approved' else 'paused' end, checked_until = case when p_act = 'vehicle_approve' then p_until else v.checked_until end
        from public.companies c where v.id = p_id and c.id = v.company_id returning v.plate || ' (' || c.name || ')' into about;
    else
      update public.drivers d set status = case when p_act = 'driver_approve' then 'approved' else 'paused' end, checked_until = case when p_act = 'driver_approve' then p_until else d.checked_until end
        from public.companies c where d.id = p_id and c.id = d.company_id returning d.name || ' (' || c.name || ')' into about;
    end if;
    if p_act like '%approve' then note := concat_ws('. ', 'Until ' || p_until, note); end if;
  else raise exception 'We don''t know how to do that.'; end if;
  if about is null then raise exception 'It''s no longer there. Refresh the page.'; end if;
  insert into private.admin_log (admin_email, act, about, note) select u.email, p_act, about, note from auth.users u where u.id = auth.uid();
  return did;
end $$;
create function public.admin_do(p_act text, p_id uuid, p_note text default null, p_until date default null, p_id_number text default null) returns text language sql set search_path = '' as $$ select private.admin_do(p_act, p_id, p_note, p_until, p_id_number) $$;
revoke all on function private.admin_do(text, uuid, text, date, text), public.admin_do(text, uuid, text, date, text) from public, anon, authenticated;
grant execute on function private.admin_do(text, uuid, text, date, text), public.admin_do(text, uuid, text, date, text) to authenticated;
