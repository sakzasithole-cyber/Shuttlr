-- A switch for new accounts. It starts off, until the ID and selfie checks are ready.
-- To open them: update private.settings set sign_ups = true;   and set signUps in assets/config.js.
create table private.settings (one boolean primary key default true check (one), sign_ups boolean not null default false);
alter table private.settings enable row level security;
revoke all on private.settings from public, anon, authenticated;
insert into private.settings default values;

-- Only stops new accounts. Signing in, new passwords and recovery don't add a user, so they carry on.
create function private.sign_ups_open() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce((select s.sign_ups from private.settings s), false) then raise exception 'New accounts aren''t open yet.'; end if;
  return new;
end $$;
revoke all on function private.sign_ups_open() from public, anon, authenticated;
create trigger shuttlr_sign_ups before insert on auth.users for each row execute function private.sign_ups_open();
