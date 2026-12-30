-- The admin page. Someone has to be put in private.admins by hand, and then has a day to sign in and set up an
-- authenticator app. From then on that app is needed, again every 12 hours. If it's removed, they have to be added again:
--   insert into private.admins (user_id) select id from auth.users where email = 'name@example.com'
--     on conflict (user_id) do update set factor_id = null, invited_at = now();
-- ID numbers are never shown here. Everything an admin changes is kept in private.admin_log.
create table private.admins (
  user_id uuid primary key references auth.users on delete cascade,
  factor_id uuid,
  invited_at timestamptz not null default now()
);
create table private.admin_log (
  id bigint generated always as identity primary key,
  admin_email text not null,
  act text not null,
  about text not null,
  note text,
  at timestamptz not null default now()
);
alter table private.admins enable row level security;
alter table private.admin_log enable row level security;

-- "ok", "code" (type in the app's code), "setup" (add an app), or "no"
create function private.admin_state() returns text language plpgsql security definer set search_path = '' as $$
declare a private.admins; f uuid; fresh boolean;
begin
  select * into a from private.admins x where x.user_id = auth.uid();
  if a.user_id is null then return 'no'; end if;
  select m.id into f from auth.mfa_factors m where m.user_id = a.user_id and m.status = 'verified' and m.factor_type = 'totp' and (a.factor_id is null or m.id = a.factor_id) limit 1;
  fresh := coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) m
    where m ->> 'method' = 'totp' and (m ->> 'timestamp')::numeric > extract(epoch from now()) - 43200);
  if a.factor_id is null then
    if a.invited_at < now() - interval '1 day' then return 'no'; end if;
    if f is null then return 'setup'; elsif not fresh then return 'code'; end if;
    update private.admins set factor_id = f where user_id = a.user_id;
    return 'ok';
  end if;
  return case when f is null then 'no' when fresh then 'ok' else 'code' end;
end $$;
create function private.admin_only() returns void language plpgsql set search_path = '' as $$
begin if private.admin_state() <> 'ok' then raise exception 'Please sign in again.' using errcode = '42501'; end if; end $$;

-- What needs doing, and the numbers
create function private.admin_home() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_only();
  return jsonb_build_object(
    'help', (select count(*) from public.profiles where status = 'in_use' and help_asked_at is not null),
    'reviews', (select count(*) from public.profiles where status = 'blocked' and review_asked_at is not null and review_refused_at is null),
    'shuttles', (select count(*) from public.companies c where c.status = 'pending' or (c.status = 'approved' and (exists (select 1 from public.vehicles v where v.company_id = c.id and v.status = 'pending') or exists (select 1 from public.drivers d where d.company_id = c.id and d.status = 'pending')))),
    'expiring', (select count(*) from (select company_id, status, checked_until from public.vehicles union all select company_id, status, checked_until from public.drivers) x where x.status = 'approved' and x.checked_until < current_date + 30),
    'emails', (select count(*) from private.notices where sent_at is null and created_at < now() - interval '1 hour'),
    'people', (select count(*) from public.profiles), 'people_week', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'verified', (select count(*) from public.profiles where status = 'live'),
    'companies', (select count(*) from public.companies), 'companies_week', (select count(*) from public.companies where created_at > now() - interval '7 days'),
    'approved', (select count(*) from public.companies where status = 'approved'),
    'rides', (select count(*) from public.ride_requests), 'seats', (select coalesce(sum(people), 0) from public.ride_requests));
end $$;

-- 30 at a time. p_only is a status, "help", "review" or "unfinished".
create function private.admin_people(p_find text, p_only text, p_from int) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_only();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.joined desc, x.id), '[]') from (
    select u.id, u.email::text, p.name, p.surname, p.mobile, coalesce(p.status, 'unfinished') status, coalesce(p.has_id, false) has_id, p.help_asked_at, p.blocked_at, p.review_asked_at, p.review_refused_at, u.created_at joined,
      (select count(*) from public.ride_requests r where r.user_id = u.id) rides,
      (select jsonb_agg(jsonb_build_object('email', u2.email, 'status', p2.status)) from private.id_numbers i join private.id_numbers i2 on i2.id_hash = i.id_hash and i2.user_id <> i.user_id join auth.users u2 on u2.id = i2.user_id join public.profiles p2 on p2.id = i2.user_id where i.user_id = u.id) same_id
    from auth.users u left join public.profiles p on p.id = u.id
    where (p.id is not null or (not exists (select 1 from public.companies c where c.owner_id = u.id) and not exists (select 1 from private.admins a where a.user_id = u.id)))
      and (coalesce(p_find, '') = '' or strpos(lower(concat_ws(' ', p.name, p.surname, u.email, p.mobile)), lower(btrim(p_find))) > 0)
      and case coalesce(p_only, '') when '' then true when 'help' then p.status = 'in_use' and p.help_asked_at is not null
        when 'review' then p.status = 'blocked' and p.review_asked_at is not null and p.review_refused_at is null else coalesce(p.status, 'unfinished') = p_only end
    order by u.created_at desc, u.id limit 30 offset greatest(p_from, 0)) x);
end $$;

create function private.admin_shuttles(p_find text, p_only text, p_from int) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_only();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]') from (
    select c.id, c.name, c.contact_name, c.mobile, c.area, c.status, c.created_at, u.email::text,
      (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'plate', v.plate, 'make', v.make, 'seats', v.seats, 'status', v.status, 'until', v.checked_until) order by v.created_at), '[]') from public.vehicles v where v.company_id = c.id) vehicles,
      (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'status', d.status, 'until', d.checked_until) order by d.created_at), '[]') from public.drivers d where d.company_id = c.id) drivers
    from public.companies c join auth.users u on u.id = c.owner_id
    where (coalesce(p_find, '') = '' or strpos(lower(concat_ws(' ', c.name, c.contact_name, c.area, c.mobile, u.email)), lower(btrim(p_find))) > 0)
      and case coalesce(p_only, '') when '' then true
        when 'todo' then c.status = 'pending' or (c.status = 'approved' and (exists (select 1 from public.vehicles v where v.company_id = c.id and v.status = 'pending') or exists (select 1 from public.drivers d where d.company_id = c.id and d.status = 'pending')))
        when 'expiring' then exists (select 1 from public.vehicles v where v.company_id = c.id and v.status = 'approved' and v.checked_until < current_date + 30) or exists (select 1 from public.drivers d where d.company_id = c.id and d.status = 'approved' and d.checked_until < current_date + 30)
        else c.status = p_only end
    order by c.created_at desc, c.id limit 30 offset greatest(p_from, 0)) x);
end $$;

-- Where people want to go, busiest first
create function private.admin_rides() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_only();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.seats desc, x.event), '[]') from (
    select e.event, sum(e.seats) seats, sum(e.asks) asks, jsonb_agg(jsonb_build_object('place', e.leaving_from, 'seats', e.seats) order by e.seats desc, e.leaving_from) places
    from (select event, leaving_from, sum(people) seats, count(*) asks from public.ride_requests group by 1, 2) e group by e.event order by 2 desc, 1 limit 100) x);
end $$;

-- The real numbers, one row a day in South African time. The page works out the forecasts from these.
create function private.admin_stats() returns jsonb language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Africa/Johannesburg')::date; start date;
begin
  perform private.admin_only();
  select greatest(today - 179, least(today, min(x.d))) into start from (
    select min((created_at at time zone 'Africa/Johannesburg')::date) d from public.profiles union all select min((created_at at time zone 'Africa/Johannesburg')::date) from public.companies union all select min((created_at at time zone 'Africa/Johannesburg')::date) from public.ride_requests) x;
  return jsonb_build_object(
    'before', jsonb_build_object(
      'people', (select count(*) from public.profiles where (created_at at time zone 'Africa/Johannesburg')::date < start),
      'shuttles', (select count(*) from public.companies where (created_at at time zone 'Africa/Johannesburg')::date < start),
      'seats', (select coalesce(sum(people), 0) from public.ride_requests where (created_at at time zone 'Africa/Johannesburg')::date < start)),
    'days', (select jsonb_agg(jsonb_build_object('d', g.d::date, 'people', coalesce(p.n, 0), 'shuttles', coalesce(c.n, 0), 'seats', coalesce(r.n, 0)) order by g.d) from generate_series(start::timestamp, today::timestamp, interval '1 day') g(d)
      left join (select (created_at at time zone 'Africa/Johannesburg')::date d, count(*) n from public.profiles group by 1) p on p.d = g.d::date
      left join (select (created_at at time zone 'Africa/Johannesburg')::date d, count(*) n from public.companies group by 1) c on c.d = g.d::date
      left join (select (created_at at time zone 'Africa/Johannesburg')::date d, sum(people) n from public.ride_requests group by 1) r on r.d = g.d::date),
    'steps', jsonb_build_array(
      jsonb_build_object('step', 'Confirmed their email', 'n', (select count(*) from auth.users u where u.email_confirmed_at is not null and (exists (select 1 from public.profiles p where p.id = u.id) or (not exists (select 1 from public.companies c where c.owner_id = u.id) and not exists (select 1 from private.admins a where a.user_id = u.id))))),
      jsonb_build_object('step', 'Gave their ID number', 'n', (select count(*) from public.profiles where has_id)),
      jsonb_build_object('step', 'Asked for a ride', 'n', (select count(distinct r.user_id) from public.ride_requests r join public.profiles p on p.id = r.user_id where p.has_id)),
      jsonb_build_object('step', 'Asked and verified', 'n', (select count(*) from public.profiles p where p.status = 'live' and exists (select 1 from public.ride_requests r where r.user_id = p.id)))));
end $$;

create function private.admin_history() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_only();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]') from (select id, admin_email, act, about, note, at from private.admin_log order by id desc limit 100) x);
end $$;

-- Every change goes through here, so every change is written down
create function private.admin_do(p_act text, p_id uuid, p_note text, p_until date) returns text language plpgsql security definer set search_path = '' as $$
declare about text; was text; mail text; h bytea; note text := nullif(btrim(p_note), ''); did text := 'done';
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

-- What the page calls
create function public.admin_state() returns text language sql set search_path = '' as $$ select private.admin_state() $$;
create function public.admin_home() returns jsonb language sql set search_path = '' as $$ select private.admin_home() $$;
create function public.admin_people(p_find text default '', p_only text default '', p_from int default 0) returns jsonb language sql set search_path = '' as $$ select private.admin_people(p_find, p_only, p_from) $$;
create function public.admin_shuttles(p_find text default '', p_only text default '', p_from int default 0) returns jsonb language sql set search_path = '' as $$ select private.admin_shuttles(p_find, p_only, p_from) $$;
create function public.admin_rides() returns jsonb language sql set search_path = '' as $$ select private.admin_rides() $$;
create function public.admin_stats() returns jsonb language sql set search_path = '' as $$ select private.admin_stats() $$;
create function public.admin_history() returns jsonb language sql set search_path = '' as $$ select private.admin_history() $$;
create function public.admin_do(p_act text, p_id uuid, p_note text default null, p_until date default null) returns text language sql set search_path = '' as $$ select private.admin_do(p_act, p_id, p_note, p_until) $$;

-- A paused account can't ask for rides either
drop policy "not stopped" on public.ride_requests;
create policy "not stopped" on public.ride_requests as restrictive for insert to authenticated
  with check (not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status in ('in_use', 'blocked', 'paused')));

revoke all on private.admins, private.admin_log from public, anon, authenticated;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.proname like 'admin\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text not like '%admin_only%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
