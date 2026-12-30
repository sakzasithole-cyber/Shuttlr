// Goes through the shuttle account pages with a stand-in for Supabase. The rules about who can see what
// are checked separately, on the database itself, by supabase/tests/accounts.sql.
// Run: node tests/account.test.js   (needs Playwright with Chromium; SHOTS=folder saves pictures)
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, ".."), shots = process.env.SHOTS;
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const db = { companies: [], vehicles: [], drivers: [] }, codes = []; let factors = [], phoneOf = null, sent = null, smsDone = false, smsDown = false, smsCodes = true, down = false, n = 0;
const user = () => ({ id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", email: "thandi@example.com", factors });
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const session = aal => ({ access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user().id, aal, amr: [], exp: Math.floor(Date.now() / 1000) + 3600, session_id: "s" })}.c2ln`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r" + n++, user: user() });

const api = (req, url, body) => {
  if (down) return [500, { message: "down" }];
  const p = url.pathname, token = (req.headers.authorization || "").split(".")[1];
  const aal = token && JSON.parse(Buffer.from(token, "base64url")).aal;
  if (p === "/auth/v1/otp") { codes.push(body.email); return [200, {}]; }
  if (p === "/auth/v1/verify") return body.token === "123456" ? [200, session("aal1")] : [403, { error_code: "otp_expired", message: "Token has expired or is invalid" }];
  if (p === "/auth/v1/user") return [200, user()];
  if (p === "/auth/v1/logout") { smsDone = false; sent = null; return [204]; }
  if (p === "/auth/v1/factors") { const f = { id: "f" + n++, factor_type: "totp", status: "unverified", friendly_name: body.friendly_name }; factors.push(f); return [200, { ...f, type: "totp", totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'><path d='M0 0h1v1H0z'/></svg>", secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", uri: "otpauth://totp/Shuttlr:thandi@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Shuttlr" } }]; }
  const f = p.match(/^\/auth\/v1\/factors\/(\w+)(\/\w+)?$/);
  if (f && req.method === "DELETE") { factors = factors.filter(x => x.id !== f[1]); return [200, { id: f[1] }]; }
  if (f && f[2] === "/challenge") return [200, { id: "c1", type: "totp", expires_at: 9e9 }];
  if (f && f[2] === "/verify") { if (body.code !== "654321") return [422, { error_code: "mfa_verification_failed", message: "Invalid TOTP code entered" }]; factors.find(x => x.id === f[1]).status = "verified"; return [200, session("aal2")]; }
  if (p === "/functions/v1/phone-code") {
    if (body.code) { if (body.code !== "777777" || !sent) return [200, { state: "wrong" }]; phoneOf = sent; smsDone = true; return [200, { state: "done" }]; }
    if (smsDone) return [200, { state: "done" }];
    const to = phoneOf || body.phone;
    if (!to) return [200, sent ? { state: "wait", ends: sent.slice(-3) } : { state: "phone" }];
    if (smsDown) return [200, { state: "unsent" }];
    sent = to; return [200, { state: "send", ends: to.slice(-3) }];
  }
  const t = p.match(/^\/rest\/v1\/(\w+)$/);
  if (t && aal === "aal1" && !smsDone && req.method === "GET") return [200, []];
  if (!t || (aal !== "aal2" && !smsDone)) return [401, { code: "42501", message: "not allowed: " + p }];
  const rows = db[t[1]], id = (url.searchParams.get("id") || "").replace("eq.", ""), one = /vnd.pgrst.object/.test(req.headers.accept);
  let out = rows;
  if (req.method === "POST") {
    if (body.plate) body.plate = body.plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (rows.some(r => body.plate && r.plate === body.plate)) return [409, { code: "23505", message: "duplicate key" }];
    rows.push(out = { id: "row" + n++, status: "pending", checked_until: null, ...body }); out = [out];
  }
  if (req.method === "PATCH") { out = rows.filter(r => r.id === id); out.forEach(r => Object.assign(r, body)); }
  if (req.method === "DELETE") { db[t[1]] = rows.filter(r => r.id !== id); return [204]; }
  return [200, one ? out[0] : out];
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (/^\/(auth|rest|functions)\//.test(url.pathname)) {
    let b = ""; req.on("data", d => b += d);
    return req.on("end", () => { const [code, out] = api(req, url, b && JSON.parse(b)); res.writeHead(code, { "content-type": "application/json" }).end(out && JSON.stringify(out)); });
  }
  if (url.pathname === "/assets/config.js") return res.end(`window.SHUTTLR={database:{url:location.origin,key:"sb_publishable_test"},smsCodes:${smsCodes},contactEmail:"info@shuttlr.co.za",social:{}}`);
  const file = path.join(root, url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader("content-type", types[path.extname(file)] || "text/plain"); res.end(fs.readFileSync(file));
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = "http://localhost:" + server.address().port, browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1 }), errors = [];
    page.setDefaultTimeout(6000); page.on("pageerror", e => errors.push(e.message));
    const see = t => page.getByText(t).first().waitFor({ timeout: 5000 }).catch(() => { throw new Error("Not on screen: " + t); });
    const press = name => page.getByRole("button", { name, exact: true }).click();
    const shot = async name => {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " is too wide");
      assert.equal(await page.evaluate(() => ["loading", "email-step", "code-step", "choose-step", "sms-step", "lock-step", "second-step", "company-step", "home"].filter(id => document.getElementById(id).checkVisibility()).length), 1, name + " shows more than one step");
      if (shots) await page.addStyleTag({ content: '.top nav { position: static !important; display: none !important; } body { padding: 0 !important; } footer { display: none; }' });
      if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
    };
    await page.goto(base + "/");
    await page.evaluate(() => sessionStorage.setItem("shuttlr-company", JSON.stringify({ company: "Thandi's Shuttles", name: "Thandi M", mobile: "+27821234567", from: "Soweto, Johannesburg", email: "thandi@example.com" })));
    await page.goto(base + "/operators/account/"); await see("Sign in or sign up");
    assert.equal(await page.inputValue("#email"), "thandi@example.com");
    await page.fill("#email", "nope"); await press("Email me a code"); await see("Check the email address"); assert.equal(codes.length, 0);
    await page.fill("#email", "Thandi@Example.com"); await shot("1-email");
    await press("Email me a code"); await see("Enter your code"); assert.deepEqual(codes, ["thandi@example.com"]); await shot("2-code");
    await page.fill("#code", "999999"); await press("Sign in"); await see("wrong or has run out");
    await page.fill("#code", "123 456"); await press("Sign in"); await see("Lock your account"); await shot("3-choose");
    await press("Use an authenticator app"); await see("Lock your account with an app"); assert.match(await page.getAttribute("#lock-link", "href"), /^otpauth:/); await shot("3b-app");
    await page.reload(); await see("Lock your account"); await press("Use an authenticator app"); await see("Lock your account with an app"); assert.equal(factors.length, 1, "one left after starting again");
    await page.fill("#lock-code", "000000"); await press("Lock my account"); await see("didn't match");
    await page.fill("#lock-code", "654321"); await press("Lock my account"); await see("Next you'll add your vehicles");
    assert.equal(await page.inputValue("#company"), "Thandi's Shuttles"); assert.equal(await page.inputValue("#area"), "Soweto, Johannesburg"); await shot("4-company");
    await press("Save"); await see("No vehicles yet."); assert.equal(db.companies[0].mobile, "+27821234567");

    await press("Add a vehicle"); await page.fill("#plate", "ab 12-cd gp"); await page.fill("#make", "Toyota <b>Quantum</b>"); await page.fill("#seats", "0");
    await press("Add vehicle"); await see("Enter a whole number from 1 to 80."); await page.fill("#seats", "14"); await press("Add vehicle"); await see("AB12CDGP"); await see("Toyota <b>Quantum</b>, 14 seats");
    await press("Add a vehicle"); await page.fill("#plate", "AB12CDGP"); await page.fill("#make", "x"); await page.fill("#seats", "4"); await press("Add vehicle"); await see("already added"); await page.click("#vehicles [data-close]");
    for (const d of ["Sipho D", "Lerato K"]) { await press("Add a driver"); await page.fill("#driver", d); await press("Add driver"); await see(d); }
    db.companies[0].status = "approved"; db.vehicles[0].make = "Toyota Quantum"; Object.assign(db.vehicles[0], { status: "approved", checked_until: "2099-08-31" });
    db.vehicles.push({ ...db.vehicles[0], id: "v2", plate: "FJ88TKGP", make: "Mercedes Sprinter", seats: 22, checked_until: "2020-01-31" });
    await page.reload(); await see("Your company is approved."); await see("Approved until 31 August 2099"); await see("Documents ran out on 31 January 2020"); await see("Waiting for our safety check"); await shot("5-home");
    await press("Remove Lerato K"); await press("Keep"); await press("Remove Lerato K"); await press("Yes, remove Lerato K"); await page.getByText("Lerato K").waitFor({ state: "detached" }); assert.equal(db.drivers.length, 1);
    await press("Change company details"); await see("need to check it again"); await page.fill("#mobile", "083 111 1111"); await press("Save"); await see("+27831111111");
    down = true; await press("Remove Sipho D"); await press("Yes, remove Sipho D"); await see("That didn't work"); await see("Sipho D"); down = false;
    await page.setViewportSize({ width: 1280, height: 900 }); await shot("6-computer"); await page.setViewportSize({ width: 390, height: 844 });

    await press("Sign out"); await see("Sign in or sign up"); assert(!(await page.content()).includes("Sipho D"), "nothing left on the page after signing out");
    await page.fill("#email", "thandi@example.com"); await press("Email me a code"); await page.fill("#code", "123456"); await press("Sign in"); await see("One more code"); assert.equal(factors.length, 1); await shot("7-second");
    assert(await page.getByRole("link", { name: "info@shuttlr.co.za" }).first().isVisible());
    await page.fill("#second-code", "654321"); await press("Continue"); await see("Your company is approved.");
    down = true; await page.reload(); await see("We couldn't get your account"); down = false; await press("Try again"); await see("Your company is approved.");

    // The same again for someone who picks SMS
    await press("Sign out"); await see("Sign in or sign up"); factors = []; db.companies = []; db.vehicles = []; db.drivers = [];
    const signIn = async () => { await page.fill("#email", "thandi@example.com"); await press("Email me a code"); await page.fill("#code", "123456"); await press("Sign in"); };
    await signIn(); await see("Lock your account"); await page.fill("#phone", "+44 7700 900000"); await press("SMS me a code"); await see("only work with South African");
    smsDown = true; await page.fill("#phone", "082 123 4567"); await press("SMS me a code"); await see("couldn't send the SMS"); smsDown = false;
    await press("SMS me a code"); await see("phone ending in"); assert.equal(sent, "+27821234567"); await see("Change how I get it"); await shot("3c-sms");
    await page.reload(); await see("phone ending in"); await see("567");
    await page.fill("#sms-code", "111111"); await press("Continue"); await see("wrong or has run out"); await page.fill("#sms-code", "777777"); await press("Continue"); await see("Next you'll add your vehicles");
    await page.reload(); await see("Next you'll add your vehicles");
    await page.fill("#company", "T"); await page.fill("#contact", "T"); await page.fill("#mobile", "0821234567"); await page.fill("#area", "T"); await press("Save"); await see("No vehicles yet.");
    await press("Sign out"); await signIn(); await see("phone ending in"); assert(!(await page.isVisible("#sms-other")), "a proven number can't be swapped"); await see("New number?");
    await press("Send a new code"); await see("sent a new code"); await page.fill("#sms-code", "777777"); await press("Continue"); await see("No vehicles yet.");

    // With SMS switched off, new accounts go straight to the app, and someone already using SMS still can
    smsCodes = false; await page.reload(); await see("No vehicles yet."); await press("Sign out"); await signIn(); await see("phone ending in");
    await press("Sign out"); phoneOf = null; await signIn(); await see("Lock your account with an app"); assert(!(await page.isVisible("#use-sms")), "no SMS offered"); await shot("3d-app-only");
    await page.fill("#lock-code", "654321"); await press("Lock my account"); await see("No vehicles yet.");
    assert.deepEqual(errors, []);
    console.log("All account page checks passed");
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
