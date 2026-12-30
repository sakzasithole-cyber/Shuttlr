// Sends one welcome email when someone finishes signing up: one for passengers, another for shuttles.
// It only ever goes to the confirmed address of whoever is signed in, and once each.
// Needs ZEPTO_TOKEN under Edge Functions > Secrets in Supabase (the same one the registrations script uses).
import postgres from "npm:postgres@3.4.7";
import { welcomeEmail } from "./email.js";

const env = (name: string) => Deno.env.get(name) ?? "";
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 1, idle_timeout: 20 });
const key = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}").default ?? env("SUPABASE_ANON_KEY");

const headers = {
  "Access-Control-Allow-Origin": "https://shuttlr.co.za",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST",
  "Vary": "Origin",
};
const reply = (state: string, status = 200) => Response.json({ state }, { status, headers });

const send = async (token: string, to: string, mail: { subject: string; html: string }) => {
  const res = await fetch("https://api.zeptomail.com/v1.1/email", {
    method: "POST",
    headers: { "Authorization": "Zoho-enczapikey " + token, "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ from: { address: "info@shuttlr.co.za", name: "Shuttlr" }, to: [{ email_address: { address: to } }], subject: mail.subject, htmlbody: mail.html }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`ZeptoMail said ${res.status}: ${(await res.text()).slice(0, 300)}`);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply("error", 405);
  try {
    // Supabase confirms who this is and that they're still signed in
    const who = await fetch(env("SUPABASE_URL") + "/auth/v1/user", { headers: { authorization: req.headers.get("Authorization") ?? "", apikey: key } });
    if (!who.ok) return reply("signed-out", 401);
    const user = await who.json();
    if (!user.id || !user.email || !user.email_confirmed_at) return reply("signed-out", 401);
    const { kind } = await req.json().catch(() => ({}));
    if (kind !== "rider" && kind !== "shuttle") return reply("error", 400);
    const token = env("ZEPTO_TOKEN").trim().replace(/^Zoho-enczapikey\s*/i, "");
    if (!token) return reply("off");

    const [{ state, name }] = await sql`select * from private.start_welcome(${user.id}::uuid, ${kind})`;
    if (state !== "send") return reply(state);
    try {
      await send(token, user.email, welcomeEmail(kind, name));
    } catch (err) {
      console.error(err);
      await sql`delete from private.welcomes where user_id = ${user.id}::uuid and kind = ${kind}`; // try again next time they open their account
      return reply("unsent");
    }
    return reply("sent");
  } catch (err) {
    console.error(err);
    return reply("error", 500);
  }
});
