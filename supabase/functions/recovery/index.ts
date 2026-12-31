// Recovery emails: adding one, getting back in with it, and removing a lost authenticator app.
// The rules and limits are in the database (migrations/*_recovery.sql). Needs ZEPTO_TOKEN, like "welcome".
import postgres from "npm:postgres@3.4.7";

const env = (name: string) => Deno.env.get(name) ?? "";
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 1, idle_timeout: 20 });
const url = env("SUPABASE_URL");
const key = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}").default ?? env("SUPABASE_ANON_KEY");
const secret = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default ?? env("SUPABASE_SERVICE_ROLE_KEY");

const headers = {
  "Access-Control-Allow-Origin": "https://shuttlr.co.za",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST",
  "Vary": "Origin",
};
const reply = (state: string, more = {}) => Response.json({ state, ...more }, { headers });

const admin = (method: string, path: string, body?: unknown) => fetch(`${url}/auth/v1/admin/${path}`, {
  method, headers: { apikey: secret, "Content-Type": "application/json", ...(secret.startsWith("eyJ") ? { Authorization: `Bearer ${secret}` } : {}) }, body: body && JSON.stringify(body),
});
const knowsPassword = async (email: string, password: string) => {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  if (!res.ok) { await res.body?.cancel(); return false; }
  const { access_token } = await res.json();
  await fetch(`${url}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${access_token}` } }); // that was only a check
  return true;
};
const sendCode = async (to: string, code: string, why: string) => {
  const token = env("ZEPTO_TOKEN").trim().replace(/^Zoho-enczapikey\s*/i, "");
  const html = `<div style="max-width:520px;margin:0 auto;font-family:Arial,sans-serif;font-size:17px;line-height:1.5;color:#17191c"><p style="background:#ffc629;margin:0;padding:18px 24px;font-size:26px;font-weight:bold">Shuttlr</p><div style="padding:24px"><p>${why}</p><p style="font-size:34px;font-weight:bold;letter-spacing:4px;margin:18px 0">${code}</p><p>It works for 15 minutes. We'll never ask you for it, so don't share it. If this wasn't you, ignore this email.</p></div></div>`;
  const res = await fetch("https://api.zeptomail.com/v1.1/email", {
    method: "POST",
    headers: { "Authorization": "Zoho-enczapikey " + token, "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ from: { address: "info@shuttlr.co.za", name: "Shuttlr" }, to: [{ email_address: { address: to } }], subject: `${code} is your Shuttlr code`, htmlbody: html }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`ZeptoMail said ${res.status}: ${(await res.text()).slice(0, 300)}`);
};
const newCode = (digits = 6) => {
  const n = new Uint32Array(1), most = 10 ** digits;
  do crypto.getRandomValues(n); while (n[0] >= Math.floor(2 ** 32 / most) * most); // so every code is as likely
  return String(n[0] % most).padStart(digits, "0");
};
const isEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 200 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(v);
const isCode = (v: unknown): v is string => typeof v === "string" && /^\d{6}(\d\d)?$/.test(v);
const isTicket = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
/** Who's asking, scrambled, so one person can't ask for everyone's codes */
const asker = async (req: Request) => {
  const from = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
  return from ? new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret + from))) : null;
};

/** Whoever is signed in. An account with a company or an authenticator app must have done both steps. */
const signedIn = async (req: Request) => {
  const headers = { Authorization: req.headers.get("Authorization") ?? "", apikey: key, "Content-Type": "application/json" };
  const who = await fetch(`${url}/auth/v1/user`, { headers });
  if (!who.ok) return null;
  const user = await who.json();
  if (!user.id || !user.email_confirmed_at) return null;
  const [{ strict }] = await sql`select exists (select 1 from public.companies where owner_id = ${user.id}::uuid) or exists (select 1 from auth.mfa_factors where user_id = ${user.id}::uuid and status = 'verified') as strict`;
  const done = await fetch(`${url}/rest/v1/rpc/two_steps_done`, { method: "POST", headers, body: "{}" });
  const both = done.ok && (await done.json()) === true;
  return strict && !both ? null : { id: user.id as string, email: user.email as string, both };
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply("error");
  try {
    const input = await req.json().catch(() => ({})), { act, email, code, password, ticket } = input ?? {};

    // Getting back in, for someone who isn't signed in
    if (act === "start") {
      if (!isEmail(email)) return reply("error");
      // The answer is the same, and just as quick, whether or not there's an account or a recovery email.
      // The ticket ties the code to this browser. The code is longer, because anyone can ask for one.
      const made = newCode(8), pass = crypto.randomUUID(), who = await asker(req);
      EdgeRuntime.waitUntil((async () => {
        const [{ state, send_to }] = await sql`select * from private.start_recovery(${email}, ${made}, ${pass}::uuid, ${who}::bytea)`;
        if (state === "send") await sendCode(send_to, made, "Use this code to get back into your Shuttlr account:");
      })().catch(console.error));
      return reply("sent", { ticket: pass });
    }
    if (act === "check" || act === "finish") {
      if (!isEmail(email) || !isCode(code) || !isTicket(ticket)) return reply("wrong");
      const [found] = await sql`select * from private.check_recovery(${email}, ${code}, ${ticket}::uuid)`;
      if (!found?.user_id) return reply("wrong");
      if (act === "check") return reply("ok", { app: found.has_app });
      if (typeof password !== "string" || password.length < 8 || password.length > 72) return reply("weak");
      if (found.has_app && !(await knowsPassword(email, password))) {
        await sql`select private.recovery_try_failed(${ticket}::uuid)`;
        return reply("password");
      }
      const res = await admin("PUT", `users/${found.user_id}`, { email: found.new_email, email_confirm: true, ...(found.has_app ? {} : { password }) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.error_code === "weak_password") return reply("weak");
        if (err.error_code === "email_exists") return reply("taken");
        throw new Error(`Couldn't change the email: ${res.status} ${JSON.stringify(err).slice(0, 200)}`);
      }
      await sql`select private.finish_recovery(${found.user_id}::uuid, ${email.toLowerCase()})`;
      return reply("done", { email: found.new_email });
    }

    // The rest is for someone who's signed in
    const me = await signedIn(req);
    if (!me) return reply("signed-out");
    if (act === "add") {
      if (!isEmail(email) || typeof password !== "string") return reply("error");
      const made = newCode();
      const [{ state }] = await sql`select private.start_recovery_email(${me.id}::uuid, ${email}, ${made}) as state`;
      if (state !== "send") return reply(state);
      if (!(await knowsPassword(me.email, password))) return reply("password"); // counts towards the limit
      try { await sendCode(email, made, "Use this code to make this the recovery email for your Shuttlr account:"); } catch (err) { console.error(err); return reply("unsent"); }
      return reply("sent");
    }
    if (act === "added") {
      if (!isCode(code)) return reply("wrong");
      const [{ state }] = await sql`select private.finish_recovery_email(${me.id}::uuid, ${code}) as state`;
      return reply(state);
    }
    if (act === "remove-app") {
      if (!me.both) return reply("signed-out");
      if (typeof password !== "string" || !(await knowsPassword(me.email, password))) return reply("password");
      // The admin page depends on the app, so an admin's can't be removed here
      if ((await sql`select 1 from private.admins where user_id = ${me.id}::uuid`).length) return reply("error");
      const apps = await sql`select id, status from auth.mfa_factors where user_id = ${me.id}::uuid`;
      for (const { id } of apps) {
        const res = await admin("DELETE", `users/${me.id}/factors/${id}`);
        if (!res.ok) throw new Error(`Couldn't remove the app: ${res.status}`);
      }
      if (apps.some((f) => f.status === "verified")) await sql`insert into private.notices (user_id, kind) values (${me.id}::uuid, 'app_removed')`;
      return reply("done");
    }
    return reply("error");
  } catch (err) {
    console.error(err);
    return reply("error");
  }
});
