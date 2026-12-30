-- Takes the block on new accounts out again. They're only hidden on the site, with signUps in assets/config.js.
drop trigger shuttlr_sign_ups on auth.users;
drop function private.sign_ups_open();
drop table private.settings;
