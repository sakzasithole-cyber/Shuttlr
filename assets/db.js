/* The way in to the accounts database. The library is big, so it only loads when someone needs it. */
(() => {
  const KEY = "shuttlr-account", RIDES = "shuttlr-rides";
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let client, busy = Promise.resolve();
  const open = () => client ||= new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = "/assets/supabase.js"; s.onerror = () => { client = null; s.remove(); no(new Error("no connection")); };
    s.onload = () => ok(supabase.createClient(SHUTTLR.database.url, SHUTTLR.database.key, { auth: { storageKey: KEY, detectSessionInUrl: false } }));
    document.head.append(s);
  });
  const must = ({ data, error }) => { if (error) throw error; return data; };

  /* Ride requests stay on the phone until someone signs in, then they move to the account */
  const here = () => read(RIDES) || [];
  const move = async () => {
    const db = await open();
    if (!must(await db.auth.getSession()).session) return null;
    const rides = here();
    if (rides.length) {
      const { error } = await db.from("ride_requests").insert(rides.map(r => ({ event: r.event, leaving_from: r.from, people: Number(r.people) })).reverse());
      if (error) console.error(error); // still show the ones that are there
      else write(RIDES, here().slice(0, Math.max(0, here().length - rides.length))); // new ones go in front
    }
    return must(await db.from("ride_requests").select().order("created_at", { ascending: false }).order("id")).map(r => ({ event: r.event, from: r.leaving_from, people: String(r.people) }));
  };
  window.ShuttlrDb = {
    open, must,
    signedIn: () => !!read(KEY),
    addRide: r => { write(RIDES, [r, ...here()].slice(0, 20)); if (read(KEY)) ShuttlrDb.rides().catch(console.error); },
    me: async () => {
      const db = await open(), { session } = must(await db.auth.getSession());
      if (!session) return null;
      const me = { email: session.user.email, ...must(await db.from("profiles").select("name, surname, mobile, status").maybeSingle()) };
      return { ...me, name: [me.name, me.surname].filter(Boolean).join(" ") };
    },
    // One at a time, so the same ride isn't moved twice
    rides: () => window.ShuttlrDb.signedIn() ? busy = busy.catch(() => {}).then(move).then(r => r || here()) : Promise.resolve(here())
  };
  document.addEventListener("DOMContentLoaded", () => {
    if (SHUTTLR.signUps === false) document.querySelectorAll("[data-new-account], [data-sign-ups]").forEach(a => a.hidden = true);
    if (!read(KEY)) return;
    document.querySelectorAll(".sign-in").forEach(a => a.textContent = "Account");
    document.querySelectorAll("[data-new-account]").forEach(a => a.hidden = true);
  });
})();
