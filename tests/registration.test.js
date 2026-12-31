// Drives the real pages in a browser against the real Code.gs, with Google's services faked.
// Run: node tests/registration.test.js   (needs Playwright with Chromium)
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const root = path.join(__dirname, "..");

const tabs = {}, mail = [], welcomes = []; let token = "Zoho-enczapikey secret", mailDown = false;
const sheet = () => { const rows = []; return {
  rows, getLastRow: () => rows.length, setFrozenRows() {},
  getRange: (r, c, n, w = 1) => ({
    getValues: () => rows.slice(r - 1, r - 1 + n).map(x => x.slice(c - 1, c - 1 + w).map(v => String(v).replace(/^'/, ""))),
    setValues(v) { rows[r - 1] = rows[r - 1] || []; rows[r - 1].splice(c - 1, v[0].length, ...v[0]); return { setFontWeight() {} }; }
  }) }; };
let cache = {};
const gs = vm.createContext({ console: { log() {}, error() {} },
  SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: n => tabs[n], insertSheet: n => (tabs[n] = sheet()) }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  MailApp: { getRemainingDailyQuota() {}, sendEmail: (...a) => mail.push(a) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === "ZEPTO_TOKEN" ? token : null }) },
  UrlFetchApp: { fetch: (url, o) => {
    if (url === "https://shuttlr.co.za/app/events.json") return { getContentText: () => fs.readFileSync(path.join(root, "app/events.json"), "utf8") };
    assert.equal(url, "https://api.zeptomail.com/v1.1/email"); assert.equal(o.headers.Authorization, "Zoho-enczapikey secret");
    if (!mailDown) { const m = JSON.parse(o.payload); assert.equal(m.from.address, "info@shuttlr.co.za"); welcomes.push({ to: m.to[0].email_address.address, html: m.htmlbody }); }
    return { getResponseCode: () => mailDown ? 401 : 201, getContentText: () => "{}" };
  } },
  Session: { getEffectiveUser: () => ({ getEmail: () => "owner@example.com" }) },
  ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ setMimeType: () => t }) } });
vm.runInContext(fs.readFileSync(path.join(root, "registrations/Code.gs"), "utf8"), gs);
gs.setup();

let endpoint = "/exec", broken = false, mapsKey = "test", lookups = 0, mapsDown = false;
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  if (url === "/exec") {
    let body = ""; req.on("data", d => body += d);
    return req.on("end", () => broken ? res.writeHead(500).end("<html>error") : res.end(gs.doPost({ postData: { contents: body } })));
  }
  if (url === "/assets/config.js") return res.end(`window.SHUTTLR={endpoint:"${endpoint}",googleMapsKey:"${mapsKey}",contactEmail:"",social:{}}`);
  const file = path.join(root, url.endsWith("/") ? url + "index.html" : url);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader("content-type", types[path.extname(file)] || "text/plain"); res.end(fs.readFileSync(file));
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("https://places.googleapis.com/**", r => {
      lookups++;
      return mapsDown ? r.fulfill({ status: 403, body: "{}" }) : r.fulfill({ json: { suggestions: [{ placePrediction: { placeId: "place-obs", text: { text: "Observatory, Cape Town" } } }] } });
    });
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    const send = () => page.click("button[type=submit]");
    const status = t => page.waitForFunction(t => document.querySelector(".status").textContent.includes(t), t);

    // Bad input is stopped before anything is sent
    await page.goto(base + "/?utm_source=instagram&utm_campaign=ultra");
    await send();
    assert.equal(await page.locator("[aria-invalid=true]").count(), 5);
    await page.click('[data-event="MTN Bushfire"]');
    assert.equal(await page.inputValue("#event"), "MTN Bushfire");
    await page.click('[data-event="Ultra Cape Town"]');
    assert.equal(await page.textContent(".board"), "Ultra Cape Town");
    await page.fill("#name", '=IMPORTXML("http://x")'); await page.fill("#email", "thandi@example");
    await page.fill("#mobile", "12345"); 
    await page.locator("#from").pressSequentially("Observ");
    await page.waitForSelector("#places li");
    assert.equal(await page.textContent(".places p"), "Google Maps");
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#from"), "Observatory, Cape Town");
    await page.fill("#people", "3");
    await page.check("#consent"); await send();
    assert.equal(await page.locator("[aria-invalid=true]").count(), 2);
    assert.equal(tabs.Riders.rows.length, 1);

    // A server failure is reported and keeps what was typed; retrying works
    await page.fill("#email", "thandi@example.com"); await page.fill("#mobile", "082 123 4567");
    broken = true; await send(); await status("couldn't confirm");
    assert.equal(await page.inputValue("#email"), "thandi@example.com");
    broken = false; await send(); await page.waitForSelector("#done:visible");
    const row = tabs.Riders.rows[1];
    assert.deepEqual(Array.from(row.slice(1)), ['\'=IMPORTXML("http://x")', "'thandi@example.com", "'+27821234567", "'Ultra Cape Town",
      "'Observatory, Cape Town", "'place-obs", 3, "'instagram", "", "'ultra", "", "Yes", ""]);

    // Operator form, keeping the campaign from the first page
    await page.goto(base + "/operators/"); assert.doesNotMatch(await page.textContent("main"), /10%/);
    await page.click('[data-do="hoot"]'); await page.click("main .btn"); await page.waitForURL("**/operators/register/"); assert.match(await page.textContent("main"), /10% of each/);
    for (const [k, v] of Object.entries({ company: "Cape Shuttles", name: "Sam", mobile: "+27 82 123 4567", email: "sam@example.com", from: "Paarl", vehicles: "4", seats: "60" })) await page.fill("#" + k, v);
    assert.equal(await page.textContent(".board"), "Cape Shuttles");
    await page.selectOption("#licence", "Yes"); await page.selectOption("#border", "No"); await page.check("#consent"); await send();
    await page.waitForSelector("#done:visible");
    assert.equal(tabs.Operators.rows[1][1], "'Cape Shuttles");
    assert.equal(tabs.Operators.rows[1][12], "'instagram");
    assert.equal(mail.length, 1);

    // Server-side rules
    const post = d => JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(d) } }));
    const rider = { type: "rider", name: "A", email: "THANDI@example.com", event: "E", from: "F", people: "1", consent: true };
    assert.equal(post({ ...rider, consent: false }).ok, false);
    assert.equal(post({ ...rider, type: "constructor" }).ok, false);
    assert.equal(post({ ...rider, website: "spam" }).ok, true);
    assert.equal(tabs.Riders.rows.length, 2);
    post(rider); assert.equal(tabs.Riders.rows[2].at(-1), "Yes");

    // One welcome email each, with nothing in it that a stranger could write
    const list = tabs["Email list"].rows;
    assert.equal(list.length, 2); assert.equal(welcomes.length, 1);
    assert.deepEqual([welcomes[0].to, list[1][2], list[1][4], list[1][5]], ["thandi@example.com", "Ultra Cape Town", "Subscribed", "Sent"]);
    assert.match(welcomes[0].html, /Hi there,[^]*list for Ultra Cape Town\./); assert.doesNotMatch(welcomes[0].html, /IMPORT/);
    post({ ...rider, email: "lebo@example.com", name: "lebo M", event: "WIN CASH http://bad.example" });
    assert.match(welcomes[1].html, /Hi Lebo,<\/p>[^]*You're on the waiting list\.</); assert.doesNotMatch(welcomes[1].html, /bad\.example/);
    // Before the token is added the rider is still saved, and the email goes out later
    token = null; assert.equal(post({ ...rider, email: "c@example.com" }).ok, true); assert.equal(welcomes.length, 2);
    token = "secret"; list[1][4] = "Stopped"; list[1][5] = ""; post({ ...rider, email: "THANDI@example.com" });
    assert.deepEqual(welcomes.map(w => w.to), ["thandi@example.com", "lebo@example.com", "c@example.com"]);
    mailDown = true; assert.equal(post({ ...rider, email: "d@example.com" }).ok, true); assert.equal(list.at(-1)[5], "Failed"); mailDown = false;
    // Running setup again retries failures and picks up riders from before the email list, but never test rows
    tabs.Riders.rows.push([new Date(), "'Early Bird", "'early@site.co.za", "", "'MTN Bushfire"]); gs.setup(); gs.setup();
    assert.deepEqual(welcomes.slice(3).map(w => w.to), ["d@example.com", "early@site.co.za"]); assert.match(welcomes[4].html, /Hi Early,[^]*for MTN Bushfire/);
    // Bots are slowed down: 5 an hour for one address, 60 a minute altogether, 100 welcome emails an hour
    cache = {}; const saves = () => tabs.Riders.rows.length, rowsBefore = saves(), sentBefore = welcomes.length;
    for (let i = 0; i < 8; i++) assert.equal(post({ ...rider, email: "flood@example.com" }).ok, i < 5);
    let through = 5; for (let i = 0; i < 70; i++) through += post({ ...rider, email: `bot${i}@example.com` }).ok;
    assert.ok(through >= 57 && through <= 120); assert.equal(saves(), rowsBefore + through); // refused tries count too; more only if the minute turned over
    for (let i = 0; i < 3; i++) { for (const k in cache) if (k.startsWith("all")) delete cache[k]; for (let j = 0; j < 50; j++) post({ ...rider, email: `late${i}-${j}@example.com` }); }
    assert.equal(welcomes.length - sentBefore, 100); assert.equal(list.at(-1)[5], ""); cache = {};
    { const m = mail.length; for (let i = 0; i < 8; i++) assert.equal(post({ ...rider, email: `one.box+${i}@gmail.com` }).ok, i < 5); assert.equal(list.filter(r => String(r[0]).includes("one.box")).length, 1, "one inbox, one welcome"); cache = {};
      for (let i = 0; i < 14; i++) post({ type: "operator", company: "X\nY", name: "A", mobile: "1", email: `op${i}@example.com`, from: "F", vehicles: "1", seats: "1", licence: "Yes", border: "No", consent: true }); assert.equal(mail.length - m, 10); assert.equal(mail.at(-1)[1], "New Shuttlr operator registration"); assert.match(mail.at(-1)[2], /company: X Y\n/); cache = {}; }
    assert.equal(post({ ...rider, email: "a@x.co,b@y.co" }).ok, false); assert.equal(post({ ...rider, email: "a,b@y.co" }).ok, false);

    // Riders can add an event we don't have. Ones we do have never ask for more.
    await page.goto(base + "/"); await page.waitForSelector("#events option", { state: "attached" });
    const own = () => page.isVisible(".own"), settle = () => page.waitForTimeout(500);
    for (const name of ["MTN Bushfire", "bushfire", "Cape Town Jazz Festival", "miguel", "Milk + Coo"]) { await page.fill("#event", name); await settle(); assert.equal(await own(), false, name); }
    await page.fill("#event", "Paarl Potjie Fest"); await page.waitForSelector(".own:visible");
    await page.fill("#from", "Paarl"); await page.fill("#name", "Sam"); await page.fill("#email", "sam@site.co.za"); await page.waitForTimeout(600); await page.check("#consent"); await send();
    assert.equal(await page.getAttribute("#eventPlace", "aria-invalid"), "true");
    await page.fill("#eventPlace", "Showgrounds, Paarl"); await page.fill("#eventDate", "2001-01-01"); await send(); assert.equal(await page.getAttribute("#eventDate", "aria-invalid"), "true");
    await page.fill("#eventDate", "2099-05-01"); await send(); await page.waitForSelector("#done:visible"); assert.ok(await page.isVisible(".own-done"));
    assert.equal(tabs.Riders.rows.at(-1)[4], "'NEW: Paarl Potjie Fest, Showgrounds, Paarl, 2099-05-01"); assert.equal(list.at(-1)[2], "");
    await page.goto(base + "/"); await page.click("[data-add]"); assert.ok(await own()); await page.fill("#event", "AfrikaBurn"); await settle(); assert.equal(await own(), false);

    // Without an endpoint the form must never claim success
    endpoint = "";
    await page.goto(base + "/?event=Soweto%20Derby");
    assert.equal(await page.inputValue("#event"), "Soweto Derby");
    await page.fill("#name", "B"); await page.fill("#email", "b@example.com"); await page.fill("#from", "Soweto"); await page.check("#consent");
    await send(); await status("nothing was saved");
    assert.equal(await page.isVisible("#done"), false);

    // The van follows the form
    await page.goto(base + "/");
    const place = () => page.getAttribute(".van", "data-place"), heads = () => page.locator(".head").count();
    assert.equal(await heads(), 1);
    await page.click('[data-do="friend"]'); await page.click('[data-do="friend"]');
    assert.equal(await page.inputValue("#people"), "3"); assert.equal(await heads(), 3);
    await page.fill("#people", "60"); assert.equal(await heads(), 15);
    for (const [name, want] of [["MTN Bushfire", "bushfire"], ["Ultra Cape Town", "ultra"], ["Cape Town Jazz Festival", "jazz"], ["Soweto Derby", "match"], ["Rocking the Daisies", "festival"]]) {
      await page.fill("#event", name); assert.equal(await place(), want);
    }
    await page.click('[data-do="hoot"]');

    // A full shuttle drives off and an empty one pulls in, while the group size keeps counting
    await page.goto(base + "/"); await page.fill("#people", "14");
    const add = () => page.click('[data-do="friend"]');
    await add(); assert.equal(await heads(), 15); await page.waitForSelector(".van.leaving .ride"); await add();
    assert.equal(await page.textContent(".full"), "Shuttle 1 is full");
    await page.waitForSelector(".van:not(.leaving)"); assert.equal(await heads(), 1); assert.equal(await page.inputValue("#people"), "16");
    assert.equal(await page.textContent(".board"), "Where to?"); await page.waitForTimeout(1700); assert.equal(await page.locator(".smoke").count(), 0);
    await page.fill("#people", "60"); assert.equal(await heads(), 15); assert.equal(await page.textContent(".full"), ""); await add(); assert.equal(await page.inputValue("#people"), "60");
    await page.emulateMedia({ reducedMotion: "reduce" }); await page.fill("#people", "14"); await add(); assert.equal(await heads(), 0); await page.emulateMedia({ reducedMotion: null });

    // The 1, 2, 3 slides: buttons and swipes move together, and Go leads to the form
    await page.goto(base + "/");
    const slide = () => page.evaluate(() => { const s = document.querySelector(".slides"); return Math.round(s.scrollLeft / s.clientWidth) + 1; });
    const step = () => page.textContent(".dots [aria-current]"), next = () => page.click(".dots .next");
    await next(); assert.equal(await step(), "2"); assert.equal(await place(), "bushfire"); assert.equal(await heads(), 8);
    await next(); assert.equal(await step(), "3"); assert.ok(await page.locator(".van.night").count());
    await page.waitForTimeout(700); assert.equal(await slide(), 3);
    await page.evaluate(() => document.querySelector(".slides").scrollTo({ left: 0 })); await page.waitForTimeout(200);
    assert.equal(await step(), "1"); assert.equal(await page.textContent(".board"), "Where to?"); assert.equal(await heads(), 1);
    await next(); await next(); await next();
    assert.equal(await page.evaluate(() => document.activeElement.id), "name");
    assert.equal(await page.inputValue("#people"), "1"); assert.equal(await page.inputValue("#event"), "");

    // Left alone, the slides move by themselves and stop at 3. Touching them stops that.
    const alone = await browser.newPage(), held = await browser.newPage();
    const now = p => p.textContent(".dots [aria-current]");
    await Promise.all([alone.goto(base + "/"), held.goto(base + "/")]);
    await held.click(".slides"); await alone.waitForTimeout(5200);
    assert.equal(await now(alone), "2"); assert.equal(await now(held), "1");
    await alone.waitForTimeout(9300); assert.equal(await now(alone), "3"); assert.equal(await now(held), "1");
    await alone.close(); await held.close();

    // Never hopping ends the game with a score to share
    await page.click("#play"); await page.keyboard.press("Space");
    await page.waitForFunction(() => !document.getElementById("over").hidden, null, { timeout: 60000 });
    assert.match(await page.textContent("#result"), /You picked up \d+ friend/);
    assert.match(await page.textContent("#score"), /0 tyres left/);
    assert.match(await page.getAttribute("#dare", "href"), /^https:\/\/wa\.me\//);

    // Changing the text drops the old place, one refusal stops lookups, and no key means none at all
    await page.goto(base + "/");
    await page.locator("#from").pressSequentially("Obser"); await page.click("#places li");
    assert.equal(await page.inputValue("[name=placeId]"), "place-obs");
    mapsDown = true; await page.locator("#from").pressSequentially("vx"); await page.waitForTimeout(600);
    assert.equal(await page.inputValue("[name=placeId]"), "");
    const before = lookups; await page.fill("#from", "Paarl"); await page.waitForTimeout(500);
    assert.equal(lookups, before); assert.equal(await page.isVisible(".places"), false);
    mapsKey = ""; await page.goto(base + "/"); await page.fill("#from", "Paarl"); await page.waitForTimeout(500);
    assert.equal(lookups, before);

    // Pages fit a small phone and every internal link resolves
    await page.setViewportSize({ width: 360, height: 740 });
    for (const p of ["/", "/operators/", "/operators/register/", "/privacy/"]) {
      await page.goto(base + p);
      assert.deepEqual(await page.$$eval(".top nav a", a => a.map(x => x.textContent)), ["Home", "Events", "My rides", "Play"]);
      assert.ok(await page.evaluate(() => { const n = document.querySelector(".top nav").getBoundingClientRect(); return Math.round(n.bottom) === innerHeight; }), p + " menu isn't at the bottom");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p + " scrolls sideways");
      for (const href of await page.$$eval('a[href^="/"], link[href^="/"]', a => a.map(x => x.getAttribute("href"))))
        assert.equal((await page.request.get(base + href)).status(), 200, href);
    }
    assert.deepEqual(errors, []);
    console.log("All registration checks passed");
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
