-- The second step can also be a code by email, after the password. Supabase gives an emailed code its own
-- sign-in, which on its own doesn't show that the person knows the password. So the password sign-in gets a
-- one-time ticket, and the email sign-in has to hand it in. An inbox alone, or a password alone, isn't enough.
create table private.email_tickets (
  session_id uuid primary key references auth.sessions on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  ticket_hash bytea not null,
  made_at timestamptz not null default now()
);
create index email_tickets_user_id_idx on private.email_tickets (user_id);
create table private.email_sessions (
  session_id uuid primary key references auth.sessions on delete cascade,
  user_id uuid not null references auth.users on delete cascade
);
create index email_sessions_user_id_idx on private.email_sessions (user_id);
alter table private.email_tickets enable row level security;
alter table private.email_sessions enable row level security;

-- Did this sign-in use one of these methods? It's in the signed token, so visitors can't make it up.
create function private.signed_in_with(methods text[]) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) m where m ->> 'method' = any (methods))
$$;

create function private.start_email_step() returns text language plpgsql security definer set search_path = '' as $$
declare t text := gen_random_uuid()::text || gen_random_uuid()::text;
begin
  if auth.uid() is null or not private.signed_in_with(array['password']) then return null; end if;
  insert into private.email_tickets (session_id, user_id, ticket_hash)
    values ((auth.jwt() ->> 'session_id')::uuid, auth.uid(), sha256(convert_to(t, 'UTF8')))
    on conflict (session_id) do update set ticket_hash = excluded.ticket_hash, made_at = now();
  return t;
end $$;

create function private.finish_email_step(ticket text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.signed_in_with(array['otp', 'magiclink', 'recovery', 'email/signup']) then return false; end if;
  delete from private.email_tickets t where t.user_id = auth.uid() and t.ticket_hash = sha256(convert_to(ticket, 'UTF8')) and t.made_at > now() - interval '1 hour';
  if not found then return false; end if;
  insert into private.email_sessions (session_id, user_id) values ((auth.jwt() ->> 'session_id')::uuid, auth.uid()) on conflict do nothing;
  return true;
end $$;

-- Any of the three counts: SMS, email or an authenticator app
create or replace function private.two_steps() returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.jwt() ->> 'aal') = 'aal2'
    or exists (select 1 from private.phone_sessions s where s.user_id = (select auth.uid()) and s.session_id = (select (auth.jwt() ->> 'session_id')::uuid))
    or exists (select 1 from private.email_sessions s where s.user_id = (select auth.uid()) and s.session_id = (select (auth.jwt() ->> 'session_id')::uuid))
$$;

-- What the website calls
create function public.start_email_step() returns text language sql set search_path = '' as $$ select private.start_email_step() $$;
create function public.finish_email_step(ticket text) returns boolean language sql set search_path = '' as $$ select private.finish_email_step(ticket) $$;
create function public.two_steps_done() returns boolean language sql stable set search_path = '' as $$ select coalesce(private.two_steps(), false) $$;

revoke all on private.email_tickets, private.email_sessions from public, anon, authenticated;
revoke all on function private.signed_in_with(text[]), private.start_email_step(), private.finish_email_step(text) from public, anon, authenticated;
revoke all on function public.start_email_step(), public.finish_email_step(text), public.two_steps_done() from public, anon, authenticated;
grant execute on function private.start_email_step(), private.finish_email_step(text) to authenticated;
grant execute on function public.start_email_step(), public.finish_email_step(text), public.two_steps_done() to authenticated;
