/* The admin page. The database decides who gets in and writes down every change (supabase/migrations/*_admin.sql),
   so this page only shows things. It never gets anyone's ID number. */
(async () => {
  const $ = id => document.getElementById(id), { must } = ShuttlrDb;
  const el = (tag, words, cls, ...inside) => { const e = Object.assign(document.createElement(tag), { className: cls || "" }); e.append(...(words ? [words] : []), ...inside); return e; };
  const button = (words, act, cls = "add") => { const b = el("button", words, cls); b.type = "button"; b.addEventListener("click", act); return b; };
  const day = d => new Date(d.length === 10 ? d + "T12:00" : d).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
  const time = d => new Date(d).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });
  const screens = ["busy", "sign-in", "code", "invite", "no", "view"];
  const show = id => { screens.forEach(s => { $(s).hidden = s !== id; }); $("tabs").hidden = id !== "view"; };
  const why = err => {
    console.error(err);
    if (err.code === "P0001") return err.message;
    if (err.code === "42501") { enter(); return ""; }
    if (err.code === "invalid_credentials") return "That email or password is wrong.";
    if (err.code === "mfa_verification_failed") return "That code didn't match. Wait for the next one and type that in.";
    if (err.status === 429) return "That's a lot of tries. Wait a few minutes.";
    return "That didn't work. Check your connection and try again.";
  };
  let db, factor;
  const call = async (name, args) => must(await db.rpc(name, args));

  /* Getting in: password, then the app */
  const forget = () => { $("key").textContent = ""; $("link").removeAttribute("href"); $("qr").removeAttribute("src"); }; // the app's secret
  const enter = async () => {
    forget();
    const { session } = must(await db.auth.getSession());
    $("out").hidden = !session;
    if (!session) return show("sign-in");
    const state = await call("admin_state");
    if (state === "ok") { show("view"); return open(); }
    if (state === "no") { $("no-who").textContent = `You're signed in as ${session.user.email}.`; return show("no"); }
    if (state === "invite") { $("invited").value = ""; return show("invite"); }
    const { all } = must(await db.auth.mfa.listFactors());
    if (state === "code") factor = all.find(f => f.factor_type === "totp" && f.status === "verified").id;
    else {
      for (const f of all) must(await db.auth.mfa.unenroll({ factorId: f.id })); // left over from not finishing
      const made = must(await db.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app", issuer: "Shuttlr" }));
      factor = made.id; $("link").href = made.totp.uri; $("key").textContent = made.totp.secret; $("qr").src = made.totp.qr_code;
    }
    $("setup").hidden = state === "code"; $("digits").value = ""; show("code");
  };
  const onSend = (id, send) => {
    const form = $(id).querySelector("form"), out = form.querySelector(".status"), b = form.querySelector("[type=submit]");
    form.addEventListener("input", () => { out.textContent = ""; });
    form.addEventListener("submit", async e => {
      e.preventDefault(); if (b.disabled) return;
      if ([...form.querySelectorAll("input")].some(f => !f.value.trim())) { out.textContent = "Please fill everything in."; return; }
      b.disabled = true; out.textContent = "";
      try { await send(form.elements); } catch (err) { out.textContent = why(err); }
      b.disabled = false;
    });
  };
  onSend("sign-in", async f => { const pass = f.password.value; must(await db.auth.signInWithPassword({ email: f.email.value.trim(), password: pass })); f.password.value = ""; await enter(); });
  onSend("code", async f => { must(await db.auth.mfa.challengeAndVerify({ factorId: factor, code: f.code.value.replace(/\s/g, "") })); await enter(); });
  onSend("invite", async f => {
    if (await call("admin_join", { p_code: f.code.value }) === "wrong") throw { code: "P0001", message: "That isn't the code. You get 5 tries." };
    await enter();
  });
  $("out").addEventListener("click", async () => { await db.auth.signOut({ scope: "local" }); $("view").replaceChildren(); forget(); location.hash = ""; await enter(); });

  /* Making a change: always asks first */
  let doing = null;
  const ask = (act, id, { title, text, yes, note, until, number, seen }) => {
    doing = { act, id, note, until, number, seen };
    $("ask-title").textContent = title; $("ask-text").textContent = text; $("ask-yes").textContent = yes;
    $("until-box").hidden = !until; $("until").value = ""; $("until").min = new Date().toLocaleDateString("en-CA");
    $("number-box").hidden = !number; $("number").value = "";
    $("note-box").hidden = !note; $("note").value = ""; $("note-box").firstElementChild.textContent = note || "";
    $("ask").querySelector(".status").textContent = ""; $("ask").showModal();
  };
  $("ask-no").addEventListener("click", () => $("ask").close());
  $("ask").querySelector("form").addEventListener("submit", async e => {
    e.preventDefault();
    const out = $("ask").querySelector(".status"), b = $("ask-yes"); if (b.disabled) return;
    if (doing.until && !$("until").value) { out.textContent = "Choose a date."; return; }
    if (doing.number && !/^\d{13}$/.test($("number").value.replace(/\s/g, ""))) { out.textContent = "Type the 13 numbers from their ID."; return; }
    if (doing.note && !$("note").value.trim()) { out.textContent = "Write a short note first."; return; }
    b.disabled = true; out.textContent = "";
    try { await call("admin_do", { p_act: doing.act, p_id: doing.id, p_note: $("note").value.trim() || null, p_until: $("until").value || null, ...(doing.seen && { p_seen: doing.seen }), ...(doing.number && { p_id_number: $("number").value.replace(/\s/g, "") }) }); $("number").value = ""; $("ask").close(); await open(false); }
    catch (err) { out.textContent = why(err); if (err.code === "42501") $("ask").close(); }
    b.disabled = false;
  });

  const tags = { unfinished: ["Sign-up not finished"], unverified: ["Not verified", "warn"], in_use: ["ID already in use", "warn"], live: ["Verified", "good"], blocked: ["Blocked", "stop"], paused: ["Paused", "stop"], pending: ["Needs checking", "warn"], approved: ["Approved", "good"] };
  const tag = s => el("span", tags[s][0], "tag " + (tags[s][1] || ""));
  const link = (href, words) => Object.assign(el("a", words), { href });
  const contact = (email, mobile) => el("p", "", "", link("mailto:" + email, email), ...(mobile ? [", ", link("tel:" + mobile, mobile)] : []));

  const face = (photo, name) => photo ? [Object.assign(el("img", "", "face"), { src: "data:image/jpeg;base64," + photo, alt: "Picture of " + name, width: 120, height: 120 })] : [];

  const person = p => {
    const acts = el("div", "", "acts"), name = [p.name, p.surname].filter(Boolean).join(" ") || p.email;
    const act = (words, code, options) => acts.append(button(words, () => ask(code, p.id, options)));
    const c = el("article", "", "card", el("div", "", "top", el("h3", name), tag(p.status)), ...face(p.photo, name), contact(p.email, p.mobile),
      el("p", `Joined ${day(p.joined)}. ${p.rides} ride request${p.rides === 1 ? "" : "s"}. ${p.has_id ? "ID number saved." : "No ID number yet."}`));
    for (const o of p.same_id || []) c.append(el("p", `Same ID number: ${o.email} (${tags[o.status][0].toLowerCase()})`));
    if (p.status === "in_use" && p.help_asked_at) c.append(el("p", `Asked for a verification check on ${day(p.help_asked_at)}.`));
    if (p.status === "blocked") {
      const last = new Date(Date.parse(p.blocked_at) + 30 * 864e5);
      c.append(el("p", p.review_refused_at ? "Reviewed. Blocked for good." : p.review_asked_at ? `Asked for a review on ${day(p.review_asked_at)}.` : last < new Date() ? "Didn't ask for a review in time. Blocked for good." : `Can ask for a review until ${day(last.toISOString())}.`));
      act("Let them back in", "let_back", { title: "Let them back in?", text: `${name} will have to give their own ID number. They'll get an email.`, yes: "Let them back in", note: "Why? This goes in the history" });
      if (!p.review_refused_at) act("Keep blocked for good", "keep_blocked", { title: "Block for good?", text: `${name} will get an email saying the account is permanently blocked.`, yes: "Block for good", note: "Why? This goes in the history" });
    }
    if (["unverified", "in_use"].includes(p.status) && p.has_id) act("Mark as verified", "verify", { title: "Mark as verified?", text: `Only do this once you've checked that ${name}'s ID is real and matches their face. They'll get an email.${p.same_id ? " Any other account with this ID number that isn't verified will be blocked." : ""}`, yes: "Yes, they're verified", number: true, note: "How did you check? Don't type the ID number here" });
    if (["unverified", "live"].includes(p.status)) act("Pause", "pause", { title: "Pause this account?", text: `${name} won't be able to ask for rides until you unpause it.`, yes: "Pause", note: "Why? This goes in the history" });
    if (p.status === "paused") act("Unpause", "unpause", { title: "Unpause this account?", text: `${name} can use Shuttlr again.`, yes: "Unpause", note: "Why? This goes in the history" });
    if (acts.children.length) c.append(acts);
    return c;
  };

  const shuttle = s => {
    const c = el("article", "", "card", el("div", "", "top", el("h3", s.name), tag(s.status)), el("p", `${s.contact_name}, ${s.area}. Joined ${day(s.created_at)}.`), contact(s.email, s.mobile));
    const acts = el("div", "", "acts");
    if (s.status !== "approved") acts.append(button("Approve company", () => ask("company_approve", s.id, { title: "Approve this company?", text: `Only do this once you've checked ${s.name}'s registration, permits and insurance.`, yes: "Approve", seen: s.name })));
    if (s.status !== "paused") acts.append(button("Pause company", () => ask("company_pause", s.id, { title: "Pause this company?", text: `${s.name} will see that it's paused.`, yes: "Pause" })));
    c.append(acts);
    const part = (kind, x, name, more) => {
      const old = x.until && x.until < new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }), row = el("div", "", "part", el("div", "", "top", el("b", name), old && x.status === "approved" ? el("span", "Documents ran out", "tag stop") : tag(x.status)));
      const words = [more, x.until && x.status === "approved" ? `${old ? "Ran out" : "Documents valid until"} ${day(x.until)}` : ""].filter(Boolean).join(". "); if (words) row.append(el("p", words)); if (kind === "driver") row.append(...(x.photo ? face(x.photo, name) : [el("p", "No picture yet, so they can't be approved.")]));
      const a = el("div", "", "acts", ...(kind === "driver" && !x.photo ? [] : [button(x.status === "approved" ? "Change the date" : "Approve", () => ask(kind + "_approve", x.id, { title: `Approve ${name}?`, text: kind === "vehicle" ? "Check the licence disc, roadworthy, operating licence and insurance." : "Check that the picture matches the driver's licence, and check the professional driving permit and police clearance.", yes: "Approve", until: true, seen: kind === "vehicle" ? [x.plate, x.make, x.seats].join("|") : x.seen }))]));
      if (x.status !== "paused") a.append(button("Pause", () => ask(kind + "_pause", x.id, { title: `Pause ${name}?`, text: "The company will see that it's paused.", yes: "Pause" })));
      row.append(a); return row;
    };
    s.vehicles.forEach(v => c.append(part("vehicle", v, v.plate, `${v.make}, ${v.seats} seat${v.seats === 1 ? "" : "s"}`)));
    s.drivers.forEach(d => c.append(part("driver", d, d.name, "Driver")));
    if (!s.vehicles.length && !s.drivers.length) c.append(el("p", "No vehicles or drivers yet."));
    return c;
  };

  /* A list with a search box and a filter */
  const listing = (title, rpc, draw, choices, only) => {
    const box = Object.assign(el("input"), { type: "search", placeholder: "Search name, email or number" }), pick = el("select"), list = el("div", "", "list"), status = el("p", "", "status"); let turn = 0;
    box.setAttribute("aria-label", "Search"); pick.setAttribute("aria-label", "Show"); status.setAttribute("role", "status");
    for (const [v, t] of choices) pick.append(new Option(t, v, false, v === only));
    const get = async from => {
      const mine = ++turn;
      try {
        const rows = await call(rpc, { p_find: box.value, p_only: pick.value, p_from: from }); if (mine !== turn) return;
        status.textContent = ""; if (!from) list.replaceChildren(); list.querySelector(".more")?.remove(); list.append(...rows.map(draw));
        if (!list.children.length) list.append(el("p", "Nothing here.", "calm"));
        if (rows.length === 30) list.append(button("Show more", () => get(from + 30), "btn light more"));
      } catch (err) { if (mine === turn) status.textContent = why(err); }
    };
    let wait; box.addEventListener("input", () => { clearTimeout(wait); wait = setTimeout(() => get(0), 300); });
    pick.addEventListener("change", () => { history.replaceState(null, "", `#${location.hash.slice(1).split("/")[0]}/${pick.value}`); get(0); });
    return [[el("h1", title), el("div", "", "find", box, pick), status, list], get(0)];
  };

  const views = {
    home: async () => {
      const h = await call("admin_home"), todo = [[h.help, "Passengers waiting for a verification check", "#people/help"], [h.reviews, "Blocked accounts asking for a review", "#people/review"], [h.shuttles, "Shuttles to check", "#shuttles/todo"], [h.expiring, "Documents running out within 30 days", "#shuttles/expiring"]].filter(t => t[0]);
      const num = (n, words, small) => el("div", "", "", el("b", String(n)), el("span", words), el("small", small));
      return [el("h1", "To do"), ...todo.map(([n, words, href]) => { const a = link(href, words); a.className = "todo"; a.append(el("b", String(n))); return a; }),
        ...(h.emails ? [el("p", `${h.emails} email${h.emails === 1 ? " hasn't" : "s haven't"} gone out. Tell Claude.`, "calm")] : []), ...(todo.length || h.emails ? [] : [el("p", "Nothing needs you right now.", "calm")]),
        el("div", "", "nums", num(h.people, "Passengers", `${h.people_week} new this week`), num(h.verified, "Verified", "Passengers"), num(h.companies, "Shuttle companies", `${h.companies_week} new this week`), num(h.approved, "Approved", "Shuttle companies"), num(h.rides, "Ride requests", `${h.seats} seats`))];
    },
    people: only => listing("Passengers", "admin_people", person, [["", "Everyone"], ["help", "Asked for help"], ["review", "Asked for a review"], ["unverified", "Not verified"], ["in_use", "ID in use"], ["live", "Verified"], ["blocked", "Blocked"], ["paused", "Paused"], ["unfinished", "Not finished"]], only),
    shuttles: only => listing("Shuttles", "admin_shuttles", shuttle, [["", "All"], ["todo", "To check"], ["expiring", "Running out"], ["approved", "Approved"], ["paused", "Paused"]], only),
    rides: async () => {
      const rows = await call("admin_rides");
      return [el("h1", "Where people want to go"), ...(rows.length ? rows.map(r => el("article", "", "card", el("div", "", "top", el("h3", r.event), el("span", `${r.seats} seat${r.seats === 1 ? "" : "s"}`, "tag warn")), ...r.places.map(p => el("p", `${p.seats} from ${p.place}`)))) : [el("p", "No ride requests yet.", "calm")])];
    },
    analytics: async () => Analytics(await call("admin_stats"), await call("admin_rides"), el),
    history: async () => {
      const did = { joined: "Became an admin", verify: "Marked as verified", pause: "Paused", unpause: "Unpaused", let_back: "Let back in", keep_blocked: "Blocked for good", company_approve: "Approved company", company_pause: "Paused company", vehicle_approve: "Approved vehicle", vehicle_pause: "Paused vehicle", driver_approve: "Approved driver", driver_pause: "Paused driver" }, rows = await call("admin_history");
      return [el("h1", "History"), ...(rows.length ? rows.map(r => el("article", "", "card", el("h3", `${did[r.act] || r.act}: ${r.about}`), ...(r.note ? [el("p", r.note)] : []), el("p", `${time(r.at)}, by ${r.admin_email}`))) : [el("p", "Every change you make here will be listed.", "calm")])];
    }
  };
  let last = 0;
  const open = async (top = true) => {
    const mine = ++last, [name, only = ""] = location.hash.slice(1).split("/"), now = Object.hasOwn(views, name) ? name : "home";
    document.querySelectorAll("#tabs a").forEach(a => a.hash === "#" + now ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
    { const t = document.querySelector("#tabs [aria-current]"); $("tabs").scrollLeft = t.offsetLeft - 60; }
    try {
      const made = views[now](only), parts = Array.isArray(made) ? made[0] : await made; if (mine !== last) return;
      $("view").replaceChildren(...parts); $("view").dataset.at = now; parts.forEach(p => p.draw?.()); if (top) scrollTo(0, 0);
    } catch (err) { if (mine === last) $("view").replaceChildren(el("p", why(err), "status"), button("Try again", () => open(), "btn")); }
  };
  addEventListener("hashchange", () => { if (!$("view").hidden) open(); });

  /* Keeping it on the phone or computer */
  let prompt;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; $("install").hidden = false; });
  $("install").addEventListener("click", async () => { if (!prompt) return; prompt.prompt(); await prompt.userChoice; prompt = null; $("install").hidden = true; });
  addEventListener("appinstalled", () => { $("install").hidden = true; });
  if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) $("ios").hidden = false;

  const start = async () => {
    try { db = await ShuttlrDb.open(); await enter(); }
    catch (err) { console.error(err); $("busy").replaceChildren("We couldn't connect. ", button("Try again", start)); show("busy"); }
  };
  await start();
})();
