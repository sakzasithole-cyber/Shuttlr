// Goes through the admin page with a stand-in for Supabase. Who gets in is checked on the database, by supabase/tests/accounts.sql.
// Run: node tests/admin.test.js   (needs Playwright with Chromium; SHOTS=folder saves pictures)
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, ".."), shots = process.env.SHOTS, types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let few = false, state = "no", factors = [], refuse = "", n = 0, session = 1; const did = [], calls = [];
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
const base = { surname: "Mokoena", mobile: "+27821234567", has_id: true, rides: 1, joined: "2026-12-29T09:00:00Z", help_asked_at: null, blocked_at: null, review_asked_at: null, review_refused_at: null, same_id: null };
const people = [
  { ...base, id: "p1", name: "Thandi", email: "thandi@example.com", status: "in_use", help_asked_at: ago(1), same_id: [{ email: "other@example.com", status: "unverified" }] },
  { ...base, id: "p2", name: "Sipho", surname: "<b>Dlamini</b>", email: "sipho@example.com", status: "blocked", blocked_at: ago(3), review_asked_at: ago(1) },
  { ...base, id: "p3", name: "Lerato", email: "lerato@example.com", status: "live" }, { ...base, id: "p4", name: null, surname: null, mobile: null, has_id: false, rides: 0, email: "new@example.com", status: "unfinished" }];
const shuttles = [{ id: "c1", name: "Thandi's Shuttles", contact_name: "Thandi M", mobile: "+27831111111", area: "Soweto", status: "pending", created_at: ago(2), email: "shuttle@example.com", vehicles: [{ id: "v1", plate: "AB12CDGP", make: "Toyota Quantum", seats: 14, status: "pending", until: null }, { id: "v2", plate: "FJ88TKGP", make: "Mercedes Sprinter", seats: 22, status: "approved", until: "2020-01-31" }], drivers: [{ id: "d1", name: "Sam D", photo: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=", seen: "seen-sam", status: "approved", until: "2099-08-31" }, { id: "d2", name: "Zed N", photo: null, seen: "seen-zed", status: "pending", until: null }] }];
const user = () => ({ id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", email: "boss@example.com", factors }), b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = aal => ({ access_token: `${b64({ alg: "HS256" })}.${b64({ sub: user().id, aal, exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`, token_type: "bearer", expires_in: 3600, refresh_token: "r" + n++, user: user() });
const api = (req, url, body) => {
  const p = url.pathname, rpc = p.replace("/rest/v1/rpc/", "");
  if (p === "/auth/v1/token") return body.password === "right one" ? [200, sign("aal1")] : [400, { error_code: "invalid_credentials", message: "x" }];
  if (p === "/auth/v1/user") return [200, user()];
  if (p === "/auth/v1/logout") return [204];
  if (p === "/auth/v1/factors") { const f = { id: "f" + n++, factor_type: "totp", status: "unverified" }; factors.push(f); return [200, { ...f, type: "totp", totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg'/>", secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP" } }]; }
  const f = p.match(/^\/auth\/v1\/factors\/(\w+)(\/\w+)?$/);
  if (f && req.method === "DELETE") { factors = factors.filter(x => x.id !== f[1]); return [200, { id: f[1] }]; }
  if (f && f[2] === "/challenge") return [200, { id: "c1", type: "totp", expires_at: 9e9 }];
  if (f) { if (body.code !== "654321") return [422, { error_code: "mfa_verification_failed", message: "x" }]; factors.find(x => x.id === f[1]).status = "verified"; state = state === "setup" ? "invite" : "ok"; return [200, sign("aal2")]; }
  if (rpc === "admin_state") return [200, state];
  if (rpc === "admin_join") { if (body.p_code !== "abc123") return [200, "wrong"]; state = "ok"; return [200, "ok"]; }
  if (state !== "ok") return [403, { code: "42501", message: "no" }];
  calls.push([rpc, body]);
  if (rpc === "admin_home") return [200, { help: 1, reviews: 1, shuttles: 1, expiring: 0, emails: 0, people: 128, people_week: 24, verified: 0, companies: 6, companies_week: 2, approved: 1, rides: 143, seats: 391 }];
  if (rpc === "admin_people") { const got = people.filter(x => (!body.p_only || (body.p_only === "help" ? x.help_asked_at : body.p_only === "review" ? x.review_asked_at : x.status === body.p_only)) && (x.email + x.name).toLowerCase().includes(body.p_find.toLowerCase())); return [200, body.p_find === "many" ? [] : got]; }
  if (rpc === "admin_shuttles") return [200, shuttles];
  if (rpc === "admin_rides") return [200, [{ event: "Soweto Derby", seats: 46, asks: 15, places: [{ place: "Soweto", seats: 30 }, { place: "Midrand", seats: 16 }] }]];
  if (rpc === "admin_stats") { const len = few ? 3 : 60, days = Array.from({ length: len }, (_, i) => ({ d: ago(len - 1 - i).slice(0, 10), people: few ? +!i : 1 + (i * 7 % 5) + (i > 40), shuttles: +(i % 11 === 0), seats: few ? 0 : 3 + (i * 5 % 9) })); return [200, { before: { people: 0, shuttles: 0, seats: 0 }, days, steps: [["Confirmed their email", 190], ["Gave their ID number", 141], ["Asked for a ride", 98], ["Asked and verified", 0]].map(([step, n]) => ({ step, n: few ? 1 : n })) }]; }
  if (rpc === "admin_history") return [200, did.map((d, i) => ({ id: i, act: d.p_act, about: "thandi@example.com", note: d.p_note, admin_email: "boss@example.com", at: ago(0) }))];
  if (rpc === "admin_do") { if (refuse) return [400, { code: "P0001", message: refuse }]; did.unshift(body); if (body.p_act === "verify") Object.assign(people[0], { status: "live", help_asked_at: null }); return [200, "done"]; }
  return [404, {}];
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (/^\/(auth|rest)\//.test(url.pathname)) { let b = ""; req.on("data", d => b += d); return req.on("end", () => { const [code, out] = api(req, url, b && JSON.parse(b)); res.writeHead(code, { "content-type": "application/json" }).end(out && JSON.stringify(out)); }); }
  if (url.pathname === "/assets/config.js") return res.end('window.SHUTTLR={database:{url:location.origin,key:"sb_publishable_test"}}');
  const file = path.join(root, url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader("content-type", types[path.extname(file)] || "text/plain"); res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = `http://localhost:${server.address().port}/admin/`, browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1 }), errors = []; page.setDefaultTimeout(5000); page.on("pageerror", e => errors.push(e.message));
    const see = t => page.locator("body").getByText(t).filter({ visible: true }).first().waitFor().catch(() => { throw new Error("Not on screen: " + t); }), press = name => page.getByRole("button", { name, exact: true }).first().click(), tab = name => page.locator("#tabs").getByText(name).click();
    const shot = async (name, full = true) => { assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " is too wide"); if (shots) await page.screenshot({ path: `${shots}/a-${name}.png`, fullPage: full }); };
    const signIn = async pass => { await page.fill("#email", "boss@example.com"); await page.fill("#password", pass); await press("Sign in"); };
    await page.goto(site); await see("Password"); assert(!(await page.isVisible("#tabs"))); await signIn("wrong one"); await see("That email or password is wrong."); await signIn("right one"); await see("can't open the admin page"); assert.equal(calls.length, 0);
    // It installs as its own app, called Shuttlr Admin
    { const cdp = await page.context().newCDPSession(page), m = await cdp.send("Page.getAppManifest"), a = JSON.parse(m.data); assert.deepEqual(m.errors, []); assert.equal(a.name, "Shuttlr Admin"); const ride = JSON.parse(fs.readFileSync(path.join(root, "app/manifest.webmanifest"))); assert.notEqual(a.id, ride.id); assert(!a.start_url.startsWith(ride.scope) && !ride.start_url.startsWith(a.scope), "each app must keep to its own pages, or the phone opens the wrong one"); assert.deepEqual((await cdp.send("Page.getInstallabilityErrors")).installabilityErrors.filter(e => e.errorId !== "in-incognito"), []); assert(!(await page.isVisible("#install")) && !(await page.isVisible("#ios"))); }
    await page.evaluate(() => { const e = new Event("beforeinstallprompt", { cancelable: true }); e.prompt = () => { window.asked = true; }; e.userChoice = Promise.resolve(); dispatchEvent(e); }); await press("Install"); await page.waitForFunction(() => window.asked && document.getElementById("install").hidden);
    // First time: set up the app. After that, only its code.
    state = "setup"; await page.reload(); await see("Set up your authenticator app"); await page.reload(); await see("Set up your authenticator app"); assert.equal(factors.length, 1); assert.match(await page.getAttribute("#link", "href"), /^otpauth:/); await shot("setup");
    await page.fill("#digits", "111111"); await press("Continue"); await see("didn't match"); await page.fill("#digits", "654 321"); await press("Continue"); await see("Your invitation code"); assert.equal(await page.getAttribute("#link", "href") || await page.textContent("#key"), ""); await page.fill("#invited", "nope"); await press("Continue"); await see("That isn't the code."); await page.fill("#invited", "abc123"); await press("Continue"); await see("Passengers waiting for a verification check"); await see("391 seats"); await shot("home");
    await page.getByText("waiting for a verification check").click(); await see("Same ID number: other@example.com (not verified)"); assert.equal(await page.locator(".card").count(), 1); assert.equal(await page.inputValue("select"), "help"); await shot("people");
    // Nothing changes without a note and a yes
    await press("Mark as verified"); await see("Only do this once"); await page.click("#ask-yes"); await see("Type the 13 numbers"); await page.fill("#number", "9001015009087"); await page.click("#ask-yes"); await see("Write a short note first."); assert.equal(did.length, 0); await press("Cancel"); await press("Mark as verified"); assert.equal(await page.inputValue("#note") + await page.inputValue("#number"), ""); await page.fill("#number", "900101 5009 087"); await page.fill("#note", "Video call, ID in hand"); await shot("verify", false);
    refuse = "Another verified account already has this ID number."; await page.click("#ask-yes"); await see("Another verified account"); refuse = ""; await page.click("#ask-yes"); await see("Nothing here."); assert.deepEqual(did[0], { p_act: "verify", p_id: "p1", p_note: "Video call, ID in hand", p_until: null, p_id_number: "9001015009087" });
    await page.selectOption("select", ""); await see("Lerato Mokoena"); await see("Sipho <b>Dlamini</b>"); await see("Sign-up not finished"); await page.fill("[type=search]", "sipho"); await page.waitForFunction(() => document.querySelectorAll(".card").length === 1); await press("Let them back in"); await page.fill("#note", "Typed it wrong"); await page.click("#ask-yes"); await page.waitForFunction(() => !document.getElementById("ask").open); assert.equal(did[0].p_act, "let_back");
    await tab("Shuttles"); await see("Thandi's Shuttles"); await see("Documents ran out"); await see("Documents valid until 31 Aug 2099"); await page.getByAltText("Picture of Sam D").waitFor(); await see("No picture yet, so they can't be approved."); assert.equal(await page.getByRole("button", { name: "Approve", exact: true }).count(), 1); await shot("shuttles");
    await press("Approve"); await page.click("#ask-yes"); await see("Choose a date."); await page.fill("#until", "2099-01-31"); await page.click("#ask-yes"); await page.waitForFunction(() => !document.getElementById("ask").open); assert.deepEqual(did[0], { p_act: "vehicle_approve", p_id: "v1", p_note: null, p_until: "2099-01-31", p_seen: "AB12CDGP|Toyota Quantum|14" });
    // Forecasts: steady days give a steady answer, uneven ones a wider range, and too little gives none
    { const { forecast } = (() => { const m = { exports: {} }; new Function("window", "module", fs.readFileSync(path.join(root, "admin/analytics.js"), "utf8"))({}, m); return m.exports; })(), flat = forecast(Array(28).fill(2), 30).at(-1); assert.deepEqual(flat, { mid: 60, low: 60, high: 60 }); const wild = forecast(Array.from({ length: 28 }, (_, i) => i % 2 * 4), 30).at(-1); assert.equal(wild.mid, 60); assert(wild.low < 45 && wild.high > 75); assert.equal(forecast(Array(13).fill(9), 30), null); assert.equal(forecast(Array(28).fill(0.5), 30), null); assert.equal(forecast([...Array(50).fill(100), ...Array(28).fill(1)], 10).at(-1).mid, 10, "only the last 4 weeks"); }
    await tab("Analytics"); await see("Passengers so far"); await see("If the last 4 weeks carry on"); assert.equal(await page.locator(".plot svg").count(), 2); await see("Fill in a price"); await page.fill("#price", "200"); await page.fill("#share", "50"); await page.fill("#size", "14"); await see("Shuttles needed"); assert.deepEqual(await page.locator("table").last().locator("td").allTextContents().then(t => t.map(x => x.replace(/\s/g, " "))), ["Soweto Derby", "46", "2", "R4 600", "R460"]);
    await page.locator(".plot svg").first().focus(); await page.keyboard.press("ArrowRight"); await see(", forecast"); await page.locator(".plot svg").first().blur(); await shot("analytics"); await press("Seats asked for"); await see("New seats each week"); await press("30 days");
    await page.setViewportSize({ width: 1366, height: 800 }); await page.reload(); await see("Passengers so far"); assert.equal(await page.inputValue("#price"), "200"); await shot("desk-analytics"); await tab("Shuttles"); await see("Thandi's Shuttles"); await shot("desk-shuttles"); await tab("To do"); await see("391 seats"); await shot("desk-home"); await page.setViewportSize({ width: 390, height: 844 });
    few = true; await tab("Analytics"); await see("Not enough yet for a forecast"); await shot("few"); few = false;
    await tab("Rides"); await see("30 from Soweto"); await shot("rides"); await tab("History"); await see("Approved vehicle"); await see("Video call, ID in hand"); await shot("history");
    // Twelve hours later it asks for the code again
    state = "code"; await tab("To do"); await see("Code from your app"); assert(!(await page.isVisible("#setup")) && !(await page.isVisible("#view"))); await page.fill("#digits", "654321"); await press("Continue"); await see("391 seats");
    await press("Sign out"); await see("Password"); assert(!(await page.locator("#view").textContent()).includes("391")); assert.deepEqual(errors, []); console.log("All admin page checks passed");
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
