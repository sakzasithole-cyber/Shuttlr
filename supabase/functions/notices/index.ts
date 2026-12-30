// Sends the emails waiting in private.notices. The database calls this when there's one to send, and again every
// 15 minutes if any are left. It takes no instructions from whoever calls it. Needs ZEPTO_TOKEN, like "welcome".
import postgres from "npm:postgres@3.4.7";
import { noticeEmail } from "./email.js";

const env = (name: string) => Deno.env.get(name) ?? "";
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 1, idle_timeout: 20 });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    const token = env("ZEPTO_TOKEN").trim().replace(/^Zoho-enczapikey\s*/i, "");
    if (!token) { console.error("ZEPTO_TOKEN is missing"); return new Response(null, { status: 204 }); }
    for (const n of await sql`select * from private.next_notices()`) {
      try {
        const mail = noticeEmail(n);
        const res = await fetch("https://api.zeptomail.com/v1.1/email", {
          method: "POST",
          headers: { "Authorization": "Zoho-enczapikey " + token, "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ from: { address: "info@shuttlr.co.za", name: "Shuttlr" }, to: [{ email_address: { address: mail.to } }], subject: mail.subject, htmlbody: mail.html }),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) throw new Error(`ZeptoMail said ${res.status}: ${(await res.text()).slice(0, 300)}`);
        await sql`update private.notices set sent_at = now() where id = ${n.id}`;
      } catch (err) { console.error(`Notice ${n.id}:`, err); }
    }
    return new Response(null, { status: 204 });
  } catch (err) {
    console.error(err);
    return new Response(null, { status: 500 });
  }
});
