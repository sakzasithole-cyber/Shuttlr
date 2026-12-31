-- Checks who can see and change what. It undoes everything at the end, so it's safe on the real database.
begin;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000000a', 'a@example.com'), ('00000000-0000-4000-8000-00000000000b', 'b@example.com');
insert into auth.sessions (id, user_id) select ('00000000-0000-4000-8000-0000000000' || n || right(id::text, 1))::uuid, id from auth.users, generate_series(1, 2) n where email in ('a@example.com', 'b@example.com');
create function pg_temp.be(who text, sign_in int default 1, aal text default 'aal1', amr text default 'otp') returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000000' || who, 'role', 'authenticated', 'session_id', '00000000-0000-4000-8000-0000000000' || sign_in || who, 'aal', aal, 'amr', json_build_array(json_build_object('method', amr, 'timestamp', 1)))::text, true), set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000' || who, true) $$;
create function pg_temp.refused(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then return; end;
  raise exception 'should have been refused: %', q;
end $$;
create function pg_temp.is(got anyelement, want anyelement, what text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception '%: got %, wanted %', what, got, want; end if; end $$;

-- A made-up ID number for a birth date, with the right check digit
create function pg_temp.id(born text, n int) returns text language sql security definer as $$ select b || c from (select born || lpad(n::text, 4, '0') || '08' as b) x, generate_series(0, 9) c where private.id_birth_date(b || c) is not null limit 1 $$;

-- The SMS step. Sign-in 1 of each person does it, and sign-in 2 doesn't.
create function pg_temp.start(who text, sign_in int, phone text, code text) returns text language sql as $$ select state from private.start_phone_code(('00000000-0000-4000-8000-00000000000' || who)::uuid, ('00000000-0000-4000-8000-0000000000' || sign_in || who)::uuid, phone, code) $$;
create function pg_temp.try(who text, sign_in int, code text) returns boolean language sql as $$ select private.check_phone_code(('00000000-0000-4000-8000-00000000000' || who)::uuid, ('00000000-0000-4000-8000-0000000000' || sign_in || who)::uuid, code) $$;
select pg_temp.is(pg_temp.start('a', 1, null, '111111'), 'phone', 'asks for a number');
select pg_temp.is(pg_temp.try('a', 1, '111111'), false, 'nothing sent yet');
select pg_temp.refused($$select pg_temp.start('a', 1, '+447700900000', '111111')$$);
select pg_temp.is(pg_temp.start('a', 1, '+27820000000', '111111'), 'send', 'first code');
select pg_temp.is(pg_temp.start('a', 1, null, '222222'), 'wait', 'page opened again');
select pg_temp.is(pg_temp.start('a', 1, '+27820000000', '222222'), 'wait', 'asked twice');
select pg_temp.is(pg_temp.try('a', 2, '111111'), false, 'code is for one sign-in only');
select pg_temp.is(pg_temp.try('a', 1, '000000'), false, 'wrong code') from generate_series(1, 5);
select pg_temp.is(pg_temp.try('a', 1, '111111'), false, 'right code after five wrong ones');
update private.phone_codes set sent_at = now() - interval '2 minutes';
select pg_temp.is(pg_temp.start('a', 1, '+27820000000', '222222'), 'send', 'new code');
update private.phone_codes set sent_at = now() - interval '6 minutes';
select pg_temp.is(pg_temp.try('a', 1, '222222'), false, 'code ran out');
select pg_temp.is(pg_temp.start('a', 1, '+27820000000', '333333'), 'send', 'third code');
select pg_temp.is(pg_temp.try('a', 1, '333333'), true, 'right code'); select pg_temp.is(pg_temp.start('a', 1, null, '4'), 'done', 'already done');
-- A thief with only the email can't switch to their own number
select pg_temp.is((select phone from private.start_phone_code('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000002a', '+27839999999', '444444')), '+27820000000'::text, 'goes to the number on the account');
insert into private.phone_codes (user_id, session_id, phone, code_hash) values ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000002a', '+27839999999', sha256(convert_to('00000000-0000-4000-8000-00000000002a' || '555555', 'UTF8')));
select pg_temp.is(pg_temp.try('a', 2, '555555'), false, 'a number from before does not count');
update private.phone_codes set sent_at = now() - interval '2 minutes'; select pg_temp.is(pg_temp.start('a', 2, null, '6'), 'limit', 'five an hour');
select pg_temp.start('b', 1, '+27830000000', '777777'); select pg_temp.is(pg_temp.try('b', 1, '777777'), true, 'b too');

select pg_temp.be('a'); set local role authenticated;
select pg_temp.refused($$select * from private.phones$$); select pg_temp.refused($$insert into private.phone_sessions values ('00000000-0000-4000-8000-00000000002a', '00000000-0000-4000-8000-00000000000a')$$);
select pg_temp.refused($$select private.check_phone_code('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000002a', '1')$$);
insert into public.companies (name, contact_name, mobile, area) values ('A Shuttles', 'Ann', '0820000000', 'Soweto');
insert into public.vehicles (company_id, plate, make, seats) select id, 'ab 12-cd gp', 'Toyota Quantum', 14 from public.companies;
insert into public.drivers (company_id, name) select id, 'Sam' from public.companies;
update public.drivers set photo = '/9j/4AAQ'; select pg_temp.refused($$update public.drivers set photo = 'data:image/svg+xml,<svg onload=x>'$$); select pg_temp.refused($$update public.drivers set photo = '/9j/' || repeat('A', 80000)$$); select pg_temp.refused($$update public.drivers set photo = E'/9j/AAAA\n<b>'$$);
insert into public.ride_requests (event, leaving_from, people) values ('Soweto Derby', 'Soweto', 3);
select public.save_details('Ann', 'Adams', '+27820000000', pg_temp.id('900101', 1));
select pg_temp.refused($$insert into public.profiles (name) values ('Ann')$$); select pg_temp.refused($$update public.profiles set has_id = true$$); select pg_temp.refused($$update public.profiles set name = 'x'$$);
select pg_temp.is((select plate from public.vehicles), 'AB12CDGP', 'plate is tidied');
select pg_temp.refused($$insert into public.companies (name, contact_name, mobile, area) values ('Second', 'Ann', '0820000000', 'X')$$);
select pg_temp.refused($$insert into public.vehicles (company_id, plate, make, seats) select id, 'AB12 CD GP', 'Same one', 14 from public.companies$$);
select pg_temp.refused($$update public.companies set status = 'approved'$$);
select pg_temp.refused($$update public.vehicles set status = 'approved', checked_until = '2030-01-01'$$);
select pg_temp.refused($$insert into public.drivers (company_id, name, status, checked_until) select id, 'X', 'approved', '2030-01-01' from public.companies$$);
select pg_temp.refused($$update public.companies set owner_id = '00000000-0000-4000-8000-00000000000b'$$);
select pg_temp.refused($$truncate public.companies cascade$$);

-- An authenticator app counts too
reset role; insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000000c', 'c@example.com'); insert into auth.sessions (id, user_id) values ('00000000-0000-4000-8000-00000000001c', '00000000-0000-4000-8000-00000000000c');
select pg_temp.start('c', 1, '+27840000000', '888888');
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), '00000000-0000-4000-8000-00000000000c', 'totp', 'verified', now(), now());
select pg_temp.is(pg_temp.try('c', 1, '888888'), false, 'number added after the app'); update private.phone_codes set sent_at = now() - interval '2 minutes';
select pg_temp.is(pg_temp.start('c', 1, '+27840000000', '888888'), 'app', 'uses the app');
select pg_temp.be('c', 1, 'aal2'); set local role authenticated;
insert into public.companies (name, contact_name, mobile, area) values ('C', 'Cee', '0820000000', 'X'); select pg_temp.is((select count(*) from public.companies), 1::bigint, 'app works');
reset role; select pg_temp.be('c', 1); set local role authenticated; select pg_temp.is((select count(*) from public.companies), 0::bigint, 'app needed every time');

-- A code by email counts only together with the password. Sign-in 1 is the password, 2 the email code.
reset role; insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000000d', 'd@example.com'); insert into auth.sessions (id, user_id) select ('00000000-0000-4000-8000-0000000000' || n || 'd')::uuid, '00000000-0000-4000-8000-00000000000d' from generate_series(1, 2) n;
create temp table tickets (n int, t text); grant all on tickets to authenticated;
select pg_temp.be('d', 2); set local role authenticated; select pg_temp.is(public.start_email_step(), null::text, 'no ticket for an inbox alone'); select pg_temp.is(public.finish_email_step('made up'), false, 'no ticket');
reset role; select pg_temp.be('d', 1, 'aal1', 'password'); set local role authenticated; insert into tickets values (1, public.start_email_step()), (2, public.start_email_step());
select pg_temp.is(public.finish_email_step((select t from tickets where n = 2)), false, 'a password alone'); select pg_temp.is(public.two_steps_done(), false, 'password is one step');
select pg_temp.refused('select * from private.email_tickets'); select pg_temp.refused($$insert into private.email_sessions values ('00000000-0000-4000-8000-00000000001d', '00000000-0000-4000-8000-00000000000d')$$);
reset role; select pg_temp.be('b', 2); set local role authenticated; select pg_temp.is(public.finish_email_step((select t from tickets where n = 2)), false, 'someone else''s ticket');
reset role; update private.email_tickets set made_at = now() - interval '2 hours'; select pg_temp.be('d', 2); set local role authenticated; select pg_temp.is(public.finish_email_step((select t from tickets where n = 2)), false, 'old ticket');
reset role; update private.email_tickets set made_at = now(); select pg_temp.be('d', 2); set local role authenticated; select pg_temp.is(public.finish_email_step((select t from tickets where n = 1)), false, 'only the newest ticket');
select pg_temp.refused($$insert into public.companies (name, contact_name, mobile, area) values ('D', 'Dee', '0820000000', 'X')$$);
select pg_temp.is(public.finish_email_step((select t from tickets where n = 2)), true, 'password and email'); select pg_temp.is(public.two_steps_done(), true, 'both steps');
select pg_temp.is(public.finish_email_step((select t from tickets where n = 2)), false, 'a ticket works once');
insert into public.companies (name, contact_name, mobile, area) values ('D', 'Dee', '0820000000', 'X'); select pg_temp.is((select count(*) from public.companies), 1::bigint, 'email works');
reset role; select pg_temp.be('d', 1, 'aal1', 'password'); set local role authenticated; select pg_temp.is((select count(*) from public.companies), 0::bigint, 'the password sign-in still sees nothing');

-- A new app on an account with a company counts only after the email step
reset role; savepoint app; insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), '00000000-0000-4000-8000-00000000000d', 'totp', 'verified', now(), now());
select pg_temp.be('d', 1, 'aal2', 'password'); set local role authenticated; select pg_temp.is(public.two_steps_done(), false, 'a new app alone'); select pg_temp.is((select count(*) from public.companies), 0::bigint, 'a new app sees nothing');
reset role; select pg_temp.be('d', 1, 'aal1', 'password'); set local role authenticated; insert into tickets values (3, public.start_email_step()); reset role; select pg_temp.be('d', 2); set local role authenticated; select pg_temp.is(public.finish_email_step((select t from tickets where n = 3)), true, 'email without the app');
reset role; select pg_temp.be('d', 1, 'aal2', 'password'); set local role authenticated; select pg_temp.is(public.two_steps_done(), false, 'someone else''s app is still not trusted'); insert into tickets values (4, public.start_email_step());
reset role; select pg_temp.be('d', 2); set local role authenticated; select pg_temp.is(public.finish_email_step((select t from tickets where n = 4)), true, 'app, then email');
reset role; select pg_temp.be('d', 1, 'aal2', 'password'); set local role authenticated; select pg_temp.is((select count(*) from public.companies), 1::bigint, 'the app counts now'); reset role; rollback to app;

-- With only the email code, even the owner can't get to the company
reset role; select pg_temp.be('a', 2); set local role authenticated;
select pg_temp.is((select count(*) from public.companies) + (select count(*) from public.vehicles) + (select count(*) from public.drivers), 0::bigint, 'one step sees no company');
select pg_temp.is((select count(*) from public.ride_requests), 1::bigint, 'riders need one step');
update public.vehicles set seats = 80; delete from public.drivers;
select pg_temp.refused($$insert into public.drivers (company_id, name) values (gen_random_uuid(), 'x')$$);
reset role; select pg_temp.be('b', 2); set local role authenticated;
select pg_temp.refused($$insert into public.companies (name, contact_name, mobile, area) values ('B', 'Bo', '0820000000', 'X')$$);
reset role; select pg_temp.is((select count(*) from public.drivers), 1::bigint, 'one step deletes nothing');

-- Someone else sees nothing and can't add to a company that isn't theirs
reset role; create temp table ids as select id from public.companies where name = 'A Shuttles'; grant select on ids to authenticated;
select pg_temp.be('b'); set local role authenticated;
select pg_temp.is((select count(*) from public.companies) + (select count(*) from public.vehicles) + (select count(*) from public.drivers) + (select count(*) from public.ride_requests) + (select count(*) from public.profiles), 0::bigint, 'b sees nothing of a');
select pg_temp.refused($$insert into public.vehicles (company_id, plate, make, seats) select id, 'ZZ1', 'x', 4 from ids$$);
select pg_temp.refused($$insert into public.drivers (company_id, name) select id, 'x' from ids$$);
update public.vehicles set seats = 80; delete from public.drivers; delete from public.ride_requests;

-- Signing out stops the sign-in at once, and doesn't wipe the SMS count
reset role; savepoint bye; delete from auth.sessions where id = '00000000-0000-4000-8000-00000000001a'; select pg_temp.is((select count(*) from private.phone_codes where session_id = '00000000-0000-4000-8000-00000000001a') > 0, true, 'still counted'); select pg_temp.be('a', 1, 'aal2'); set local role authenticated;
select pg_temp.is((select count(*) from public.profiles) + (select count(*) from public.ride_requests) + (select count(*) from public.companies), 0::bigint, 'signed out'); select pg_temp.refused($$select public.save_details('Ann', 'Adams', '+27820000000')$$); select pg_temp.is(public.two_steps_done(), false, 'signed out means no steps'); reset role; rollback to bye;
-- With a company, a first cellphone number needs the email step. Spaces count, and so does a password from before the email was confirmed.
select pg_temp.is(pg_temp.start('d', 1, '+27850000000', '121212'), 'email', 'password alone adds no number'); select pg_temp.is(pg_temp.start('d', 2, '+27850000000', '121212'), 'send', 'after the email step');
select pg_temp.be('a'); set local role authenticated; select pg_temp.refused($$insert into public.ride_requests (event, leaving_from, people) values (repeat(' ', 999) || 'x', 'y', 1)$$); reset role;
insert into auth.users (id, email, encrypted_password, recovery_sent_at) values ('00000000-0000-4000-8000-00000000000e', 'e@example.com', 'theirs', now()), ('00000000-0000-4000-8000-00000000000f', 'f@example.com', 'mine', null); update auth.users set email_confirmed_at = now() where email in ('e@example.com', 'f@example.com');
select pg_temp.is((select string_agg(coalesce(encrypted_password, 'none'), ',' order by email) from auth.users where email in ('e@example.com', 'f@example.com')), 'none,mine', 'a stranger''s password goes'); delete from auth.users where email in ('e@example.com', 'f@example.com');

-- One welcome email each, after their details are saved
reset role; select pg_temp.is((select state || name from private.start_welcome('00000000-0000-4000-8000-00000000000a', 'rider')), 'sendAnn', 'welcome'); select pg_temp.is((select state from private.start_welcome('00000000-0000-4000-8000-00000000000a', 'rider')), 'done', 'welcome once');
select pg_temp.is((select state from private.start_welcome('00000000-0000-4000-8000-00000000000a', 'shuttle')), 'send', 'shuttle welcome'); select pg_temp.is((select state from private.start_welcome('00000000-0000-4000-8000-00000000000b', 'rider')), 'early', 'no details yet');
select pg_temp.be('a'); set local role authenticated; select pg_temp.refused('select * from private.welcomes'); select pg_temp.refused($$select private.start_welcome('00000000-0000-4000-8000-00000000000a', 'rider')$$);

-- A passenger's account goes live after the ID check, and one ID gets one account
reset role; select pg_temp.is(private.id_birth_date(pg_temp.id('900101', 1)), '1990-01-01'::date, 'birth date'); select pg_temp.is(private.id_birth_date('9001010001081'), null::date, 'wrong check digit') where pg_temp.id('900101', 1) <> '9001010001081'; select pg_temp.is(private.id_birth_date(x), null::date, x) from unnest(array['9013010001080', '123', 'abcdefghijklm', '9002300001080']) x;
select pg_temp.be('b'); set local role authenticated;
select pg_temp.refused($$select public.save_details('Bo', 'Botha', '+27830000000')$$); select pg_temp.refused($$select public.save_details('Bo', 'Botha', '+27830000000', '9001010001')$$); select pg_temp.refused($$select public.save_details('Kid', 'Botha', '+27830000000', pg_temp.id('150101', 1))$$);
select pg_temp.is((select count(*) from public.profiles), 0::bigint, 'nothing half saved');
select pg_temp.is((public.save_details('Bo', 'Botha', '+27830000000', pg_temp.id('900101', 1))).status, 'unverified', 'a typed number stops nobody'); select pg_temp.is((public.save_details('Bo', 'Botha', '+27830000000', pg_temp.id('900101', 1))).status, 'unverified', 'nor the second time');
select pg_temp.refused('select * from private.notices'); select pg_temp.refused($$select private.finish_review('b@example.com', true)$$); select pg_temp.refused('select private.send_notices()'); select pg_temp.refused('select private.next_notices()');
reset role;
-- Two people can both give a number until one of them passes the check
select pg_temp.be('a'); set local role authenticated; select public.save_details('Ann', 'Adams', '+27820000000', pg_temp.id('910101', 1)); reset role; select pg_temp.is((select status from public.profiles where id = '00000000-0000-4000-8000-00000000000b'), 'unverified', 'next in line');
select pg_temp.be('a'); set local role authenticated; select pg_temp.is((public.save_details('Ann', 'Adams', '+27820000000', pg_temp.id('900101', 1))).status, 'unverified', 'both claim it'); reset role; select pg_temp.be('b'); set local role authenticated;
select pg_temp.refused($$update public.profiles set status = 'live'$$); select pg_temp.refused('select * from private.identities'); select pg_temp.refused('select * from private.id_numbers'); select pg_temp.refused('select * from private.id_lookups'); select pg_temp.refused($$select private.open_id('a@example.com', 'Case 123, court order')$$); select pg_temp.refused('select * from vault.decrypted_secrets'); select pg_temp.refused($$select private.identity_passed('00000000-0000-4000-8000-00000000000b')$$);
reset role; select pg_temp.is((select count(*) from private.id_numbers where locked is not null and position('900101' in encode(locked, 'escape')) = 0), 2::bigint, 'ID numbers are locked');
select pg_temp.is(private.identity_passed('00000000-0000-4000-8000-00000000000a'), 'live', 'the one who passes gets it'); select pg_temp.is((select string_agg(kind, ',' order by id) from private.notices where user_id = '00000000-0000-4000-8000-00000000000a' or kind = 'blocked'), 'verified,blocked', 'both are told'); select pg_temp.is((select status from public.profiles where id = '00000000-0000-4000-8000-00000000000b'), 'blocked', 'the other account');
select pg_temp.is(private.open_id('A@example.com', 'Case 123, court order'), pg_temp.id('900101', 1), 'still there after the check'); select pg_temp.refused($$select private.open_id('a@example.com', '')$$); select pg_temp.refused($$select private.open_id('nobody@example.com', 'Case 123, court order')$$); select pg_temp.is((select count(*) from private.id_lookups), 1::bigint, 'on record'); select pg_temp.is(private.identity_passed('00000000-0000-4000-8000-00000000000b'), 'blocked', 'a check does not undo a block');
select pg_temp.be('a'); set local role authenticated; select pg_temp.refused($$select public.save_details('Ann', 'Adams', '+27820000000', pg_temp.id('910101', 1))$$); select pg_temp.is((public.save_details('Ann', 'New', '+27820000001')).status, 'live', 'other details can change');
reset role; update public.profiles set blocked_at = now() - interval '31 days' where id = '00000000-0000-4000-8000-00000000000b'; select pg_temp.be('b'); set local role authenticated;
select pg_temp.refused($$select public.save_details('Bo', 'Botha', '+27830000000', pg_temp.id('920202', 2))$$); select pg_temp.refused($$select public.save_details('Bo', 'Botha', '+27830000000')$$); select pg_temp.refused('select public.ask_for_help()'); select pg_temp.refused($$insert into public.ride_requests (event, leaving_from, people) values ('x', 'y', 1)$$);
reset role; update public.profiles set blocked_at = now() - interval '29 days' where id = '00000000-0000-4000-8000-00000000000b'; set local role authenticated; select pg_temp.is((public.ask_for_help()).review_asked_at is not null, true, 'review asked');
reset role; select pg_temp.is(private.finish_review('b@example.com', false), 'blocked for good', 'refused'); select pg_temp.is(private.finish_review('B@example.com', true), 'let back in', 'changed our mind'); select pg_temp.refused($$select private.finish_review('a@example.com', true)$$);
select pg_temp.is((select count(*) from private.next_notices()), 5::bigint, 'emails waiting'); select pg_temp.is((select count(*) from private.next_notices()), 0::bigint, 'not handed out twice');
set local role authenticated; select pg_temp.refused($$select public.save_details('Bo', 'Botha', '+27830000000')$$); select pg_temp.is((public.save_details('Bo', 'Botha', '+27830000000', pg_temp.id('900101', 1))).status, 'in_use', 'used by a verified account');
select pg_temp.refused($$insert into public.ride_requests (event, leaving_from, people) values ('x', 'y', 1)$$); select pg_temp.is((public.ask_for_help()).help_asked_at is not null, true, 'asked'); select public.ask_for_help(); reset role; select pg_temp.is((select count(*) from private.notices where kind = 'help'), 1::bigint, 'asked once'); select pg_temp.is((select state from private.start_welcome('00000000-0000-4000-8000-00000000000b', 'rider')), 'early', 'no welcome while stopped');
savepoint gone; delete from auth.users where id = '00000000-0000-4000-8000-00000000000a'; select pg_temp.is((select status from public.profiles where id = '00000000-0000-4000-8000-00000000000b'), 'unverified', 'free again when that account is deleted'); rollback to gone;
reset role; select pg_temp.is(private.identity_passed('00000000-0000-4000-8000-00000000000b'), 'in_use', 'cannot take a verified number'); set local role authenticated; select pg_temp.is((public.save_details('Bo', 'Botha', '+27830000000', pg_temp.id('920202', 2))).status, 'unverified', 'gave their own');
select public.save_details('Bo', 'Botha', '+27830000000', pg_temp.id('920202', n)) from generate_series(3, 5) n; select pg_temp.refused($$select public.save_details('Bo', 'Botha', '+27830000000', pg_temp.id('920202', 9))$$);
reset role; select pg_temp.is(private.identity_passed('00000000-0000-4000-8000-00000000000b'), 'live', 'their own ID'); update public.profiles set status = 'paused' where id = '00000000-0000-4000-8000-00000000000a'; select pg_temp.is(private.identity_passed('00000000-0000-4000-8000-00000000000a'), 'paused', 'a check does not undo a pause');

-- Recovery emails: only the server's function can touch them, and codes run out
select pg_temp.be('a'); set local role authenticated; select pg_temp.refused('select * from private.recovery_emails'); select pg_temp.refused('select * from private.recovery_codes'); select pg_temp.refused($$select private.start_recovery('a@example.com', '111111', '00000000-0000-4000-8000-0000000000f1', null)$$); select pg_temp.refused($$select private.finish_recovery('00000000-0000-4000-8000-00000000000b', 'b@example.com')$$); select pg_temp.is(public.recovery_email(), null::text, 'none yet');
reset role; select pg_temp.is(state, 'none', 'nothing to send to') from private.start_recovery('a@example.com', '111111', '00000000-0000-4000-8000-0000000000f1', null); select pg_temp.is(state, 'none', 'nobody') from private.start_recovery('nobody@example.com', '111111', '00000000-0000-4000-8000-0000000000f1', null);
select pg_temp.is(private.start_recovery_email('00000000-0000-4000-8000-00000000000a', 'A@example.com', '111111'), 'same', 'own email'); select pg_temp.is(private.start_recovery_email('00000000-0000-4000-8000-00000000000a', 'b@example.com', '111111'), 'send', 'does not say it is taken'); select pg_temp.is(private.finish_recovery_email('00000000-0000-4000-8000-00000000000a', '111111'), 'taken', 'someone else signs in with it');
select pg_temp.is(private.start_recovery_email('00000000-0000-4000-8000-00000000000a', 'Spare@example.com', '222222'), 'send', 'add'); select pg_temp.is(private.finish_recovery_email('00000000-0000-4000-8000-00000000000a', '111111'), 'wrong', 'old code'); select pg_temp.is(private.finish_recovery_email('00000000-0000-4000-8000-00000000000b', '222222'), 'wrong', 'other person'); select pg_temp.is(state, 'none', 'not until confirmed') from private.start_recovery('a@example.com', '111111', '00000000-0000-4000-8000-0000000000f1', null);
select pg_temp.is(private.finish_recovery_email('00000000-0000-4000-8000-00000000000a', '222222'), 'done', 'added'); select pg_temp.is(private.finish_recovery_email('00000000-0000-4000-8000-00000000000a', '222222'), 'wrong', 'used once');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-00000000000a'; set local role authenticated; select pg_temp.is(public.recovery_email(), 's•••@example.com', 'mostly hidden'); reset role;
select pg_temp.is(state, 'none', 'not for 3 days') from private.start_recovery('a@example.com', '333333', '00000000-0000-4000-8000-0000000000f1', null); update private.recovery_emails set added_at = now() - interval '4 days';
savepoint pass; update auth.users set encrypted_password = 'changed' where id = '00000000-0000-4000-8000-00000000000a'; select pg_temp.is((select count(*) from private.recovery_emails), 0::bigint, 'a new password removes it'); rollback to pass;
select pg_temp.is(state || send_to, 'sendspare@example.com', 'start') from private.start_recovery('A@example.com', '333333', '00000000-0000-4000-8000-0000000000f1', null); do $$ begin for i in 1..4 loop perform pg_temp.is(user_id, null::uuid, 'wrong code') from private.check_recovery('a@example.com', '000000', '00000000-0000-4000-8000-0000000000f1'); end loop; end $$;
select pg_temp.is(new_email, 'spare@example.com', 'right code') from private.check_recovery('a@example.com', '333333', '00000000-0000-4000-8000-0000000000f1'); select private.recovery_try_failed('00000000-0000-4000-8000-0000000000f1'); select pg_temp.is(user_id, null::uuid, 'five wrong tries') from private.check_recovery('a@example.com', '333333', '00000000-0000-4000-8000-0000000000f1');
select private.start_recovery('a@example.com', '444444', '00000000-0000-4000-8000-0000000000f1', null); update private.recovery_codes set sent_at = now() - interval '16 minutes'; select pg_temp.is(user_id, null::uuid, 'too old') from private.check_recovery('a@example.com', '444444', '00000000-0000-4000-8000-0000000000f1');
select private.start_recovery('a@example.com', '66666666', '00000000-0000-4000-8000-0000000000f1', 'x'); select private.start_recovery('a@example.com', '55555555', gen_random_uuid(), 'y') from generate_series(1, 5); select pg_temp.is(state, 'limit', 'five an hour for one person asking') from private.start_recovery('a@example.com', '5', gen_random_uuid(), 'y');
select pg_temp.is(user_id, null::uuid, 'another browser') from private.check_recovery('a@example.com', '66666666', gen_random_uuid()); select pg_temp.is(new_email, 'spare@example.com', 'a stranger asking does not cancel theirs') from private.check_recovery('a@example.com', '66666666', '00000000-0000-4000-8000-0000000000f1');
savepoint used; select private.finish_recovery('00000000-0000-4000-8000-00000000000a', 'a@example.com'); select pg_temp.is((select count(*) from auth.sessions where user_id = '00000000-0000-4000-8000-00000000000a') + (select count(*) from private.recovery_emails), 0::bigint, 'signed out everywhere'); select pg_temp.is((select send_to from private.notices where kind = 'recovered'), 'a@example.com', 'old address is told'); rollback to used;

-- The admin page: only someone on the list, with their app, in the last 12 hours
create function pg_temp.app(who text, hours int default 0, aal text default 'aal2') returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000000' || who, 'role', 'authenticated', 'session_id', '00000000-0000-4000-8000-00000000001' || who, 'aal', aal, 'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - hours * 3600)))::text, true) $$;
savepoint boss; reset role; update auth.sessions s set factor_id = f.id from auth.mfa_factors f where f.user_id = s.user_id and s.id = '00000000-0000-4000-8000-00000000001c'; select pg_temp.app('c'); set local role authenticated; select pg_temp.is(public.admin_state(), 'no', 'not an admin');
select pg_temp.refused('select public.admin_home()'); select pg_temp.refused('select public.admin_people()'); select pg_temp.refused('select public.admin_shuttles()'); select pg_temp.refused('select public.admin_rides()'); select pg_temp.refused('select public.admin_stats()'); select pg_temp.refused('select public.admin_history()'); select pg_temp.refused($$select public.admin_do('company_approve', (select id from ids))$$); select pg_temp.refused($$insert into private.admins values ('00000000-0000-4000-8000-00000000000c')$$); select pg_temp.refused('select * from private.admin_log');
reset role; update auth.users set email_confirmed_at = now() where email in ('c@example.com', 'd@example.com'); create temp table codes as select private.invite_admin('c@example.com') c, private.invite_admin('d@example.com') d; grant select on codes to authenticated; select pg_temp.be('c', 1, 'aal1', 'password'); set local role authenticated; select pg_temp.is(public.admin_state(), 'code', 'password alone'); select pg_temp.refused('select public.admin_home()');
reset role; select pg_temp.be('d', 1, 'aal1', 'password'); set local role authenticated; select pg_temp.is(public.admin_state(), 'setup', 'needs an app'); select pg_temp.refused('select public.admin_home()');
reset role; update private.admins set invited_at = now() - interval '2 days' where user_id = '00000000-0000-4000-8000-00000000000d'; set local role authenticated; select pg_temp.is(public.admin_state(), 'no', 'invitation ran out');
reset role; select pg_temp.app('c'); set local role authenticated; select pg_temp.is(public.admin_state(), 'invite', 'needs the code'); select pg_temp.refused('select public.admin_home()'); select pg_temp.is(public.admin_join('nope'), 'wrong', 'a guess'); select pg_temp.is(public.admin_join((select c from codes)), 'ok', 'joined'); select pg_temp.is(public.admin_state(), 'ok', 'in'); select pg_temp.is((public.admin_home() ->> 'companies')::int, 3, 'numbers');
select pg_temp.is(jsonb_array_length(public.admin_people('ADAMS')) + jsonb_array_length(public.admin_people('new')), 1, 'search'); select pg_temp.is(strpos(public.admin_people()::text, '900101'), 0, 'no ID numbers'); select pg_temp.is(jsonb_array_length(public.admin_shuttles('a shuttles', 'todo')), 1, 'to check'); select public.admin_rides(); select pg_temp.is((select (sum((d ->> 'people')::int) + (public.admin_stats() -> 'before' ->> 'people')::int)::int from jsonb_array_elements(public.admin_stats() -> 'days') d), (public.admin_home() ->> 'people')::int, 'days add up');
select pg_temp.refused($$select public.admin_do('verify', '00000000-0000-4000-8000-00000000000b')$$); select pg_temp.refused($$select public.admin_do('vehicle_approve', (public.admin_shuttles('a shuttles') -> 0 -> 'vehicles' -> 0 ->> 'id')::uuid, null, '2020-01-01')$$); select pg_temp.refused($$select public.admin_do('nonsense', '00000000-0000-4000-8000-00000000000b', 'x')$$); select pg_temp.refused($$select public.admin_do('company_approve', '00000000-0000-4000-8000-00000000000b')$$);
reset role; savepoint ver; delete from private.identities where user_id = '00000000-0000-4000-8000-00000000000b'; update public.profiles set status = 'unverified' where id = '00000000-0000-4000-8000-00000000000b'; set local role authenticated;
select pg_temp.refused($$select public.admin_do('verify', '00000000-0000-4000-8000-00000000000b', 'x')$$); select pg_temp.refused($$select public.admin_do('verify', '00000000-0000-4000-8000-00000000000b', 'x', null, pg_temp.id('900101', 1))$$); select pg_temp.is(public.admin_do('verify', '00000000-0000-4000-8000-00000000000b', 'x', null, pg_temp.id('920202', 5)), 'done', 'the number on the ID'); reset role; rollback to ver; set local role authenticated;
select public.admin_do('vehicle_approve', (public.admin_shuttles('a shuttles') -> 0 -> 'vehicles' -> 0 ->> 'id')::uuid, null, '2099-01-01', null, 'AB12CDGP|Toyota Quantum|14'); select pg_temp.refused($$select public.admin_do('company_approve', (select id from ids), null, null, null, 'Old name')$$); select pg_temp.refused($$select public.admin_do('vehicle_approve', (public.admin_shuttles('a shuttles') -> 0 -> 'vehicles' -> 0 ->> 'id')::uuid, null, '2099-01-01', null, 'ZZ1|Toyota Quantum|14')$$); select public.admin_do('company_approve', (select id from ids), null, null, null, 'A Shuttles'); select pg_temp.is(public.admin_shuttles('a shuttles') -> 0 -> 'vehicles' -> 0 ->> 'status', 'approved', 'approved');
select public.admin_do('pause', '00000000-0000-4000-8000-00000000000b', 'testing'); select pg_temp.is(public.admin_people('b@example.com') -> 0 ->> 'status', 'paused', 'paused'); select public.admin_do('unpause', '00000000-0000-4000-8000-00000000000b', 'testing'); select pg_temp.is(public.admin_people('b@example.com') -> 0 ->> 'status', 'live', 'back to verified'); select pg_temp.is(jsonb_array_length(public.admin_history()), 5, 'all written down');
-- A driver is approved with the picture the admin saw, and not without one
create function pg_temp.sam() returns jsonb language sql as $$ select public.admin_shuttles('a shuttles') -> 0 -> 'drivers' -> 0 $$;
select pg_temp.is(pg_temp.sam() ->> 'photo', '/9j/4AAQ', 'admin sees the picture'); select pg_temp.refused($$select public.admin_do('driver_approve', (pg_temp.sam() ->> 'id')::uuid, null, '2099-01-01', null, 'Sam')$$);
create temp table saw as select pg_temp.sam() ->> 'seen' as was; reset role; update public.drivers set photo = '/9j/CCCC'; set local role authenticated; select pg_temp.refused($$select public.admin_do('driver_approve', (pg_temp.sam() ->> 'id')::uuid, null, '2099-01-01', null, (select was from saw))$$);
reset role; update public.drivers set photo = null; set local role authenticated; select pg_temp.refused($$select public.admin_do('driver_approve', (pg_temp.sam() ->> 'id')::uuid, null, '2099-01-01', null, pg_temp.sam() ->> 'seen')$$);
reset role; update public.drivers set photo = '/9j/4AAQ'; set local role authenticated; select public.admin_do('driver_approve', (pg_temp.sam() ->> 'id')::uuid, null, '2099-01-01', null, pg_temp.sam() ->> 'seen'); select pg_temp.is(pg_temp.sam() ->> 'status', 'approved', 'driver approved');
reset role; select pg_temp.app('c', 13); set local role authenticated; select pg_temp.is(public.admin_state(), 'code', 'after 12 hours'); reset role; select pg_temp.app('c', 0, 'aal1'); set local role authenticated; select pg_temp.is(public.admin_state(), 'code', 'app not used');
reset role; insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values ('00000000-0000-4000-8000-0000000000fc', '00000000-0000-4000-8000-00000000000c', 'totp', 'verified', now(), now()); update auth.sessions set factor_id = '00000000-0000-4000-8000-0000000000fc' where id = '00000000-0000-4000-8000-00000000001c'; select pg_temp.app('c'); set local role authenticated; select pg_temp.is(public.admin_state(), 'code', 'signed in with a second app');
reset role; delete from auth.mfa_factors where user_id = '00000000-0000-4000-8000-00000000000c' and id <> '00000000-0000-4000-8000-0000000000fc'; select pg_temp.app('c'); set local role authenticated; select pg_temp.is(public.admin_state(), 'no', 'a different app does not count'); rollback to boss; reset role;

-- Shuttlr approves. A change by the owner needs a new check, but a new phone number doesn't.
reset role;
select pg_temp.is((select seats::int from public.vehicles where plate = 'AB12CDGP'), 14, 'b changed nothing');
select pg_temp.refused($$update public.vehicles set status = 'approved'$$);
update public.companies set status = 'approved'; update public.vehicles set status = 'approved', checked_until = '2030-01-01'; update public.drivers set status = 'approved', checked_until = '2030-01-01';
select pg_temp.be('a'); set local role authenticated;
update public.companies set mobile = '0831111111'; update public.vehicles set seats = 14;
select pg_temp.is((select status from public.companies), 'approved', 'phone change keeps approval'); select pg_temp.is((select status from public.vehicles), 'approved', 'no change keeps approval');
savepoint pic; update public.drivers set photo = '/9j/BBBB'; select pg_temp.is((select status || coalesce(checked_until::text, '-') from public.drivers), 'pending-', 'new picture'); rollback to pic;
update public.vehicles set plate = 'NEW 1 GP'; update public.drivers set name = 'Someone Else'; update public.companies set name = 'Other name';
select pg_temp.is((select status || coalesce(checked_until::text, '-') from public.vehicles), 'pending-', 'new plate'); select pg_temp.is((select status from public.drivers), 'pending', 'new driver'); select pg_temp.is((select status from public.companies), 'pending', 'new name');
reset role; update public.vehicles set status = 'paused'; set local role authenticated; select pg_temp.refused('delete from public.vehicles'); select pg_temp.refused('update public.vehicles set seats = 9');
insert into public.drivers (company_id, name) select id, 'D' || n from public.companies, generate_series(1, 49) n;
select pg_temp.refused($$insert into public.drivers (company_id, name) select id, 'one too many' from public.companies$$);

reset role; select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true); set local role anon;
select pg_temp.refused('select * from public.' || t) from unnest(array['companies', 'vehicles', 'drivers', 'profiles', 'ride_requests']) t;
select pg_temp.refused('select public.start_email_step()'); select pg_temp.refused('select public.two_steps_done()');
select pg_temp.refused($$insert into public.ride_requests (event, leaving_from, people) values ('x', 'y', 1)$$);
reset role;
delete from auth.sessions where user_id = '00000000-0000-4000-8000-00000000000a'; select pg_temp.is((select count(*) from private.phone_sessions), 1::bigint, 'signing out ends it');
rollback;
select 'All account checks passed' as result;
