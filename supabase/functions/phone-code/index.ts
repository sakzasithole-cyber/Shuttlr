// The second step of signing in to a shuttle account: sends a code by SMS and checks it.
// The rules and limits are in the database (migrations/*_phone_step.sql).
// Needs BULKSMS_TOKEN_ID and BULKSMS_TOKEN_SECRET under Edge Functions > Secrets in Supabase.
import postgres from "npm:postgres@3.4.7";

const env = (name: string) => Deno.env.get(name) ?? "";
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 1, idle_timeout: 20 });
const key = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}").default ?? env("SUPABASE_ANON_KEY");

const headers = {
  "Access-Control-Allow-Origin": "https://shuttlr.co.za",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST",
  "Vary": "Origin",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });

const sendSms = async (to: string, body: string) => {
  const id = env("BULKSMS_TOKEN_ID"), secret = env("BULKSMS_TOKEN_SECRET");
  if (!id || !secret) throw new Error("SMS isn't set up");
  const res = await fetch("https://api.bulksms.com/v1/messages", {
    method: "POST",
    headers: { "Authorization": "Basic " + btoa(`${id}:${secret}`), "Content-Type": "application/json" },
    body: JSON.stringify({ to, body }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`SMS refused: ${res.status} ${(await res.text()).slice(0, 200)}`);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply({ state: "error" }, 405);
  try {
    // Supabase confirms who this is and that they're still signed in
    const authorization = req.headers.get("Authorization") ?? "";
    const who = await fetch(env("SUPABASE_URL") + "/auth/v1/user", { headers: { authorization, apikey: key } });
    if (!who.ok) return reply({ state: "signed-out" }, 401);
    const user = (await who.json()).id;
    const session = JSON.parse(atob(authorization.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id;
    if (!user || !session) return reply({ state: "signed-out" }, 401);

    const input = await req.json().catch(() => ({}));
    if (input?.code !== undefined) {
      if (!/^\d{6}$/.test(String(input.code))) return reply({ state: "wrong" });
      const [{ ok }] = await sql`select private.check_phone_code(${user}::uuid, ${session}::uuid, ${String(input.code)}) as ok`;
      return reply({ state: ok ? "done" : "wrong" });
    }

    const wanted = input?.phone ?? null;
    if (wanted !== null && !/^\+27[6-8]\d{8}$/.test(String(wanted))) return reply({ state: "number" });
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    const [{ state, phone }] = await sql`select * from private.start_phone_code(${user}::uuid, ${session}::uuid, ${wanted}::text, ${code})`;
    if (state === "send") {
      try {
        await sendSms(phone, `${code} is your Shuttlr code. We'll never ask you for it, so don't share it.`);
      } catch (err) {
        console.error(err);
        // Nothing was sent, so it can be tried again right away. It still counts towards the limits.
        await sql`update private.phone_codes set sent_at = sent_at - interval '6 minutes' where session_id = ${session}::uuid and sent_at > now() - interval '5 minutes'`;
        return reply({ state: "unsent" });
      }
    }
    return reply({ state, ends: phone ? phone.slice(-3) : null });
  } catch (err) {
    console.error(err);
    return reply({ state: "error" }, 500);
  }
});
