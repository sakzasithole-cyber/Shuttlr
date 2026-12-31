// Goes through the passenger and shuttle account pages with a stand-in for Supabase. The rules about who can see what
// are checked separately, on the database itself, by supabase/tests/accounts.sql.
// Run: node tests/account.test.js   (needs Playwright with Chromium; SHOTS=folder saves pictures)
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, ".."), shots = process.env.SHOTS;
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let signUps = true;
const db = { companies: [], vehicles: [], drivers: [], profiles: [], ride_requests: [] }, codes = []; const welcomes = [], saves = []; let newApp = false; let login = "thandi@example.com", spare = null, adding = null, asked = 0, idTrouble = ""; let mail = "unsent", emailDone = false, tickets = 0, ticketOk = true, pass = null, confirmed = false, reset = false, others = 0, factors = [], phoneOf = null, sent = null, smsDone = false, smsDown = false, smsCodes = true, down = false, n = 0;
const user = () => ({ id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", email: login, factors });
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const session = (aal, how = "otp") => ({ access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user().id, aal, amr: [{ method: how, timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, session_id: "s" })}.c2ln`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r" + n++, user: user() });

const api = (req, url, body) => {
  if (down) return [500, { message: "down" }];
  const p = url.pathname, token = (req.headers.authorization || "").split(".")[1];
  const claims = token && token !== "" ? JSON.parse(Buffer.from(token, "base64url")) : {}, aal = claims.aal, how = claims.amr?.[0].method, second = (aal === "aal2" && !newApp) || smsDone || (emailDone && how === "otp");
  if (p === "/auth/v1/signup") { codes.push(body.email); if (pass === null) pass = body.password; return [200, user()]; }
  if (p === "/auth/v1/otp") { assert.equal(body.create_user, false); codes.push(body.email); return [200, {}]; }
  if (p === "/rest/v1/rpc/start_email_step") return [200, ["password", "totp"].includes(how) || aal === "aal2" ? "ticket" + ++tickets : null];
  if (p === "/rest/v1/rpc/finish_email_step") { const ok = ticketOk && how === "otp" && body.ticket === "ticket" + tickets; if (ok) { emailDone = true; newApp = false; } return [200, ok]; }
  if (p === "/rest/v1/rpc/two_steps_done") return [200, second];
  if (p === "/rest/v1/rpc/save_details") {
    saves.push(body); const old = db.profiles[0];
    if (!body.p_id && !old?.has_id) return [400, { code: "P0001", message: "Please fill in your ID number." }];
    if (idTrouble) return [400, { code: "P0001", message: idTrouble }];
    db.profiles[0] = { id: "p", status: "unverified", ...old, name: body.p_name, surname: body.p_surname, mobile: body.p_mobile, has_id: true }; return [200, db.profiles[0]];
  }
  if (p === "/rest/v1/rpc/ask_for_help") { asked++; db.profiles[0][db.profiles[0].status === "blocked" ? "review_asked_at" : "help_asked_at"] = new Date().toISOString(); return [200, db.profiles[0]]; }
  if (p === "/auth/v1/resend") { codes.push(body.email); return [200, {}]; }
  if (p === "/auth/v1/recover") { codes.push(body.email); reset = true; return [200, {}]; }
  if (p === "/auth/v1/verify") {
    if (body.token !== "123456" || body.type !== (reset ? "recovery" : "email")) return [403, { error_code: "otp_expired", message: "Token has expired or is invalid" }];
    confirmed = true; reset = false; return [200, session("aal1")];
  }
  if (p === "/auth/v1/token") return body.password !== pass ? [400, { error_code: "invalid_credentials", message: "Invalid login credentials" }] : confirmed ? [200, session("aal1", "password")] : [400, { error_code: "email_not_confirmed", message: "Email not confirmed" }];
  if (p === "/auth/v1/user" && req.method === "PUT") {
    if (factors.some(f => f.status === "verified") && aal !== "aal2") return [401, { error_code: "insufficient_aal", message: "AAL2 required" }];
    if (body.password === pass) return [422, { error_code: "same_password", message: "same" }];
    pass = body.password; return [200, user()];
  }
  if (p === "/auth/v1/user") return [200, user()];
  if (p === "/auth/v1/logout" && url.searchParams.get("scope") === "others") { others++; return [204]; }
  if (p === "/auth/v1/logout") { if (how === "password" && emailDone) return [204]; /* the side check signing out */ smsDone = emailDone = false; sent = null; return [204]; }
  if (p === "/auth/v1/factors") { const f = { id: "f" + n++, factor_type: "totp", status: "unverified", friendly_name: body.friendly_name }; factors.push(f); return [200, { ...f, type: "totp", totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'><path d='M0 0h1v1H0z'/></svg>", secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", uri: "otpauth://totp/Shuttlr:thandi@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Shuttlr" } }]; }
  const f = p.match(/^\/auth\/v1\/factors\/(\w+)(\/\w+)?$/);
  if (f && req.method === "DELETE") { factors = factors.filter(x => x.id !== f[1]); return [200, { id: f[1] }]; }
  if (f && f[2] === "/challenge") return [200, { id: "c1", type: "totp", expires_at: 9e9 }];
  if (f && f[2] === "/verify") { if (body.code !== "654321") return [422, { error_code: "mfa_verification_failed", message: "Invalid TOTP code entered" }]; factors.find(x => x.id === f[1]).status = "verified"; return [200, session("aal2")]; }
  if (p === "/functions/v1/welcome") { welcomes.push(body.kind); return [200, { state: mail }]; }
  if (p === "/rest/v1/rpc/recovery_email") return [200, spare && spare[0] + "•••" + spare.slice(spare.indexOf("@"))];
  if (p === "/functions/v1/recovery") {
    const app = factors.some(f => f.status === "verified"), say = (state, more) => [200, { state, ...more }];
    if (body.act === "add") { if (body.password !== pass) return say("password"); if (body.email === login) return say("same"); adding = body.email; return say("sent"); }
    if (body.act === "added") { if (body.code !== "888888") return say("wrong"); spare = adding; return say("done"); }
    if (body.act === "start") return say("sent", { ticket: "t1" });
    if (body.act === "remove-app") { if (body.password !== pass) return say("password"); factors = []; return say("done"); }
    if (body.ticket !== "t1") return say("wrong");
    if (!spare || body.email !== login || body.code !== "888888") return say("wrong");
    if (body.act === "check") return say("ok", { app });
    if (app && body.password !== pass) return say("password");
    pass = body.password; login = spare; spare = null; return say("done", { email: login });
  }
  if (p === "/functions/v1/phone-code") {
    if (body.code) { if (body.code !== "777777" || !sent) return [200, { state: "wrong" }]; phoneOf = sent; smsDone = true; return [200, { state: "done" }]; }
    if (smsDone) return [200, { state: "done" }];
    const to = phoneOf || body.phone;
    if (!to) return [200, sent ? { state: "wait", ends: sent.slice(-3) } : { state: "phone" }];
    if (smsDown) return [200, { state: "unsent" }];
    sent = to; return [200, { state: "send", ends: to.slice(-3) }];
  }
  const t = p.match(/^\/rest\/v1\/(\w+)$/);
  if (t && !/profiles|ride_requests/.test(t[1]) && !second && req.method === "GET") return [200, []];
  if (!t || (!/profiles|ride_requests/.test(t[1]) && !second)) return [401, { code: "42501", message: "not allowed: " + p }];
  const rows = db[t[1]], id = (url.searchParams.get("id") || "").replace("eq.", ""), one = /vnd.pgrst.object/.test(req.headers.accept);
  let out = rows;
  if (req.method === "POST" && Array.isArray(body)) { rows.push(...body.map(r => ({ id: "row" + n++, ...r }))); return [201]; }
  if (t[1] === "ride_requests") out = [...rows].reverse();
  if (req.method === "POST") {
    if (body.plate) body.plate = body.plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (rows.some(r => body.plate && r.plate === body.plate)) return [409, { code: "23505", message: "duplicate key" }];
    rows.push(out = { id: "row" + n++, status: "pending", checked_until: null, ...(t[1] === "drivers" && { photo: null }), ...body }); out = [out];
  }
  if (req.method === "PATCH") { out = t[1] === "profiles" ? rows : rows.filter(r => r.id === id); out.forEach(r => Object.assign(r, body)); }
  if (req.method === "DELETE") { db[t[1]] = rows.filter(r => r.id !== id); return [204]; }
  return [200, one ? out[0] : out];
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (/^\/(auth|rest|functions)\//.test(url.pathname)) {
    let b = ""; req.on("data", d => b += d);
    return req.on("end", () => { const [code, out] = api(req, url, b && JSON.parse(b)); res.writeHead(code, { "content-type": "application/json" }).end(out && JSON.stringify(out)); });
  }
  if (url.pathname === "/assets/config.js") return res.end(`window.SHUTTLR={database:{url:location.origin,key:"sb_publishable_test"},smsCodes:${smsCodes},signUps:${signUps},tryCode:"724af4f1b65b6ebefbbb8a1fdc7a7a7eb21721523ab50682a30dd1e151c3acc8",contactEmail:"info@shuttlr.co.za",social:{}}`);
  const file = path.join(root, url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader("content-type", types[path.extname(file)] || "text/plain"); res.end(fs.readFileSync(file));
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = "http://localhost:" + server.address().port, browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1 }), errors = [];
    // A drawn face instead of a camera. window.camera can be set to an error name.
    await page.addInitScript(() => {
      window.lenses = []; window.tracks = [];
      Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async ({ video, audio }) => {
        if (audio) throw new Error("no sound wanted"); lenses.push(video.facingMode); if (window.camera) throw new DOMException("no", window.camera);
        const c = Object.assign(document.createElement("canvas"), { width: 640, height: 480 }), g = c.getContext("2d"), dot = (x, y, a, b, f) => { g.fillStyle = f; g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fill(); };
        const draw = () => { g.fillStyle = "#9cc4d8"; g.fillRect(0, 0, 640, 480); dot(320, 500, 170, 130, "#d9442b"); g.fillStyle = "#7a4a2d"; g.fillRect(280, 300, 80, 90); dot(320, 165, 112, 100, "#17191c"); dot(320, 220, 95, 120, "#8d5836"); dot(283, 210, 11, 11, "#17191c"); dot(357, 210, 11, 11, "#17191c"); g.lineWidth = 7; g.strokeStyle = "#fff"; g.beginPath(); g.arc(320, 245, 42, .4, 2.75); g.stroke(); };
        draw(); setInterval(draw, 50); const s = c.captureStream(20); tracks.push(...s.getTracks()); return s;
      } } });
    });
    const snap = async () => { await page.locator(".camera .btn:enabled").waitFor(); await press("Take picture"); await see("Take it again"); };
    page.setDefaultTimeout(6000); page.on("pageerror", e => errors.push(e.message));
    const see = t => page.getByText(t).first().waitFor({ timeout: 5000 }).catch(() => { throw new Error("Not on screen: " + t); });
    const press = name => page.getByRole("button", { name, exact: true }).click();
    const shot = async name => {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " is too wide");
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("[data-step]")].filter(x => x.checkVisibility()).length), 1, name + " shows more than one step");
      if (shots) await page.addStyleTag({ content: '.top nav { position: static !important; display: none !important; } body { padding: 0 !important; } footer { display: none; }' });
      if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
    };
    await page.goto(base + "/");
    await page.evaluate(() => sessionStorage.setItem("shuttlr-signup", JSON.stringify({ type: "operator", company: "Thandi's Shuttles", name: "Thandi M", mobile: "+27821234567", from: "Soweto, Johannesburg", email: "thandi@example.com" })));
    await page.goto(base + "/operators/account/"); await see("For shuttle companies");
    assert.equal(await page.inputValue("#up-email"), "thandi@example.com"); await press("Create account"); await see("Please fill this in.");
    await page.fill("#up-password", "short"); await press("Create account"); await see("Use at least 8 characters."); assert.equal(codes.length, 0);
    pass = "someone-elses-try"; await page.fill("#up-password", "minibus taxi 9"); await press("Create account"); await see("Please fill this in."); await page.fill("#up-confirm", "minibus taxi 8"); await press("Create account"); await see("The passwords don't match."); assert.equal(codes.length, 0); assert(!(await page.locator("#up-id").count())); await page.fill("#up-confirm", "minibus taxi 9"); await press("Show passwords"); assert.equal(await page.getAttribute("#up-confirm", "type"), "text"); await press("Hide passwords"); await shot("1-create");
    await page.locator("#up-step").getByRole("button", { name: "Create account" }).click(); await see("Check your email"); assert.deepEqual(codes, ["thandi@example.com"]); await shot("2-code");
    await page.fill("#code", "999999"); await press("Continue"); await see("wrong or has run out");
    await page.fill("#code", "123 456"); await press("Continue"); await see("Next you'll add your vehicles"); assert.equal(pass, "minibus taxi 9", "the password is this person's"); assert.equal(codes.length, 1, "no second email straight after joining");
    assert.equal(await page.inputValue("#company"), "Thandi's Shuttles"); assert.equal(await page.inputValue("#area"), "Soweto, Johannesburg"); await shot("4-company");
    await press("Save"); await see("No vehicles yet."); assert.equal(db.companies[0].mobile, "+27821234567");

    await press("Add a vehicle"); await page.fill("#plate", "ab 12-cd gp"); await page.fill("#make", "Toyota <b>Quantum</b>"); await page.fill("#seats", "0");
    await press("Add vehicle"); await see("Enter a whole number from 1 to 80."); await page.fill("#seats", "14"); await press("Add vehicle"); await see("AB12CDGP"); await see("Toyota <b>Quantum</b>, 14 seats");
    await press("Add a vehicle"); await page.fill("#plate", "AB12CDGP"); await page.fill("#make", "x"); await page.fill("#seats", "4"); await press("Add vehicle"); await see("already added"); await page.click("#vehicles [data-close]");
    for (const d of ["Sipho D", "Lerato K"]) { await press("Add a driver"); await page.fill("#driver", d); await press("Add driver"); await see(d); }
    // The driver's picture, taken by the company
    await see("Take their picture so we can check them"); await press("Take Sipho D's picture"); assert.equal(await page.evaluate(() => lenses.at(-1)), "environment"); await page.locator(".camera .btn:enabled").waitFor();
    await press("Switch camera"); await page.locator(".camera .btn:enabled").waitFor(); assert.equal(await page.evaluate(() => lenses.at(-1)), "user"); await page.keyboard.press("Escape"); await page.locator(".camera").waitFor({ state: "detached" });
    assert(await page.evaluate(() => tracks.length === 2 && tracks.every(t => t.readyState === "ended")), "the camera is off"); assert(!db.drivers[0].photo);
    await press("Take Sipho D's picture"); await snap(); await press("Use this one"); await page.getByAltText("Picture of Sipho D").waitFor(); assert.match(db.drivers[0].photo, /^\/9j\/[A-Za-z0-9+/]+={0,2}$/); assert(db.drivers[0].photo.length < 80000); assert(!db.drivers[1].photo); await see("Waiting for our safety check");
    db.companies[0].status = "approved"; db.vehicles[0].make = "Toyota Quantum"; Object.assign(db.vehicles[0], { status: "approved", checked_until: "2099-08-31" });
    db.vehicles.push({ ...db.vehicles[0], id: "v2", plate: "FJ88TKGP", make: "Mercedes Sprinter", seats: 22, checked_until: "2020-01-31" });
    await page.reload(); await see("Your company is approved."); await see("Approved until 31 August 2099"); await see("Documents ran out on 31 January 2020"); await see("Waiting for our safety check"); await shot("5-home");
    await press("Remove Lerato K"); await press("Keep"); await press("Remove Lerato K"); await press("Yes, remove Lerato K"); await page.getByText("Lerato K").waitFor({ state: "detached" }); assert.equal(db.drivers.length, 1);
    await press("Change company details"); await see("need to check it again"); await page.fill("#mobile", "083 111 1111"); await press("Save"); await see("+27831111111");
    assert(welcomes.length > 1 && welcomes.every(k => k === "shuttle"), "asks again until it's sent"); mail = "sent"; await page.reload(); await see("Your company is approved."); await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith("shuttlr-welcomed-shuttle")));
    { const had = welcomes.length; await page.reload(); await see("Your company is approved."); await page.waitForTimeout(300); assert.equal(welcomes.length, had, "sent once"); }
    down = true; await press("Remove Sipho D"); await press("Yes, remove Sipho D"); await see("That didn't work"); await see("Sipho D"); down = false;
    await page.setViewportSize({ width: 1280, height: 900 }); await shot("6-computer"); await page.setViewportSize({ width: 390, height: 844 });

    await press("Sign out"); await see("New to Shuttlr?"); assert(!(await page.content()).includes("Sipho D"), "nothing left on the page after signing out");
    const signIn = async () => { await page.fill("#email", "thandi@example.com"); await page.fill("#password", pass); await press("Sign in"); };
    await page.fill("#email", "Thandi@example.com"); await page.fill("#password", "wrong one"); await press("Sign in"); await see("email or password is wrong"); await shot("1-sign-in");
    // Signing in: they choose how to get the second code every time
    codes.length = 0; await signIn(); await see("How do you want your code?"); assert.equal(codes.length, 0, "nothing sent until they choose"); assert(!(await page.isVisible("#by-sms")) || smsCodes); await shot("3-choose");
    await press("Email me a code"); await see("We've sent a code to"); assert.deepEqual(codes, ["thandi@example.com"]); assert(!(await page.isVisible("#code-back"))); await shot("3a-email");
    await page.fill("#code", "999999"); await press("Continue"); await see("wrong or has run out"); await press("Send a new code"); await see("sent a new code"); assert.equal(codes.length, 2);
    ticketOk = false; await page.fill("#code", "123456"); await press("Continue"); await see("That took too long"); ticketOk = true;
    await press("Email me a code"); await see("sign in with your password first"); assert.equal(await page.inputValue("#email"), "thandi@example.com");
    await signIn(); await press("Email me a code"); await press("Get it another way"); await see("How do you want your code?"); await press("Email me a code"); await page.fill("#code", "123456"); await press("Continue"); await see("Your company is approved.");
    await page.reload(); await see("Your company is approved."); await press("Sign out");
    await signIn(); await press("Use an authenticator app"); await see("Set up your authenticator app"); assert.match(await page.getAttribute("#lock-link", "href"), /^otpauth:/); await shot("3b-app");
    await page.reload(); await see("How do you want your code?"); await press("Use an authenticator app"); await see("Set up your authenticator app"); assert.equal(factors.length, 1, "one left after starting again");
    await page.fill("#lock-code", "000000"); await press("Finish"); await see("didn't match"); newApp = true; await page.fill("#lock-code", "654321"); await press("Finish");
    // The account already has a company, so a new app counts only after the email step
    await see("because this app is new"); await see("We've sent a code to"); await page.fill("#code", "123456"); await press("Continue"); await see("Your company is approved."); assert.equal(newApp, false);
    // With the app set up, they still get the choice
    await press("Sign out"); await signIn(); await see("How do you want your code?"); await press("Use an authenticator app"); await see("One more code"); assert.equal(factors.length, 1); await shot("7-second");
    await press("Get it another way"); await press("Email me a code"); await page.fill("#code", "123456"); await press("Continue"); await see("Your company is approved."); await press("Sign out");
    await signIn(); await press("Use an authenticator app"); await page.fill("#second-code", "654321"); await press("Continue"); await see("Your company is approved.");
    // A recovery email: add it, then get in with it. With an app, their password is needed too.
    await press("Add a recovery email"); await page.fill("#recovery-email", login); await page.fill("#recovery-password", "nope nope"); await press("Send the code"); await see("That password is wrong."); await page.fill("#recovery-password", pass); await press("Send the code"); await see("That's the email you sign in with.");
    await page.fill("#recovery-email", "spare@example.com"); await shot("10-add"); await press("Send the code"); await see("We've sent a code to spare@example.com"); await press("Back to my account"); await see("If you get locked out"); await press("Add a recovery email"); await page.fill("#recovery-email", "spare@example.com"); await page.fill("#recovery-password", pass); await press("Send the code");
    await page.fill("#code", "111111"); await press("Continue"); await see("That code is wrong"); await page.fill("#code", "888888"); await press("Continue"); await see("Your recovery email is s•••@example.com."); await shot("10-home");
    await press("Sign out"); await signIn(); await see("How do you want your code?"); await press("Can't get into your email?"); await see("The email you used to sign in with"); assert.equal(await page.inputValue("#lost-email"), login); await shot("10-lost"); await press("Send the code"); await see("has a recovery email"); await page.fill("#code", "888888"); await press("Continue"); await see("Now your password");
    await page.fill("#prove-password", "nope nope"); await press("Continue"); await see("That password is wrong."); await page.fill("#prove-password", pass); await press("Continue"); await see("How do you want your code?"); assert.equal(login, "spare@example.com"); await see("spare@example.com");
    codes.length = 0; await press("Email me a code"); await see("We've sent a code to spare@example.com"); assert.deepEqual(codes, ["spare@example.com"]); await page.fill("#code", "123456"); await press("Continue"); await see("Your company is approved."); await see("Add a recovery email, so");
    // A lost app can be taken off, and a new one set up
    { const was = factors; await press("Remove the app"); await press("Keep it"); await press("Remove the app"); await press("Yes, remove it"); await see("That password is wrong."); assert.notEqual(factors.length, 0); await page.fill("#recovery .app-row input", pass); await press("Yes, remove it"); await see("Your app is removed."); assert.equal(factors.length, 0); factors = was; }
    login = "thandi@example.com"; await page.reload(); await see("Your company is approved.");
    // Forgot password. A shuttle needs its app before it can set a new one.
    await press("Sign out"); await press("Forgot password?"); await page.fill("#forgot-email", "thandi@example.com"); await shot("8-forgot"); await press("Email me a code"); await see("If there's an account for");
    await page.fill("#code", "123456"); await press("Continue"); await see("One more code"); assert(!(await page.isVisible("#second-step [data-other]")), "a new password needs the app"); await page.fill("#second-code", "654321"); await press("Continue"); await see("Choose a new password"); await shot("8-new");
    await page.fill("#new-password", "minibus taxi 9"); await page.fill("#new-confirm", "minibus taxi 9"); await press("Save password"); await see("your old password"); await page.fill("#new-password", "new wheels 2027"); await page.fill("#new-confirm", "new wheels 2027"); await press("Save password"); await see("Your company is approved.");
    assert.equal(pass, "new wheels 2027"); assert.equal(others, 1);
    down = true; await page.reload(); await see("We couldn't get your account"); down = false; await press("Try again"); await see("Your company is approved.");

    // Someone who picks SMS
    await press("Sign out"); await see("New to Shuttlr?"); factors = []; db.companies = []; db.vehicles = []; db.drivers = [];
    await signIn(); await see("How do you want your code?"); await page.fill("#phone", "+44 7700 900000"); await press("SMS me a code"); await see("only work with South African");
    smsDown = true; await page.fill("#phone", "082 123 4567"); await press("SMS me a code"); await see("couldn't send the SMS"); smsDown = false;
    await press("SMS me a code"); await see("phone ending in"); assert.equal(sent, "+27821234567"); await shot("3c-sms"); await press("Get it another way"); await see("How do you want your code?"); await press("SMS me a code");
    await page.fill("#sms-code", "111111"); await press("Continue"); await see("wrong or has run out"); await page.fill("#sms-code", "777777"); await press("Continue"); await see("Next you'll add your vehicles");
    await page.fill("#company", "T"); await page.fill("#contact", "T"); await page.fill("#mobile", "0821234567"); await page.fill("#area", "T"); await press("Save"); await see("No vehicles yet.");
    // With SMS switched off, it isn't offered
    smsCodes = false; await page.reload(); await see("No vehicles yet."); await press("Sign out"); await signIn(); await see("How do you want your code?"); assert(!(await page.isVisible("#by-sms"))); await shot("3d-choose-now");
    // Forgot password without an app: the email code is enough, and they go straight in
    await press("Sign out"); await press("Forgot password?"); await page.fill("#forgot-email", "thandi@example.com"); await press("Email me a code"); await page.fill("#code", "123456"); await press("Continue"); await see("Choose a new password"); await page.fill("#new-password", "third time 2027"); await page.fill("#new-confirm", "third time 2027"); await press("Save password"); await see("No vehicles yet.");

    // Passengers: a ride asked for on this phone moves to the new account, and shows in the app
    await press("Sign out"); await see("New to Shuttlr?"); factors = []; pass = null; confirmed = false; codes.length = 0; await page.getByRole("link", { name: "I need a ride" }).click(); await page.waitForURL("**/account/");
    await page.evaluate(() => { localStorage.setItem("shuttlr-rides", JSON.stringify([{ event: "Soweto Derby", from: "Soweto", people: "3" }, { event: "Older one", from: "Soweto", people: "1" }])); });
    await press("Create an account"); await page.fill("#up-name", "Thandi"); await page.fill("#up-surname", "Mokoena"); await page.fill("#up-mobile", "082 123 4567"); await page.fill("#up-email", "thandi@example.com"); await page.fill("#up-password", "derby day 1970"); await page.fill("#up-confirm", "derby day 1970");
    const make = page.locator("#up-step [type=submit]"), idOf = born => { for (let c = 0; c < 10; c++) { const n = born + "500008" + c, t = [...n].reduce((a, x, i) => { const d = x * (i % 2 ? 2 : 1); return a + (d > 9 ? d - 9 : d); }, 0); if (t % 10 === 0) return n; } };
    await page.fill("#up-id", "90010150"); await make.click(); await see("Enter all 13 numbers"); await page.fill("#up-id", idOf("900101").slice(0, 12) + (+idOf("900101")[12] + 1) % 10); await make.click(); await see("One of the numbers looks wrong");
    await page.fill("#up-id", idOf("901301")); await make.click(); await see("One of the numbers looks wrong"); await page.fill("#up-id", idOf("150101")); await make.click(); await see("18 or older"); assert.equal(codes.length, 0);
    const good = idOf("900101"); await page.fill("#up-id", good.slice(0, 6) + " " + good.slice(6)); await shot("9-join"); await make.click(); await see("Check your email");
    assert(!(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).includes(good.slice(6)), "the ID number isn't left on the phone");
    // Everything from the form is saved once the email is confirmed. If the database refuses, they get to fix it.
    idTrouble = "Check the ID number."; await page.fill("#code", "123456"); await press("Continue"); await see("Check the ID number."); assert.equal(await page.inputValue("#surname"), "Mokoena"); idTrouble = ""; await press("Save"); await see("Hi, Thandi"); await see("3 people from Soweto");
    assert.deepEqual(saves.at(-1), { p_name: "Thandi", p_surname: "Mokoena", p_mobile: "+27821234567", p_id: good.slice(0, 6) + " " + good.slice(6) }); await see("You're not verified yet"); await shot("9-rides");
    // Get verified: from the account, and from the app
    await press("Get verified"); await see("Selfie checks aren't open yet"); assert(!(await page.isVisible("#selfie"))); await shot("9-verify"); await press("Back to my account"); await see("Hi, Thandi");
    await page.goto(base + "/app/#rides"); await see("Get verified"); if (shots) await page.screenshot({ path: `${shots}/9-app.png` }); await page.click("#verify"); await see("Take a selfie"); await page.goto(base + "/account/"); await see("Hi, Thandi");
    // Straight through, the way most people go. Then someone who left before typing in the code.
    await press("Sign out"); db.profiles = []; confirmed = false; pass = null; codes.length = 0; await press("Create an account");
    for (const [k, v] of Object.entries({ name: "Thandi", surname: "Mokoena", mobile: "0821234567", email: "thandi@example.com", id: good, password: "derby day 1970", confirm: "derby day 1970" })) await page.fill("#up-" + k, v);
    await make.click(); await see("Check your email"); await page.reload(); await signIn(); await see("Check your email"); assert.equal(codes.length, 2, "an unconfirmed email gets a new code");
    await page.fill("#code", "123456"); await press("Continue"); await see("So your shuttle knows"); await press("Save"); await see("Please fill this in."); await press("Take my picture"); await snap(); await press("Use this one"); await see("Change my picture"); assert(!db.profiles[0]?.photo, "kept until they save"); await shot("9-details");
    await page.fill("#name", "Thandi"); await page.fill("#surname", "Mokoena"); await page.fill("#mobile", "082 123 4567"); await page.fill("#id", good); await press("Save"); await see("Hi, Thandi"); assert.match(db.profiles[0].photo, /^\/9j\//); db.profiles[0].photo = null;
    assert.deepEqual(db.ride_requests.map(r => r.event), ["Older one", "Soweto Derby"]); assert.equal(await page.evaluate(() => localStorage.getItem("shuttlr-rides")), "[]");
    await page.reload(); await see("Hi, Thandi"); assert.equal(db.ride_requests.length, 2, "moved once");
    // Their own picture
    { const mine = db.profiles[0]; await page.goto(base + "/app/account/"); await see("Add your picture so your driver can find you."); await shot("13-picture-none");
      await page.evaluate(() => { window.camera = "NotAllowedError"; }); await press("Take my picture"); await see("We can't use your camera yet."); await page.evaluate(() => { window.camera = ""; }); await press("Try again"); await page.locator(".camera .btn:enabled").waitFor(); assert.equal(await page.evaluate(() => lenses.at(-1)), "user");
      if (shots) await page.screenshot({ path: `${shots}/14-camera.png` }); await snap(); assert(!mine.photo); await press("Take it again"); await snap(); if (shots) await page.screenshot({ path: `${shots}/15-taken.png` });
      down = true; await press("Use this one"); await see("That didn't work"); down = false; assert(!mine.photo); await press("Use this one"); await see("Change my picture"); await page.getByAltText("Picture of you").waitFor(); assert(mine.photo); assert(await page.evaluate(() => tracks.every(t => t.readyState === "ended"))); await shot("16-picture"); }
    await press("Change my details"); assert.equal(await page.inputValue("#id"), ""); await page.fill("#surname", "Dube"); await press("Save"); await see("Thandi Dube"); assert.equal(saves.at(-1).p_id, null);
    // Someone else has this ID number: get help or fix it, and nothing else until then
    Object.assign(db.profiles[0], { status: "in_use" }); await page.goto(base + "/app/#rides"); await see("already in use"); await page.click("#verify"); await see("This ID number is already in use"); assert(!(await page.isVisible("#get-verified")) && !(await page.isVisible("#rides"))); await shot("9-in-use");
    await press("Fix my ID number"); await page.waitForSelector("#id:visible"); await press("Cancel"); await press("Get help"); await see("We've got your request"); assert.equal(asked, 1); assert(!(await page.isVisible("#help"))); await shot("9-asked");
    Object.assign(db.profiles[0], { status: "blocked", blocked_at: new Date(Date.now() - 29 * 864e5).toISOString() }); await page.reload(); await see("This account is blocked"); assert(!(await page.isVisible("#fix-id")) && !(await page.isVisible("#edit"))); await shot("9-blocked"); await press("Ask for a review"); await see("We're reviewing your account"); assert.equal(asked, 2);
    db.profiles[0].review_refused_at = "2026-01-01"; await page.reload(); await see("permanently blocked"); Object.assign(db.profiles[0], { review_refused_at: null, review_asked_at: null, blocked_at: new Date(Date.now() - 31 * 864e5).toISOString() }); await page.reload(); await see("permanently blocked"); assert(!(await page.isVisible("#help")));
    // A passenger who lost their email chooses a new password. A stranger can't tell if there's a recovery email.
    db.profiles[0].status = "live"; db.profiles[0].review_asked_at = null; await page.reload(); await see("You're verified"); const old = pass; spare = "spare@example.com"; await press("Sign out"); await press("Can't get into your email?"); await page.fill("#lost-email", "nobody@example.com"); await press("Send the code"); await see("has a recovery email"); await page.fill("#code", "888888"); await press("Continue"); await see("That code is wrong"); await press("Back to sign in");
    await press("Can't get into your email?"); await page.fill("#lost-email", login); await press("Send the code"); await page.fill("#code", "888888"); await press("Continue"); await see("Choose a new password"); await page.fill("#new-password", "new song 2027"); await page.fill("#new-confirm", "new song 2027"); await press("Save password"); await see("Hi, Thandi"); assert.equal(login, "spare@example.com"); await see("Add a recovery email, so"); login = "thandi@example.com"; pass = old;
    db.profiles[0].status = "live"; await page.reload(); await see("You're verified"); await press("Change my details"); assert(!(await page.isVisible("#id"))); await press("Cancel");
    await page.goto(base + "/app/#rides"); await see("1 person from Soweto"); assert.equal(await page.textContent(".sign-in"), "Account"); assert(!(await page.isVisible("[data-new-account]"))); assert(!(await page.isVisible("#verify")), "already verified");
    await page.goto(base + "/app/?z#ride/Ultra"); await page.waitForFunction(() => document.getElementById("email").value === "spare@example.com" && document.getElementById("name").value === "Thandi Dube");
    await page.goto(base + "/account/"); await see("Hi, Thandi"); await press("Sign out"); await see("New to Shuttlr?"); assert(!(await page.content()).includes("Soweto Derby"));
    await press("Forgot password?"); await page.fill("#forgot-email", "thandi@example.com"); await press("Email me a code"); await page.fill("#code", "123456"); await press("Continue"); await see("Choose a new password"); await page.fill("#new-password", "derby day 2027"); await page.fill("#new-confirm", "derby day 2027"); await press("Save password"); await see("Hi, Thandi");
    await page.goto(base + "/"); assert.equal(await page.textContent(".sign-in"), "Account"); assert(!(await page.isVisible("[data-new-account]")));
    assert.equal(welcomes.filter(k => k === "rider").length, 1, "one passenger welcome");
    // While new accounts are closed: nowhere offers one, and people who have one still get in
    signUps = false; confirmed = true; pass = "derby day 2027"; const asks = codes.length;
    for (const [where, name, to] of [["/app/account/", "Join the waiting list", "/#register"], ["/operators/account/", "Register my company", "/operators/register/"]]) {
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem("shuttlr-signup", JSON.stringify({ email: "new@example.com" })); });
      await page.goto(base + where + "?closed#new"); await see("New accounts aren't open yet"); assert(!(await page.isVisible("#up-step"))); assert.equal(await page.getByText("Create an account").filter({ visible: true }).count(), 0);
      assert.equal(await page.getByRole("link", { name, exact: true }).getAttribute("href"), to); await shot("10-closed" + where.replace(/\//g, "-"));
    }
    // The private link shows the form, on both sides, and a wrong one doesn't
    await page.evaluate(() => sessionStorage.clear()); await page.goto(base + "/app/account/?a#try-wrong"); await see("New accounts aren't open yet"); assert(!(await page.isVisible("#up-step")));
    await page.goto(base + "/app/account/?b#try-testcode1"); await page.locator("#up-id").waitFor(); await shot("12-private"); await press("I already have an account"); assert(!(await page.isVisible("[data-closed]")));
    await page.getByRole("link", { name: "I drive a shuttle" }).click(); await page.waitForURL("**/operators/account/"); await press("Create an account"); await see("For shuttle companies");
    await page.evaluate(() => sessionStorage.clear()); await page.reload(); await see("New accounts aren't open yet");
    for (const p of ["/", "/operators/register/", "/app/#rides"]) { await page.goto(base + p); await page.waitForFunction(() => [...document.querySelectorAll("[data-new-account], [data-sign-ups]")].every(x => x.hidden)); }
    if (shots) { await page.goto(base + "/operators/register/"); await page.evaluate(() => { document.querySelector("[data-form]").hidden = true; document.getElementById("done").hidden = false; }); await page.locator("#register").screenshot({ path: `${shots}/11-registered.png` }); }
    await page.goto(base + "/app/account/"); await page.fill("#email", login); await page.fill("#password", pass); await press("Sign in"); await see("Hi, Thandi"); assert.equal(codes.length, asks);
    assert.deepEqual(errors, []);
    console.log("All account page checks passed");
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
