-- A passenger's account goes live only after their ID number and a live selfie have been checked, and one
-- person can have one account. The checking service does the check. We keep neither the selfie nor the ID
-- number, only a scrambled version of the number, which is enough to spot the same one being used twice.
alter table public.profiles add column status text not null default 'unverified' check (status in ('unverified', 'live', 'duplicate', 'paused'));

create table private.identities (
  user_id uuid primary key references auth.users on delete cascade,
  id_hash bytea not null unique check (octet_length(id_hash) = 32), -- HMAC-SHA256 with a secret key. A plain hash of an ID number can be guessed.
  checked_at timestamptz not null default now()
);
alter table private.identities enable row level security;

-- Call this only after the check has passed. Someone who just types in another person's ID number must not be able to block them.
create function private.identity_passed(p_user uuid, p_hash bytea) returns text language plpgsql set search_path = '' as $$
declare result text;
begin
  insert into private.identities (user_id, id_hash) values (p_user, p_hash) on conflict do nothing;
  result := case when exists (select 1 from private.identities i where i.user_id = p_user and i.id_hash = p_hash) then 'live' else 'duplicate' end;
  update public.profiles set status = result where id = p_user and status in ('unverified', 'duplicate');
  return (select p.status from public.profiles p where p.id = p_user);
end $$;

revoke all on private.identities from public, anon, authenticated;
revoke all on function private.identity_passed(uuid, bytea) from public, anon, authenticated;
