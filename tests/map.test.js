// Drives the Events map with a stand-in for Google Maps. Run: node tests/map.test.js
// To save pictures of it: SHOTS=folder node tests/map.test.js
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, ".."), read = f => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const { events } = read("app/events.json"), venues = read("app/venues.json"), OUTLINE = process.env.OUTLINE ? fs.readFileSync(process.env.OUTLINE, "utf8") : "[]";
for (const [name, at] of Object.entries(venues)) assert.ok(at.length === 2 && at[0] < -22 && at[0] > -35 && at[1] > 16 && at[1] < 33.1, name);
// The parts of Google Maps that map.js uses, on a flat map
const google = `(() => {
  const flat = ([lat, lng], z) => { const s = 256 * 2 ** z / 360, r = lat * Math.PI / 180; return { x: lng * s, y: -Math.log(Math.tan(Math.PI / 4 + r / 2)) * 180 / Math.PI * s }; };
  class LatLng { constructor(o) { this.o = o; } }
  class LatLngBounds { constructor() { this.a = []; } extend(p) { this.a.push([p.lat, p.lng]); } }
  class Map { constructor(el) { this.el = el; el.innerHTML = '<div style="position:absolute;inset:0"><canvas style="position:absolute"></canvas><div class="pane" style="position:absolute"></div></div>'; this.pane = el.querySelector(".pane"); window.mapsMade = (window.mapsMade || 0) + 1; this.z = 5; this.c = [-29, 25]; }
    getZoom() { return this.z; }
    fitBounds(b, pad) { const w = this.el.clientWidth - 2 * pad, h = this.el.clientHeight - 2 * pad, la = b.a.map(p => p[0]), ln = b.a.map(p => p[1]);
      const n = Math.max(...la), s = Math.min(...la), e = Math.max(...ln), q = Math.min(...ln); this.c = [(n + s) / 2, (e + q) / 2];
      for (this.z = 17; this.z > 4; this.z--) { const t = flat([n, q], this.z), u = flat([s, e], this.z); if (u.x - t.x <= w && u.y - t.y <= h) break; }
      const o = flat(this.c, this.z), c = this.el.querySelector("canvas"), W = c.width = this.el.clientWidth, H = c.height = this.el.clientHeight, g = c.getContext("2d");
      g.fillStyle = "#cfe0e8"; g.fillRect(0, 0, W, H); g.fillStyle = "#f3f2ee"; g.strokeStyle = "#a9aba8";
      for (const ring of ${OUTLINE}) { g.beginPath(); ring.forEach(p => { const k = flat(p, this.z); g.lineTo(k.x - o.x + W / 2, k.y - o.y + H / 2); }); g.closePath(); g.fill(); g.stroke(); }
      this.over.draw(); } }
  class OverlayView { static preventMapHitsAndGesturesFrom() {} setMap(m) { this.m = m; m.over = this; setTimeout(() => { this.on = 1; this.onAdd(); this.draw(); }, 30); }
    getPanes() { return { floatPane: this.m.pane }; }
    getProjection() { const m = this.m; return this.on && { fromLatLngToDivPixel: l => { const o = flat(m.c, m.z), p = flat([l.o.lat, l.o.lng], m.z); return { x: p.x - o.x + m.el.clientWidth / 2, y: p.y - o.y + m.el.clientHeight / 2 }; } }; } }
  window.google = { maps: { Map, LatLng, LatLngBounds, OverlayView } }; shuttlrMapReady();
})()`;
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0], file = path.join(root, url.endsWith("/") ? url + "index.html" : url);
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader("content-type", types[path.extname(file)] || "text/plain"); res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = "http://localhost:" + server.address().port, browser = await chromium.launch();
  let asked = 0;
  const open = async (key, reply) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1, serviceWorkers: "block" }), page = await ctx.newPage(); page.setDefaultTimeout(6000);
    page.on("pageerror", e => assert.fail(e.message));
    await page.route(u => !u.href.startsWith(base), r => { if (/maps\.googleapis\.com/.test(r.request().url())) asked++; return reply(r); });
    await page.route("**/assets/config.js", r => r.fulfill({ contentType: "text/javascript", body: `window.SHUTTLR={endpoint:"",googleMapsKey:"${key}"}` }));
    await page.clock.setFixedTime(new Date("2026-12-30T10:00Z"));
    await page.goto(base + "/app/#events"); await page.waitForSelector("#list .event");
    return page;
  };
  const good = r => r.fulfill({ contentType: "text/javascript", body: google }), shot = async (page, n) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, n) }); };
  const names = page => page.$$eval("#list .event h3 a", a => a.map(x => x.firstChild.textContent));
  const total = page => page.$$eval(".pin", a => a.reduce((n, x) => n + +x.textContent, 0));
  try {
    // No key: no button. With one, Google isn't contacted until the map is opened.
    let page = await open("", good); assert.ok(await page.isHidden("[data-mode=map]"));
    page = await open("k", good); await page.waitForTimeout(300); assert.equal(asked, 0);
    await page.click("[data-mode=map]"); await page.waitForSelector(".pin");
    const placed = events.filter(e => venues[e.place]);
    assert.equal(await total(page), placed.length); assert.equal((await names(page)).length, events.length - placed.length);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await shot(page, "map-all.png");
    // A group zooms in, a single venue lists its events
    const pins = await page.locator(".pin").count(); await page.click('.pin[aria-label*="venues near"]'); assert.notEqual(await page.locator(".pin").count(), pins);
    const orlando = events.filter(e => e.place === "Orlando Stadium, Soweto").map(e => e.name); assert.ok(orlando.length);
    await page.fill("#find", "orlando"); assert.equal(await total(page), orlando.length); await page.click(".pin");
    assert.equal(await page.textContent("#list h2"), "Orlando Stadium, Soweto"); assert.deepEqual(await names(page), orlando);
    assert.match(await page.getAttribute(".directions", "href"), /query=Orlando%20Stadium%2C%20Soweto$/);
    // Area and type filters work on the map, and it's the same map throughout
    await page.fill("#find", ""); await page.selectOption("#area", "Gauteng"); await page.click(".filters button:has-text('Sport')");
    assert.equal(await total(page), events.filter(e => e.region === "Gauteng" && e.type === "Sport" && venues[e.place]).length);
    await page.waitForTimeout(100); const loftus = page.locator('.pin[aria-label^="Loftus"]'); if (await loftus.count()) { await loftus.click(); assert.ok((await names(page)).includes("Bulls v Stormers, Pretoria")); } await shot(page, "map-gauteng.png");
    await page.click("[data-mode=list]"); assert.equal(await page.locator(".pin").count(), 0); await page.click("[data-mode=map]"); await page.waitForSelector(".pin");
    assert.equal(await page.evaluate(() => window.mapsMade), 1); assert.equal(asked, 1);
    await page.fill("#find", "zzz"); assert.match(await page.textContent("#list"), /We don't have that one yet/);
    // Google down, or the key refused: say so, and the list still works
    page = await open("k", r => r.abort()); await page.click("[data-mode=map]"); await page.waitForSelector("text=We couldn't load the map");
    await page.click("[data-mode=list]"); assert.ok((await names(page)).length > 50);
    page = await open("k", good); await page.click("[data-mode=map]"); await page.waitForSelector(".pin"); await page.evaluate(() => gm_authFailure());
    assert.ok(await page.isHidden(".map")); assert.match(await page.textContent("#list"), /couldn't load the map/);
    console.log("All map checks passed");
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
