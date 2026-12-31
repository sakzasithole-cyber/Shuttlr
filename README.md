# Shuttlr

The registration site for shuttlr.co.za. It's plain HTML, CSS and JavaScript with no build step.

- `index.html`: riders
- `operators/`: a short "Drive with us" page, and `operators/register/` with the costs and the form
- `app/`: the events app. Edit `app/events.json` to add or change events
- `app/map.js` and `app/venues.json`: the event map and where each venue is
- `app/bookings.js`: the booking and payment rules, not connected to a payment company yet
- `app/demo/`: a click-through of those rules with pretend money
- `privacy/`: privacy notice
- `assets/scene.js`: the van at the top, which reacts to the event and group size
- `assets/game.js`: the pothole game. Link straight to it with `/#game`
- `assets/config.js`: the settings you need to fill in
- `registrations/Code.gs`: saves registrations to a Google Sheet

## Turn on registrations

Until this is done, the forms tell people registration isn't open and save nothing.

1. Create a Google Sheet called "Shuttlr registrations". Keep it private, because it will hold personal information.
2. In the sheet, open **Extensions > Apps Script**. Replace what's there with `registrations/Code.gs` and save.
3. Choose `setup` in the toolbar and click **Run**. Approve the permissions. Google may warn that the app isn't verified. It's your own script, so choose **Advanced** and continue. The sheet now has "Riders" and "Operators" tabs.
4. Click **Deploy > New deployment** and choose **Web app**. Set **Execute as** to *Me* and **Who has access** to *Anyone*, then deploy.
5. Copy the web app URL (it ends in `/exec`) into `endpoint` in `assets/config.js`. Fill in `contactEmail` and any social links too.
6. Publish the site, register once on each form, and check that both rows appear in the sheet.

Each new rider is added once to the "Email list" tab and gets a welcome email. It comes from info@shuttlr.co.za through ZeptoMail. Its Send Mail token goes in the script's **Project Settings > Script properties** as `ZEPTO_TOKEN`, never in this repository. Run `setup` again to send any that are still waiting or failed. If someone replies STOP, change their status to `Stopped` rather than deleting the row.

Google emails you each time an operator registers. If you change `Code.gs` later, use **Deploy > Manage deployments > Edit > New version** so the URL stays the same.

## Turn on the map and place suggestions

This is optional. With a Google key, the Events tab in the app gets a **Map** button and Google suggests suburbs and towns as people type. Without one, the button is hidden and the field is a plain text box.

1. In [Google Cloud](https://console.cloud.google.com/), create a project and link a billing account. Google gives a free monthly amount for each, about 10,000 map views and 10,000 lookups (December 2026), and charges after that. Check the current prices first.
2. Under **APIs & Services > Library**, enable **Maps JavaScript API** and **Places API (New)**.
3. Under **Credentials**, create an API key and restrict it before using it:
   - Application restrictions: **Websites**, adding `https://shuttlr.co.za/*`
   - API restrictions: **Maps JavaScript API** and **Places API (New)** only
4. Under each API's **Quotas**, set a daily limit of about 300 (map loads, and autocomplete requests) to stay inside the free amount. Set a budget alert too.
5. Paste the key into `googleMapsKey` in `assets/config.js`.

## Events in the app

The map finds a venue by looking up the event's `place` in `app/venues.json` (latitude, longitude, from OpenStreetMap). For a new venue, add it there with exactly the same wording. Events without one are listed under "Not on the map".

Each event in `app/events.json` has a name, `start` and `end` dates (year-month-day), place, region, type, icon and official site (`https://` only). If there are no dates yet, leave them out and use `when`, e.g. "Usually early July". Events disappear the day after they end. Dates were last checked on 31 December 2026.

Riders can add an event that isn't listed. It shows in the Riders tab with `NEW:` in front of the event, its place and its date.

## Accounts

Everyone signs in with an email and password, and confirms their email with a code. `/app/account/` is for passengers: their details and ride requests. `/operators/account/` is for shuttle companies: vehicles and drivers, with a second step each time they sign in: a code by email or from an authenticator app, whichever they pick (or by SMS once that's on). `assets/signin.js` is shared by both.

The data is in Supabase. `supabase/migrations` holds the tables and the rules about who can see what, in the order they were applied.

**New accounts are hidden** on the site until the ID and selfie checks are ready. People with accounts can still sign in. To show them again, set `signUps: true` in `assets/config.js`. This only hides the form; the database still accepts new accounts. For testing, `/app/account/#try-CODE` still shows the form (see `tryCode` in `assets/config.js`; the code itself is never kept here).

To switch accounts on, in the Supabase dashboard:

1. **Authentication > Emails > SMTP Settings**: enter ZeptoMail's SMTP details, sending from `info@shuttlr.co.za`. Without this, codes only reach people on the Supabase team.
2. **Authentication > Emails > Templates**: in "Confirm sign up", "Magic link or OTP" and "Reset password", replace the link with `Your Shuttlr code is {{ .Token }}`.
3. **Authentication > URL Configuration**: set the site URL to `https://shuttlr.co.za`. Under **Sign In / Providers > Email**, set the minimum password length to 8.
4. For the welcome email, **Edge Functions > Secrets**: add `ZEPTO_TOKEN`, the same ZeptoMail token the registrations script uses. It goes out once, after someone saves their details. The words are in `supabase/functions/welcome/email.js`.
5. For SMS codes, **Edge Functions > Secrets**: add `BULKSMS_TOKEN_ID` and `BULKSMS_TOKEN_SECRET`, then set `smsCodes: true` in `assets/config.js`. Until then people choose between email and the authenticator app. Limits on how many are sent are in the `phone_step` migration.

Never put those passwords in this repository. To approve a company, vehicle or driver, change its `status` in the Supabase table editor. Vehicles and drivers also need `checked_until`, the date the first of their documents runs out.

One ID number has one verified account. Anyone who gives a number that has already passed the check is told it's in use and can ask for help. To add an admin, run `select private.invite_admin('name@example.com')` in the SQL editor and give them the code it shows in person or by phone. They have a day to sign in, set up an app and type it in. Once a person passes the ID and selfie check, mark them as verified on the admin page and type in the number from their ID, which must match the one on the account: they go live and any other account with that number is blocked. If a blocked person asks for a review (they have 30 days), finish it with `select private.finish_review('name@example.com', true)` to let them back in, or `false` to block them for good. The `notices` function sends the emails.

People can add a recovery email on their account page, and get back in with it if they lose their sign-in email (`supabase/functions/recovery`). It starts working after 3 days, and changing the password removes it. It then becomes the sign-in email. Deploy `welcome`, `notices` and `recovery` with JWT checking off, because they check who is asking themselves.

**Profile pictures:** passengers take their own on their account page, and companies take each driver's (`assets/photo.js`). They're taken with the camera, not uploaded. A driver can't be approved without one, and changing it means a new check.

**Admin page:** `/admin/` shows what needs doing and is where accounts are verified, reviewed, paused and approved. It needs a password and an authenticator app. How to add an admin is at the top of the `_admin.sql` migration.

Passengers' ID numbers are stored encrypted. If a lawyer confirms that a police or court request is valid, open one in the SQL editor with `select private.open_id('name@example.com', 'case number, who asked, and the order')`. Every use is recorded in `private.id_lookups`.

After changing the database, run `supabase/tests/accounts.sql` on it. It checks the access rules and undoes itself.

## Links for ads and posts

Add tags to a link and the sheet records where each person came from:

    https://shuttlr.co.za/?utm_source=instagram&utm_medium=story&utm_campaign=ultra
    https://shuttlr.co.za/operators/?utm_source=facebook&utm_campaign=operators

Add `event` to fill in the event for them:

    https://shuttlr.co.za/?event=Ultra%20Cape%20Town&utm_source=instagram

## Run it locally

    python3 -m http.server 8000
    node tests/registration.test.js   # needs Playwright
    node tests/app.test.js
    node --test tests/bookings.test.mjs
