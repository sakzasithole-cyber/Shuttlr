-- A profile picture for passengers, so their driver can find them, and for drivers, so passengers know who's fetching them.
-- It's taken with the camera on the account page. It's kept as a small JPEG in base64, and the website only ever shows it as a picture.
-- A driver's picture is part of what Shuttlr approves, so changing it means a new check (private.check_again).
alter table public.profiles add column photo text check (char_length(photo) <= 80000 and photo ~ '^/9j/[A-Za-z0-9+/]+={0,2}$');
alter table public.drivers add column photo text check (char_length(photo) <= 80000 and photo ~ '^/9j/[A-Za-z0-9+/]+={0,2}$');
grant update (photo) on public.profiles, public.drivers to authenticated;

-- What the admin saw when they approved: the name and the picture
create function private.driver_seen(p_name text, p_photo text) returns text language sql immutable set search_path = '' as $$ select md5(p_name || '|' || coalesce(p_photo, '')) $$;
revoke all on function private.driver_seen(text, text) from public, anon, authenticated;

create or replace function private.admin_people(p_find text, p_only text, p_from int) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_only();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.joined desc, x.id), '[]') from (
    select u.id, u.email::text, p.name, p.surname, p.mobile, coalesce(p.status, 'unfinished') status, coalesce(p.has_id, false) has_id, p.photo, p.help_asked_at, p.blocked_at, p.review_asked_at, p.review_refused_at, u.created_at joined,
      (select count(*) from public.ride_requests r where r.user_id = u.id) rides,
      (select jsonb_agg(jsonb_build_object('email', u2.email, 'status', p2.status)) from private.id_numbers i join private.id_numbers i2 on i2.id_hash = i.id_hash and i2.user_id <> i.user_id join auth.users u2 on u2.id = i2.user_id join public.profiles p2 on p2.id = i2.user_id where i.user_id = u.id) same_id
    from auth.users u left join public.profiles p on p.id = u.id
    where (p.id is not null or (not exists (select 1 from public.companies c where c.owner_id = u.id) and not exists (select 1 from private.admins a where a.user_id = u.id)))
      and (coalesce(p_find, '') = '' or strpos(lower(concat_ws(' ', p.name, p.surname, u.email, p.mobile)), lower(btrim(p_find))) > 0)
      and case coalesce(p_only, '') when '' then true when 'help' then p.status = 'in_use' and p.help_asked_at is not null
        when 'review' then p.status = 'blocked' and p.review_asked_at is not null and p.review_refused_at is null else coalesce(p.status, 'unfinished') = p_only end
    order by u.created_at desc, u.id limit 30 offset greatest(p_from, 0)) x);
end $$;

create or replace function private.admin_shuttles(p_find text, p_only text, p_from int) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_only();
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]') from (
    select c.id, c.name, c.contact_name, c.mobile, c.area, c.status, c.created_at, u.email::text,
      (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'plate', v.plate, 'make', v.make, 'seats', v.seats, 'status', v.status, 'until', v.checked_until) order by v.created_at), '[]') from public.vehicles v where v.company_id = c.id) vehicles,
      (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'photo', d.photo, 'seen', private.driver_seen(d.name, d.photo), 'status', d.status, 'until', d.checked_until) order by d.created_at), '[]') from public.drivers d where d.company_id = c.id) drivers
    from public.companies c join auth.users u on u.id = c.owner_id
    where (coalesce(p_find, '') = '' or strpos(lower(concat_ws(' ', c.name, c.contact_name, c.area, c.mobile, u.email)), lower(btrim(p_find))) > 0)
      and case coalesce(p_only, '') when '' then true
        when 'todo' then c.status = 'pending' or (c.status = 'approved' and (exists (select 1 from public.vehicles v where v.company_id = c.id and v.status = 'pending') or exists (select 1 from public.drivers d where d.company_id = c.id and d.status = 'pending')))
        when 'expiring' then exists (select 1 from public.vehicles v where v.company_id = c.id and v.status = 'approved' and v.checked_until < current_date + 30) or exists (select 1 from public.drivers d where d.company_id = c.id and d.status = 'approved' and d.checked_until < current_date + 30)
        else c.status = p_only end
    order by c.created_at desc, c.id limit 30 offset greatest(p_from, 0)) x);
end $$;

-- A driver needs a picture before they can be approved
create or replace function private.admin_do(p_act text, p_id uuid, p_note text, p_until date, p_id_number text, p_seen text) returns text language plpgsql security definer set search_path = '' as $$
declare about text; was text; mail text; note text := nullif(btrim(p_note), ''); did text := 'done';
begin
  perform private.admin_only();
  if char_length(note) > 500 then raise exception 'Keep the note under 500 letters.'; end if;
  if p_act in ('verify', 'pause', 'unpause', 'let_back', 'keep_blocked') then
    perform private.lock_id(p_id);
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
    update public.companies set status = case p_act when 'company_approve' then 'approved' else 'paused' end where id = p_id and (p_act <> 'company_approve' or name = p_seen) returning name into about;
  elsif p_act in ('vehicle_approve', 'vehicle_pause', 'driver_approve', 'driver_pause') then
    if p_act like '%approve' and (p_until is null or p_until < current_date) then raise exception 'Choose the date the first document runs out. It must be in the future.'; end if;
    if p_act like 'vehicle%' then
      update public.vehicles v set status = case when p_act = 'vehicle_approve' then 'approved' else 'paused' end, checked_until = case when p_act = 'vehicle_approve' then p_until else v.checked_until end
        from public.companies c where v.id = p_id and c.id = v.company_id and (p_act <> 'vehicle_approve' or concat_ws('|', v.plate, v.make, v.seats) = p_seen) returning v.plate || ' (' || c.name || ')' into about;
    else
      if p_act = 'driver_approve' and exists (select 1 from public.drivers d where d.id = p_id and d.photo is null) then raise exception 'This driver doesn''t have a picture yet. Ask the company to take one first.'; end if;
      update public.drivers d set status = case when p_act = 'driver_approve' then 'approved' else 'paused' end, checked_until = case when p_act = 'driver_approve' then p_until else d.checked_until end
        from public.companies c where d.id = p_id and c.id = d.company_id and (p_act <> 'driver_approve' or private.driver_seen(d.name, d.photo) = p_seen) returning d.name || ' (' || c.name || ')' into about;
    end if;
    if p_act like '%approve' then note := concat_ws('. ', 'Until ' || p_until, note); end if;
  else raise exception 'We don''t know how to do that.'; end if;
  if about is null then raise exception 'It''s been changed or removed since you opened this page. Refresh the page and check it again.'; end if;
  insert into private.admin_log (admin_email, act, about, note) select u.email, p_act, about, note from auth.users u where u.id = auth.uid();
  return did;
end $$;
