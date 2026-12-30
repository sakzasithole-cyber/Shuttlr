-- Passengers give their ID number when they sign up. It's locked away: scrambled with a key in the vault,
-- and never sent back to the website. It's kept after the check too, in case the police or a court lawfully need
-- to know who was on a shuttle. Its fingerprint shows whether the same number is used again.
create extension if not exists pgcrypto with schema extensions;
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'id_number_key', 'Locks passengers'' ID numbers');

alter table public.profiles add column surname text check (char_length(btrim(surname)) between 1 and 100);
alter table public.profiles add column has_id boolean not null default false;

create table private.id_numbers (
  user_id uuid primary key references auth.users on delete cascade,
  id_hash bytea not null check (octet_length(id_hash) = 32),
  locked bytea not null,
  changes smallint not null default 1,
  saved_at timestamptz not null default now()
);
create index id_numbers_id_hash_idx on private.id_numbers (id_hash);
alter table private.id_numbers enable row level security;

-- The 13 numbers hold a birth date and a check digit, so typing mistakes can be caught
create function private.id_birth_date(n text) returns date language plpgsql stable set search_path = '' as $$
declare total int := 0; d int; born date;
begin
  if n !~ '^[0-9]{10}[0-2][0-9]{2}$' then return null; end if;
  for i in 1..13 loop
    d := substr(n, i, 1)::int;
    if i % 2 = 0 then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    total := total + d;
  end loop;
  if total % 10 <> 0 then return null; end if;
  begin
    born := make_date(2000 + substr(n, 1, 2)::int, substr(n, 3, 2)::int, substr(n, 5, 2)::int);
  exception when others then born := null; end;
  if born is null or born > current_date then
    begin born := make_date(1900 + substr(n, 1, 2)::int, substr(n, 3, 2)::int, substr(n, 5, 2)::int); exception when others then return null; end;
  end if;
  return born;
end $$;

-- Saves everything from the sign-up form in one go. Leave the ID number out to keep the one that's there.
create function private.save_details(p_name text, p_surname text, p_mobile text, p_id text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n text := nullif(regexp_replace(coalesce(p_id, ''), '\s', '', 'g'), ''); born date; k text; h bytea; mine public.profiles;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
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
  insert into private.id_numbers as i (user_id, id_hash, locked) values (me, h, extensions.pgp_sym_encrypt(n, k))
    on conflict (user_id) do update set id_hash = excluded.id_hash, locked = excluded.locked, saved_at = now(), changes = i.changes + (i.id_hash <> excluded.id_hash)::int;
  -- Otherwise someone could try number after number to see who has an account
  if (select i.changes from private.id_numbers i where i.user_id = me) > 5 then raise exception 'You''ve changed your ID number too many times. Please contact us.'; end if;
  update public.profiles set has_id = true, status = case when exists (select 1 from private.identities i where i.id_hash = h and i.user_id <> me) then 'duplicate' else 'unverified' end
    where id = me returning * into mine;
  return mine;
end $$;
create function public.save_details(p_name text, p_surname text, p_mobile text, p_id text default null) returns public.profiles
language sql set search_path = '' as $$ select * from private.save_details(p_name, p_surname, p_mobile, p_id) $$;

-- Now uses the number the person signed up with, so a check can't be passed with a different one.
-- Two accounts can hold the same number until one of them passes. That one gets it, and the others are marked duplicate.
drop function private.identity_passed(uuid, bytea);
create function private.identity_passed(p_user uuid) returns text language plpgsql set search_path = '' as $$
declare h bytea; result text;
begin
  select i.id_hash into h from private.id_numbers i where i.user_id = p_user for update;
  if h is null or exists (select 1 from public.profiles p where p.id = p_user and p.status in ('live', 'paused')) then return (select p.status from public.profiles p where p.id = p_user); end if;
  insert into private.identities (user_id, id_hash) values (p_user, h) on conflict do nothing;
  result := case when exists (select 1 from private.identities i where i.user_id = p_user and i.id_hash = h) then 'live' else 'duplicate' end;
  update public.profiles set status = result where id = p_user;
  if result = 'live' then
    update public.profiles p set status = 'duplicate' from private.id_numbers i where i.id_hash = h and i.user_id = p.id and p.id <> p_user and p.status = 'unverified';
  end if;
  return result;
end $$;

-- Opening an ID number, for a lawful request only. It needs a reason, and leaves a record that outlives the account.
-- In the SQL editor:  select private.open_id('name@example.com', 'Case number, who asked, and the court order or subpoena');
create table private.id_lookups (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  reason text not null check (char_length(btrim(reason)) >= 10),
  opened_by text not null default session_user,
  opened_at timestamptz not null default now()
);
alter table private.id_lookups enable row level security;
create function private.open_id(p_email text, p_reason text) returns text language plpgsql set search_path = '' as $$
declare u uuid; n text;
begin
  select i.user_id, extensions.pgp_sym_decrypt(i.locked, (select decrypted_secret from vault.decrypted_secrets where name = 'id_number_key'))
    into u, n from private.id_numbers i join auth.users a on a.id = i.user_id where a.email = lower(btrim(p_email));
  if u is null then raise exception 'No ID number for that email.'; end if;
  insert into private.id_lookups (user_id, reason) values (u, p_reason);
  return n;
end $$;

-- Details now go through save_details only
revoke insert, update on public.profiles from authenticated;
revoke insert (name, mobile), update (name, mobile) on public.profiles from authenticated;
revoke all on private.id_numbers, private.id_lookups from public, anon, authenticated;
revoke all on function private.id_birth_date(text), private.save_details(text, text, text, text), private.identity_passed(uuid), private.open_id(text, text), public.save_details(text, text, text, text) from public, anon, authenticated;
grant execute on function private.save_details(text, text, text, text), public.save_details(text, text, text, text) to authenticated;
