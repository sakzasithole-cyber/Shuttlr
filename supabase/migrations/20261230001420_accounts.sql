-- Accounts for shuttle companies and riders. People sign in with a code sent by email.
-- Everyone sees and changes only their own rows. Only Shuttlr can approve anything.
create schema if not exists private;

create table public.profiles (
  id uuid primary key default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  mobile text check (char_length(mobile) between 6 and 25),
  created_at timestamptz not null default now()
);

create table public.ride_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  event text not null check (char_length(btrim(event)) between 1 and 160),
  leaving_from text not null check (char_length(btrim(leaving_from)) between 1 and 100),
  people smallint not null check (people between 1 and 60),
  created_at timestamptz not null default now()
);
create index ride_requests_user_id_idx on public.ride_requests (user_id);

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  contact_name text not null check (char_length(btrim(contact_name)) between 1 and 100),
  mobile text not null check (char_length(mobile) between 6 and 25),
  area text not null check (char_length(btrim(area)) between 1 and 100),
  status text not null default 'pending' check (status in ('pending', 'approved', 'paused')),
  created_at timestamptz not null default now()
);

-- checked_until is when the first of its documents runs out
create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies on delete cascade,
  plate text not null check (plate ~ '^[A-Z0-9]{2,12}$'),
  make text not null check (char_length(btrim(make)) between 1 and 80),
  seats smallint not null check (seats between 1 and 80),
  status text not null default 'pending' check (status in ('pending', 'approved', 'paused')),
  checked_until date,
  created_at timestamptz not null default now(),
  unique (company_id, plate),
  check (status <> 'approved' or checked_until is not null)
);

create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  status text not null default 'pending' check (status in ('pending', 'approved', 'paused')),
  checked_until date,
  created_at timestamptz not null default now(),
  check (status <> 'approved' or checked_until is not null)
);
create index drivers_company_id_idx on public.drivers (company_id);

-- Plates are compared without spaces or dashes, so the same vehicle can't be added twice
create function private.tidy_plate() returns trigger language plpgsql set search_path = '' as $$
begin
  new.plate := upper(regexp_replace(new.plate, '[^A-Za-z0-9]', '', 'g'));
  return new;
end $$;
create trigger a_tidy_plate before insert or update of plate on public.vehicles for each row execute function private.tidy_plate();

-- An approval is for exactly what was checked. If its owner changes it, it has to be checked again.
create function private.check_again() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_table_name = 'companies' then
    if new.name is distinct from old.name and old.status = 'approved' then new.status := 'pending'; end if;
  elsif to_jsonb(new) - 'created_at' is distinct from to_jsonb(old) - 'created_at' and old.status = 'approved' then
    new.status := 'pending'; new.checked_until := null;
  end if;
  return new;
end $$;
create trigger b_check_again before update on public.companies for each row execute function private.check_again();
create trigger b_check_again before update on public.vehicles for each row execute function private.check_again();
create trigger b_check_again before update on public.drivers for each row execute function private.check_again();

-- Stops one account filling the database
create function private.limit_rows() returns trigger language plpgsql set search_path = '' as $$
declare n integer;
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_table_name = 'ride_requests' then select count(*) into n from public.ride_requests where user_id = new.user_id;
  elsif tg_table_name = 'vehicles' then select count(*) into n from public.vehicles where company_id = new.company_id;
  else select count(*) into n from public.drivers where company_id = new.company_id; end if;
  if n >= 50 then raise exception 'You can add up to 50. Contact Shuttlr if you need more.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger c_limit before insert on public.ride_requests for each row execute function private.limit_rows();
create trigger c_limit before insert on public.vehicles for each row execute function private.limit_rows();
create trigger c_limit before insert on public.drivers for each row execute function private.limit_rows();

-- Who can do what. Nobody signed out can read or write anything, and status is never writable by its owner.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.ride_requests, public.companies, public.vehicles, public.drivers to authenticated;
grant insert (name, mobile), update (name, mobile) on public.profiles to authenticated;
grant insert (event, leaving_from, people), delete on public.ride_requests to authenticated;
grant insert (name, contact_name, mobile, area), update (name, contact_name, mobile, area) on public.companies to authenticated;
grant insert (company_id, plate, make, seats), update (plate, make, seats), delete on public.vehicles to authenticated;
grant insert (company_id, name), update (name), delete on public.drivers to authenticated;

alter table public.profiles enable row level security;
alter table public.ride_requests enable row level security;
alter table public.companies enable row level security;
alter table public.vehicles enable row level security;
alter table public.drivers enable row level security;

create policy "own profile" on public.profiles for all to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "own requests" on public.ride_requests for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own company" on public.companies for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "own vehicles" on public.vehicles for all to authenticated
  using (company_id in (select id from public.companies where owner_id = (select auth.uid())))
  with check (company_id in (select id from public.companies where owner_id = (select auth.uid())));
create policy "own drivers" on public.drivers for all to authenticated
  using (company_id in (select id from public.companies where owner_id = (select auth.uid())))
  with check (company_id in (select id from public.companies where owner_id = (select auth.uid())));
