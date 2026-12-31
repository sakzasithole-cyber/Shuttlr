-- Codes that have been used stay for a day, marked as used, so every email sent keeps counting towards the limits
create or replace function private.finish_recovery_email(p_user uuid, p_code text) returns text language plpgsql set search_path = '' as $$
declare e text := private.right_recovery_code(p_user, 'add', p_code);
begin
  if e is null then return 'wrong'; end if;
  update private.recovery_codes set tries = 5 where user_id = p_user and use = 'add';
  if exists (select 1 from auth.users u where lower(u.email) = e) then return 'taken'; end if; -- it's their inbox, so they can know
  insert into private.recovery_emails (user_id, email) values (p_user, e) on conflict (user_id) do update set email = excluded.email, added_at = now();
  update private.recovery_codes set tries = 5 where user_id = p_user; -- codes sent to the one before
  insert into private.notices (user_id, kind) values (p_user, 'recovery_added');
  return 'done';
end $$;
create or replace function private.finish_recovery(p_user uuid, p_old_email text) returns void language plpgsql set search_path = '' as $$
begin
  delete from auth.sessions where user_id = p_user;
  update private.recovery_codes set tries = 5 where user_id = p_user;
  delete from private.recovery_emails where user_id = p_user;
  insert into private.notices (user_id, kind, send_to) values (p_user, 'recovered', p_old_email);
end $$;
