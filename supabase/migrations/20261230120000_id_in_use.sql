-- One ID number, one account. The first account to give a number holds it, and anyone after that is told it's in use.
-- They can ask for help. If they then pass the ID and selfie check, their account goes live, the other one is
-- blocked, and both get an email. A blocked person has 30 days to ask for a review. After that it's for good.
create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.profiles drop constraint profiles_status_check;
update public.profiles set status = 'in_use' where status = 'duplicate';
alter table public.profiles add constraint profiles_status_check check (status in ('unverified', 'in_use', 'live', 'blocked', 'paused')),
  add column help_asked_at timestamptz, add column blocked_at timestamptz, add column review_asked_at timestamptz, add column review_refused_at timestamptz;

-- Emails waiting to go out. The "notices" function sends them and ticks them off.
create table private.notices (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('verified', 'blocked', 'restored', 'refused', 'help', 'review', 'recovery_added', 'recovered', 'app_removed')), -- help and review go to Shuttlr
  send_to text, -- if it isn't their sign-in email
  created_at timestamptz not null default now(),
  tries smallint not null default 0,
  tried_at timestamptz,
  sent_at timestamptz
);
create index notices_user_id_idx on private.notices (user_id);
create index notices_waiting_idx on private.notices (id) where sent_at is null;
alter table private.notices enable row level security;

-- The function takes no instructions, so there's nothing to gain from calling it: it only sends what's in the table.
create function private.send_notices() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.notices where sent_at is null and tries < 10) then
    perform net.http_post(url := 'https://bduymfyojaqinrbcpyhm.supabase.co/functions/v1/notices', body := '{}'::jsonb, timeout_milliseconds := 20000);
  end if;
exception when others then raise warning 'Notices will be tried again later: %', sqlerrm;
end $$;
create function private.notice_added() returns trigger language plpgsql security definer set search_path = '' as $$ begin perform private.send_notices(); return null; end $$;
create trigger send_now after insert on private.notices for each statement execute function private.notice_added();
select cron.schedule('notices', '*/15 * * * *', 'select private.send_notices()');

-- Hands out what's waiting. Anything not ticked off is handed out again after 10 minutes.
create function private.next_notices() returns table (id bigint, kind text, email text, name text, review_by timestamptz) language sql set search_path = '' as $$
  with mine as (
    update private.notices n set tries = n.tries + 1, tried_at = now()
    where n.id in (select w.id from private.notices w where w.sent_at is null and w.tries < 10 and (w.tried_at is null or w.tried_at < now() - interval '10 minutes') order by w.id for update skip locked limit 20)
    returning n.id, n.kind, n.user_id, n.send_to)
  select m.id, m.kind, coalesce(m.send_to, u.email::text), p.name, p.blocked_at + interval '30 days' from mine m join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id order by m.id
$$;

-- If the account holding a number gives it up or is deleted, the next one in line gets it
create function private.pass_on_id() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(encode(old.id_hash, 'hex'), 0));
  if not exists (select 1 from private.id_numbers i join public.profiles p on p.id = i.user_id where i.id_hash = old.id_hash and p.status not in ('in_use', 'blocked')) then
    update public.profiles set status = 'unverified', help_asked_at = null where id = (
      select i.user_id from private.id_numbers i join public.profiles p on p.id = i.user_id where i.id_hash = old.id_hash and p.status = 'in_use' order by i.saved_at, i.user_id limit 1);
  end if;
  return null;
end $$;
create trigger pass_on_changed after update of id_hash on private.id_numbers for each row when (old.id_hash <> new.id_hash) execute function private.pass_on_id();
create trigger pass_on_deleted after delete on private.id_numbers for each row execute function private.pass_on_id();

create or replace function private.save_details(p_name text, p_surname text, p_mobile text, p_id text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n text := nullif(regexp_replace(coalesce(p_id, ''), '\s', '', 'g'), ''); born date; k text; h bytea; had bytea; mine public.profiles;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  if exists (select 1 from public.profiles p where p.id = me and p.status = 'blocked') then raise exception 'This account is blocked, so its details can''t be changed.'; end if;
  insert into public.profiles (id, name, surname, mobile) values (me, btrim(p_name), btrim(p_surname), p_mobile)
    on conflict (id) do update set name = excluded.name, surname = excluded.surname, mobile = excluded.mobile returning * into mine;
  if n is null then
    if not mine.has_id then raise exception 'Please fill in your ID number.'; end if;
    return mine;
  end if;
  if mine.status in ('live', 'paused') then raise exception 'Your ID can''t be changed here. Please contact us.'; end if;
  born := private.id_birth_date(n);
  if born is null then raise exception 'Check the ID number. One of the numbers looks wrong.'; end if;
  if born > current_date - interval '18 years' then raise exception 'You need to be 18 or older to have an account. Please ask a parent or guardian to sign up.'; end if;
  select decrypted_secret into strict k from vault.decrypted_secrets where name = 'id_number_key';
  h := extensions.hmac(n, k, 'sha256');
  select i.id_hash into had from private.id_numbers i where i.user_id = me;
  if had = h then return mine; end if; -- same number again, so they keep their place
  perform pg_advisory_xact_lock(hashtextextended(encode(h, 'hex'), 0)); -- two people saving one number at the same moment
  update public.profiles set has_id = true, help_asked_at = null, status = case when exists (
      select 1 from private.id_numbers i join public.profiles p on p.id = i.user_id where i.id_hash = h and i.user_id <> me and p.status <> 'blocked') then 'in_use' else 'unverified' end
    where id = me returning * into mine;
  insert into private.id_numbers as i (user_id, id_hash, locked) values (me, h, extensions.pgp_sym_encrypt(n, k))
    on conflict (user_id) do update set id_hash = excluded.id_hash, locked = excluded.locked, saved_at = now(), changes = i.changes + 1;
  -- Otherwise someone could try number after number to see who has an account
  if (select i.changes from private.id_numbers i where i.user_id = me) > 5 then raise exception 'You''ve changed your ID number too many times. Please contact us.'; end if;
  return mine;
end $$;

-- The button on a stopped account: a verification check if the ID is in use, or a review if it's blocked
create function private.ask_for_help() returns public.profiles language plpgsql security definer set search_path = '' as $$
declare mine public.profiles;
begin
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
create function public.ask_for_help() returns public.profiles language sql set search_path = '' as $$ select * from private.ask_for_help() $$;

-- Call this only after someone has passed the ID and selfie check
create or replace function private.identity_passed(p_user uuid) returns text language plpgsql set search_path = '' as $$
declare h bytea; was text;
begin
  select i.id_hash into h from private.id_numbers i where i.user_id = p_user;
  if h is null then return (select p.status from public.profiles p where p.id = p_user); end if;
  perform pg_advisory_xact_lock(hashtextextended(encode(h, 'hex'), 0));
  select p.status into was from public.profiles p where p.id = p_user for update;
  if was not in ('unverified', 'in_use') then return was; end if;
  insert into private.identities (user_id, id_hash) values (p_user, h) on conflict do nothing;
  -- Someone else was already verified with this number, so a person has to look at it
  if not exists (select 1 from private.identities i where i.user_id = p_user and i.id_hash = h) then return was; end if;
  update public.profiles set status = 'live' where id = p_user;
  insert into private.notices (user_id, kind) values (p_user, 'verified');
  with others as (update public.profiles p set status = 'blocked', blocked_at = now() from private.id_numbers i
    where i.id_hash = h and i.user_id = p.id and p.id <> p_user and p.status in ('unverified', 'in_use') returning p.id)
  insert into private.notices (user_id, kind) select id, 'blocked' from others;
  return 'live';
end $$;

-- After a review, in the SQL editor:  select private.finish_review('name@example.com', true);
-- true lets them back in, and they have to give their own ID number. false blocks the account for good.
create function private.finish_review(p_email text, p_let_back boolean) returns text language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select p.id into u from public.profiles p join auth.users a on a.id = p.id where a.email = lower(btrim(p_email)) and p.status = 'blocked' for update of p;
  if u is null then raise exception 'No blocked account for that email.'; end if;
  if p_let_back then
    delete from private.id_numbers where user_id = u;
    update public.profiles set status = 'unverified', has_id = false, help_asked_at = null, blocked_at = null, review_asked_at = null, review_refused_at = null where id = u;
  else update public.profiles set review_refused_at = now() where id = u; end if;
  insert into private.notices (user_id, kind) values (u, case when p_let_back then 'restored' else 'refused' end);
  return case when p_let_back then 'let back in' else 'blocked for good' end;
end $$;

-- A stopped account can't ask for rides, and doesn't get the welcome email
create policy "not stopped" on public.ride_requests as restrictive for insert to authenticated
  with check (not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status in ('in_use', 'blocked')));
create or replace function private.start_welcome(p_user uuid, p_kind text, out state text, out name text)
language plpgsql set search_path = '' as $$
begin
  if p_kind = 'rider' then select p.name into name from public.profiles p where p.id = p_user and p.status in ('unverified', 'live');
  else select c.contact_name into name from public.companies c where c.owner_id = p_user; end if;
  if name is null then state := 'early'; return; end if;
  if (select count(*) from private.welcomes w where w.sent_at > now() - interval '1 day') >= 300 then state := 'limit'; return; end if;
  insert into private.welcomes (user_id, kind) values (p_user, p_kind) on conflict do nothing;
  state := case when found then 'send' else 'done' end;
end $$;

revoke all on private.notices from public, anon, authenticated;
revoke all on function private.send_notices(), private.notice_added(), private.next_notices(), private.pass_on_id(), private.ask_for_help(), public.ask_for_help(), private.finish_review(text, boolean) from public, anon, authenticated;
grant execute on function private.ask_for_help(), public.ask_for_help() to authenticated;
