// Checks the events data and drives the app in a browser. Run: node tests/app.test.js
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, "..");
const { events } = JSON.parse(fs.readFileSync(path.join(root, "app/events.json"), "utf8"));
for (const e of events) {
  assert.ok(e.name && e.place && e.region && e.type && /^https:\/\//.test(e.site), e.name);
  if (e.start) for (const d of [e.start, e.end]) assert.equal(new Date(d + "T00:00Z").toISOString().slice(0, 10), d, e.name);
  assert.ok(e.start ? e.end >= e.start : e.when, e.name);
}
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0], file = path.join(root, url.endsWith("/") ? url + "index.html" : url);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader("content-type", types[path.extname(file)] || "text/plain"); res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = "http://localhost:" + server.address().port, browser = await chromium.launch();
  const open = async (now, opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, ...opts });
    await ctx.route(u => !u.href.startsWith(base), r => r.fulfill({ contentType: "text/html", body: "official" }));
    const page = await ctx.newPage(); page.setDefaultTimeout(6000);
    // Never the real settings, so a test can't write to the real sheet
    await page.route("**/assets/config.js", r => r.fulfill({ contentType: "text/javascript", body: 'window.SHUTTLR={endpoint:""}' })); page.on("pageerror", e => assert.fail(e.message));
    if (now) await page.clock.setFixedTime(new Date(now));
    await page.goto(base + "/app/"); await page.waitForSelector("#soon .event");
    return page;
  };
  try {
    let page = await open("2026-12-23T10:00Z", { serviceWorkers: "block" });
    const names = () => page.$$eval("#list .event h3 a", a => a.map(x => x.firstChild.textContent));
    assert.equal((await names()).length, events.length);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "scrolls sideways");

    await page.goto(base + "/app/#events");
    // Tapping anywhere on an event opens its own official site
    for (const e of events) {
      const li = page.locator("#list .event", { hasText: e.name }).first();
      await li.evaluate(n => n.scrollIntoView({ block: "center" }));
      const [tab] = await Promise.all([page.waitForEvent("popup"), li.locator(".when").click({ force: true })]);
      await tab.waitForURL(e.site); await tab.close();
    }

    await page.goto(base + "/app/#home");
    assert.equal(await page.locator("#soon .event").count(), 4);
    await page.click(".next"); assert.equal(await page.locator(".head").count(), 9);
    await page.click(".next"); await page.click(".next"); await page.waitForSelector("#list .event:visible");
    await page.goto(base + "/app/#home"); await page.fill("#find", "eswatini"); assert.deepEqual(await names(), ["MTN Bushfire"]);
    await page.fill("#find", ""); await page.click("#filters button:text-is('Arts')");
    assert.deepEqual(await names(), events.filter(e => e.type === "Arts").map(e => e.name));
    await page.click("#filters button:text-is('All')"); await page.fill("#find", "Oppi koppi");
    assert.equal(await page.getAttribute("#list a", "href"), "#ride/Oppi%20koppi");

    await page.fill("#find", ""); await page.click("#search button");
    assert.equal(await page.evaluate(() => document.activeElement.id), "find");
    await page.fill("#find", "durban"); await page.keyboard.press("Enter");
    assert.notEqual(await page.evaluate(() => document.activeElement.id), "find"); assert.equal((await names()).length, events.filter(e => /durban/i.test(e.name + e.place)).length);

    // The ride button goes to the form with the event filled in
    await page.fill("#find", "bushfire"); await page.click("#list .ride");
    await page.waitForSelector("#event:visible"); assert.equal(await page.inputValue("#event"), "MTN Bushfire");
    for (let i = 0; i < 4; i++) await page.click("#more");
    await page.click("#less"); assert.equal(await page.inputValue("#people"), "4"); assert.equal(await page.locator(".head").count(), 4);
    assert.equal(await page.getAttribute("#official", "href"), "https://www.bush-fire.com/");
    await page.fill("#from", "Soweto"); await page.fill("#name", "T"); await page.fill("#email", "t@example.com"); await page.check("#consent");
    await page.click(".go[type=submit]"); assert.match(await page.textContent(".status"), /nothing was saved/);
    await page.click('[data-tab=rides]'); await page.waitForSelector("#mine .empty");
    // Once registrations are switched on, the request is sent and kept under My rides
    await page.route("**/assets/config.js", r => r.fulfill({ contentType: "text/javascript", body: 'window.SHUTTLR={endpoint:"/exec"}' }));
    let sent; await page.route("**/exec", r => { sent = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }); });
    await page.goto(base + "/app/?x#ride/MTN%20Bushfire"); await page.fill("#from", "Soweto"); await page.fill("#name", "T"); await page.fill("#email", "t@example.com"); await page.check("#consent");
    await page.click(".go[type=submit]"); await page.click("#done .go");
    assert.match(await page.textContent(".mine"), /MTN Bushfire.*1 person from Soweto/); assert.equal(sent.source, "app"); assert.equal(sent.type, "rider");
    // Adding an event we don't have
    await page.goto(base + "/app/#events"); await page.click('#list a[href="#add"]'); await page.waitForSelector(".own:visible");
    await page.fill("#event", "Paarl Potjie Fest"); await page.fill("#eventPlace", "Paarl"); await page.fill("#from", "Soweto"); await page.fill("#name", "T"); await page.fill("#email", "t@example.com"); await page.check("#consent");
    await page.click(".go[type=submit]"); await page.waitForSelector(".own-done:visible"); assert.equal(sent.event, "NEW: Paarl Potjie Fest, Paarl"); await page.click("#done .go"); assert.match(await page.textContent(".mine"), /^Paarl Potjie Fest1/);
    await page.goto(base + "/app/?y#ride/Miguel%20Sun%20City"); await page.waitForTimeout(700); assert.ok(await page.isHidden(".own"));
    await page.click("[data-tab=play]"); await page.click("#play"); assert.ok(await page.isHidden("#over"));

    // The calendar: choose an area, see the month, tap a day
    page = await open("2026-12-24T10:00Z", { serviceWorkers: "block" }); await page.goto(base + "/app/#events");
    await page.selectOption("#area", "KwaZulu-Natal"); await page.click("[data-mode=calendar]");
    assert.equal(await page.textContent(".month h2"), "January 2027"); const kzn = events.filter(e => e.region === "KwaZulu-Natal" && /^2027-01/.test(e.start));
    assert.ok(kzn.length); assert.deepEqual(await names(), kzn.map(e => e.name));
    assert.equal(await page.locator(".days button:enabled").count(), new Set(kzn.map(e => e.start)).size);
    await page.selectOption("#area", "Gauteng"); for (let i = 0; i < 4; i++) await page.click('[aria-label="Next month"]');
    assert.equal(await page.textContent(".month h2"), "May 2027"); assert.equal(await page.evaluate(() => document.querySelector(".days button").style.gridColumnStart), "6"); // 1 May 2027 is a Saturday
    await page.click('[data-day="2027-05-01"]'); assert.deepEqual(await names(), ["Ultra Johannesburg"]);
    await page.click('[data-day="2027-05-01"]'); assert.equal((await names()).length, 4);
    await page.fill("#find", "derby"); assert.equal(await page.textContent(".month h2"), "March 2027");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.reload(); await page.waitForSelector("#list .event"); assert.equal(await page.inputValue("#area"), "Gauteng"); // remembered
    await page.fill("#find", ""); assert.ok(!(await names()).includes("MTN Bushfire"));

    // Finished events go, running ones say so. 22:30 UTC is already the next day in South Africa.
    page = await open("2027-05-29T10:00Z", { serviceWorkers: "block" });
    assert.equal(await page.textContent("#list h2"), "On now"); assert.equal((await names())[0], "MTN Bushfire");
    page = await open("2027-05-30T22:30Z", { serviceWorkers: "block" });
    assert.ok(!(await names()).includes("MTN Bushfire"));

    // Still lists events with no signal
    page = await open();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.context().setOffline(true); await page.reload(); await page.waitForSelector("#soon .event");
    console.log("All app checks passed");
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
