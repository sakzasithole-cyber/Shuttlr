-- Who has had their welcome email, so each one goes out once. Only the welcome function uses this.
create table private.welcomes (
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('rider', 'shuttle')),
  sent_at timestamptz not null default now(),
  primary key (user_id, kind)
);
create index welcomes_sent_at_idx on private.welcomes (sent_at);
alter table private.welcomes enable row level security;

-- State is "done" (already sent), "early" (details not saved yet), "limit" (300 a day for everyone together), or "send"
create function private.start_welcome(p_user uuid, p_kind text, out state text, out name text)
language plpgsql set search_path = '' as $$
begin
  if p_kind = 'rider' then select p.name into name from public.profiles p where p.id = p_user;
  else select c.contact_name into name from public.companies c where c.owner_id = p_user; end if;
  if name is null then state := 'early'; return; end if;
  if (select count(*) from private.welcomes w where w.sent_at > now() - interval '1 day') >= 300 then state := 'limit'; return; end if;
  insert into private.welcomes (user_id, kind) values (p_user, p_kind) on conflict do nothing;
  state := case when found then 'send' else 'done' end;
end $$;

revoke all on private.welcomes from public, anon, authenticated;
revoke all on function private.start_welcome(uuid, text) from public, anon, authenticated;
