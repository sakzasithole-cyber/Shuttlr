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
    const page = await ctx.newPage(); page.on("pageerror", e => assert.fail(e.message));
    if (now) await page.clock.setFixedTime(new Date(now));
    await page.goto(base + "/app/"); await page.waitForSelector(".event");
    return page;
  };
  try {
    let page = await open("2026-12-23T10:00Z", { serviceWorkers: "block" });
    const names = () => page.$$eval(".event h3 a", a => a.map(x => x.firstChild.textContent));
    assert.equal((await names()).length, events.length);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "scrolls sideways");

    // Tapping anywhere on an event opens its own official site
    for (const e of events) {
      const li = page.locator(".event", { hasText: e.name }).first();
      const [tab] = await Promise.all([page.waitForEvent("popup"), li.locator(".when").click({ force: true })]);
      await tab.waitForURL(e.site); await tab.close();
    }

    await page.fill("#find", "eswatini"); assert.deepEqual(await names(), ["MTN Bushfire"]);
    await page.fill("#find", ""); await page.click("#filters button:text-is('Arts')");
    assert.deepEqual(await names(), ["AfrikaBurn", "National Arts Festival"]);
    await page.click("#filters button:text-is('All')"); await page.fill("#find", "Oppi koppi");
    assert.equal(await page.getAttribute("#list a", "href"), "/?event=Oppi%20koppi&utm_source=app#register");

    await page.fill("#find", ""); await page.click("#search button");
    assert.equal(await page.evaluate(() => document.activeElement.id), "find");
    await page.fill("#find", "durban"); await page.keyboard.press("Enter");
    assert.notEqual(await page.evaluate(() => document.activeElement.id), "find"); assert.equal((await names()).length, 2);

    // The ride button goes to the form with the event filled in
    await page.fill("#find", "bushfire"); await page.click(".ride");
    await page.waitForSelector("#event"); assert.equal(await page.inputValue("#event"), "MTN Bushfire");

    // Finished events go, running ones say so. 22:30 UTC is already the next day in South Africa.
    page = await open("2027-05-29T10:00Z", { serviceWorkers: "block" });
    assert.equal(await page.textContent("h2"), "On now"); assert.equal((await names())[0], "MTN Bushfire");
    page = await open("2027-05-30T22:30Z", { serviceWorkers: "block" });
    assert.ok(!(await names()).includes("MTN Bushfire"));

    // Still lists events with no signal
    page = await open();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.context().setOffline(true); await page.reload(); await page.waitForSelector(".event");
    console.log("All app checks passed");
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
