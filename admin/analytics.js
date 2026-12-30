/* The analytics page: what has really happened, and a careful guess at what's next */
/* A forecast from the last 4 full weeks: the average day carried on, with a range from how much the days differ.
   It needs 14 full days and 20 in total, because a guess from less than that would be made up. */
const forecast = (counts, ahead) => {
  const got = counts.slice(-28), n = got.length, sum = got.reduce((a, b) => a + b, 0);
  if (n < 14 || sum < 20) return null;
  const mean = sum / n, vary = got.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1);
  return Array.from({ length: ahead }, (_, i) => { const h = i + 1, off = 1.28 * Math.sqrt(vary * (h + h * h / n)); return { mid: mean * h, low: Math.max(0, mean * h - off), high: mean * h + off }; });
};
window.Analytics = (stats, events, el) => {
  const AHEAD = 30, NS = "http://www.w3.org/2000/svg", num = n => Math.round(n).toLocaleString("en-ZA"), rand = n => "R" + num(n);
  const date = d => new Date(d + "T12:00Z"), day = (d, more) => date(d).toLocaleDateString("en-ZA", { day: "numeric", month: "short", timeZone: "UTC", ...more });
  const plus = (d, n) => new Date(date(d).getTime() + n * 864e5).toISOString().slice(0, 10);
  const svg = (tag, set, words) => { const e = document.createElementNS(NS, tag); for (const k in set) e.setAttribute(k, set[k]); if (words) e.textContent = words; return e; };
  const kinds = { people: ["Passengers", "passengers"], shuttles: ["Shuttle companies", "shuttle companies"], seats: ["Seats asked for", "seats"] };
  const { days, before } = stats, last = days.at(-1).d;
  let kind = "people", span = 90;

  /* Everything about one kind of number */
  const work = k => {
    let sum = before[k]; const real = days.map(x => ({ d: x.d, n: x[k], sum: sum += x[k] }));
    const guess = forecast(real.slice(0, -1).map(x => x.n), AHEAD + 1); // today isn't over, so it's left out
    const base = real.at(-1).sum, from = base - real.at(-1).n;
    return { real, total: base, next: guess && guess.slice(1).map((g, i) => ({ d: plus(last, i + 1), mid: Math.max(base, from + g.mid), low: Math.max(base, from + g.low), high: Math.max(base, from + g.high) })) };
  };
  const steps = top => { const raw = Math.max(top, 4) / 4, p = 10 ** Math.floor(Math.log10(raw)), s = Math.max(1, [1, 2, 5, 10].find(m => m * p >= raw) * p); return [0, 1, 2, 3, 4].map(i => i * s); };

  /* One plot. Points have d, tip and either "sum" (line) or "n" (columns). */
  const plot = (box, { points, next, bars, label }) => {
    const W = Math.max(280, box.clientWidth), H = 250, L = 44, R = 14, T = 16, B = 30, all = [...points, ...(next || [])], value = p => bars ? p.n : p.sum ?? p.mid;
    const ticks = steps(Math.max(...all.map(p => p.high ?? value(p)))), y = v => T + (H - T - B) * (1 - v / ticks.at(-1));
    const slot = (W - L - R) / all.length, x = i => bars ? L + slot * (i + .5) : L + (W - L - R) * (all.length > 1 ? i / (all.length - 1) : .5);
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", tabindex: 0, "aria-label": label }), line = pts => pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)} ${b.toFixed(1)}`).join("");
    for (const t of ticks) s.append(svg("line", { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: t ? "#e6e7e9" : "#8b8f96" }), svg("text", { x: L - 8, y: y(t) + 4, "text-anchor": "end" }, num(t)));
    const shown = Math.min(all.length, W > 560 ? 6 : 3); for (let i = 0; i < shown; i++) { const at = shown > 1 ? Math.round(i * (all.length - 1) / (shown - 1)) : 0; s.append(svg("text", { x: x(at), y: H - 8, "text-anchor": !bars && i === 0 && shown > 1 ? "start" : !bars && i === shown - 1 && shown > 1 ? "end" : "middle" }, day(all[at].d))); }
    if (bars) points.forEach((p, i) => { const w = Math.min(24, slot - 2), h = y(0) - y(p.n), r = Math.min(4, h, w / 2); if (h > 0) s.append(svg("path", { d: `M${x(i) - w / 2} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`, fill: p.part ? "#9a9da3" : "#17191c" })); });
    else {
      const m = points.length - 1, start = [x(m), y(points[m].sum)];
      if (next) s.append(svg("path", { d: line([start, ...next.map((p, i) => [x(m + 1 + i), y(p.high)]), ...next.map((p, i) => [x(m + 1 + i), y(p.low)]).reverse()]) + "Z", fill: "#dcdde0" }), svg("path", { d: line([start, ...next.map((p, i) => [x(m + 1 + i), y(p.mid)])]), fill: "none", stroke: "#17191c", "stroke-width": 2, "stroke-dasharray": "5 5" }));
      s.append(svg("path", { d: line(points.map((p, i) => [x(i), y(p.sum)])), fill: "none", stroke: "#17191c", "stroke-width": 2, "stroke-linejoin": "round" }), svg("circle", { cx: start[0], cy: start[1], r: 5, fill: "#17191c", stroke: "#fff", "stroke-width": 2 }), svg("text", { class: "end", x: start[0] - (m ? 8 : 0), y: start[1] - 10, "text-anchor": m ? "end" : "middle" }, num(points[m].sum)));
    }
    const mark = svg("line", { y1: T, y2: H - B, stroke: "#53575e", visibility: "hidden" }), tip = el("div", "", "tip"); tip.hidden = true; s.append(mark);
    let at = points.length - 1;
    const point = i => { at = Math.max(0, Math.min(all.length - 1, i)); mark.setAttribute("x1", x(at)); mark.setAttribute("x2", x(at)); mark.setAttribute("visibility", "visible"); tip.replaceChildren(...all[at].tip.flatMap((t, j) => j ? [document.createElement("br"), t] : [t])); tip.hidden = false; tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(at) - tip.offsetWidth / 2)) + "px"; };
    const off = () => { tip.hidden = true; mark.setAttribute("visibility", "hidden"); };
    const move = e => { const px = (e.clientX - s.getBoundingClientRect().left) * W / s.getBoundingClientRect().width; point(bars ? Math.floor((px - L) / slot) : Math.round((px - L) / (W - L - R) * (all.length - 1))); };
    s.addEventListener("pointermove", move); s.addEventListener("pointerdown", move); s.addEventListener("pointerleave", off); s.addEventListener("blur", off); s.addEventListener("focus", () => point(at));
    s.addEventListener("keydown", e => { const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (go) { e.preventDefault(); point(at + go); } });
    box.replaceChildren(s, tip);
  };
  const table = (heads, rows) => { const t = el("table"), tr = (cells, tag) => { const r = el("tr"); r.append(...cells.map(c => el(tag, String(c)))); return r; }; t.append(tr(heads, "th"), ...rows.map(r => tr(r, "td"))); return el("div", "", "scroll", t); };
  const numbers = (heads, rows) => el("details", "", "", el("summary", "See the numbers"), table(heads, rows));

  const pick = (choices, now, set) => { const row = el("div", "", "pick"); row.append(...choices.map(([v, t]) => { const b = el("button", t); b.type = "button"; b.setAttribute("aria-pressed", v === now()); b.addEventListener("click", () => { set(v); row.querySelectorAll("button").forEach(o => o.setAttribute("aria-pressed", o === b)); draw(); }); return b; })); return row; };
  const total = el("div", "", "box wide"), weekly = el("div", "", "box");
  const draw = () => {
    const { real, next, total: sum } = work(kind), [title, words] = kinds[kind], end = next?.at(-1), seen = real.slice(-span);
    const chart = el("div", "", "plot"), bars = el("div", "", "plot");
    total.replaceChildren(el("h2", `${title} so far`), el("div", num(sum), "big"),
      el("p", end ? `If the last 4 weeks carry on the same way, you'll have about ${num(end.mid)} by ${day(end.d, { year: "numeric" })}. Likely between ${num(end.low)} and ${num(end.high)}.` : `Not enough yet for a forecast. It starts once there are 14 full days and at least 20 ${words} in the last 4 weeks.`), chart);
    if (next) total.append(el("div", "", "key-row", el("span", "Real"), el("span", "Forecast", "guess"), el("span", "Likely range", "range")));
    total.append(numbers(["Day", "New", "Total"], [...seen].reverse().map(p => [day(p.d), num(p.n), num(p.sum)])));
    // Weeks count back from today, so every full one has 7 days
    const weeks = []; for (let i = real.length; i > 0 && weeks.length < 12; i -= 7) { const w = real.slice(Math.max(0, i - 7), i); weeks.unshift({ d: w[0].d, to: w.at(-1).d, n: w.reduce((a, x) => a + x.n, 0), part: w.length < 7 }); }
    weeks.forEach(w => { w.tip = [`${day(w.d)} to ${day(w.to)}`, `${num(w.n)} new`]; });
    weekly.replaceChildren(el("h2", `New ${words} each week`), el("p", weeks[0].part ? "The grey one isn't a full week." : "Each bar is 7 days, ending today."), bars, numbers(["Week from", "New"], [...weeks].reverse().map(w => [day(w.d), num(w.n)])));
    if (!total.isConnected) return;
    plot(chart, { label: `${title} over time. ${num(sum)} now${end ? `, about ${num(end.mid)} forecast by ${day(end.d)}` : ""}.`, points: seen.map(p => ({ ...p, tip: [day(p.d), `${num(p.sum)} in total, ${num(p.n)} new`] })), next: next?.map(p => ({ ...p, tip: [`${day(p.d)}, forecast`, `About ${num(p.mid)}`, `Likely ${num(p.low)} to ${num(p.high)}`] })) });
    plot(bars, { label: `New ${words} each week`, points: weeks, bars: true });
  };

  /* How far passengers get */
  const first = stats.steps[0].n, path = el("div", "", "box", el("h2", "How far passengers get"), el("p", "Of everyone who confirmed their email."), ...stats.steps.map(s => { const bar = el("i"); bar.style.width = (first ? Math.min(100, s.n / first * 100) : 0) + "%"; return el("div", "", "step", el("div", "", "", el("span", s.step), el("span", first ? `${num(s.n)} (${Math.round(s.n / first * 100)}%)` : "0")), bar); }));

  /* What it could be worth. The price and the share who book are theirs to fill in, because nobody has booked yet. */
  const seats = work("seats"), saved = (() => { try { return JSON.parse(localStorage.getItem("shuttlr-admin-sums")) || {}; } catch { return {}; } })(), result = el("div", "", "result"); result.setAttribute("role", "status");
  const input = (id, words, max) => { const f = Object.assign(el("input"), { id, type: "number", inputMode: "numeric", min: 0, max, value: saved[id] ?? "" }), l = el("label", words); l.htmlFor = id; f.addEventListener("input", sums); return [f, el("div", "", "field", l, f)]; };
  const [price, priceBox] = input("price", "Price of a seat (R)", 10000), [share, shareBox] = input("share", "Share who book (%)", 100), [size, sizeBox] = input("size", "Seats in a shuttle", 80);
  const demand = el("div", "", "box wide");
  function sums() {
    const p = Number(price.value), s = Number(share.value) / 100, z = Number(size.value); try { localStorage.setItem("shuttlr-admin-sums", JSON.stringify({ price: price.value, share: share.value, size: size.value })); } catch {}
    const ok = p > 0 && s > 0 && s <= 1, end = seats.next?.at(-1), worth = n => `${rand(n * s * p)} in fares. Shuttlr's 10% is ${rand(n * s * p * .1)}.`;
    result.replaceChildren(...(ok ? [el("p", `The ${num(seats.total)} seats asked for so far: ${worth(seats.total)}`), ...(end ? [el("p", `By ${day(end.d)}, if requests carry on (about ${num(end.mid)} seats): ${worth(end.mid)}`)] : []), el("small", "Before card fees, refunds and the founding shuttles' free trips.")] : ["Fill in a price and how many people you think will book."]));
    const heads = ["Event", "Seats", ...(z > 0 ? ["Shuttles needed"] : []), ...(ok ? ["Fares", "Our 10%"] : [])];
    demand.replaceChildren(el("h2", "Busiest events"), el("p", ok ? `If ${share.value}% book at ${rand(p)} a seat.` : "Everyone who has asked for a ride."), events.length ? table(heads, events.slice(0, 15).map(e => { const n = ok ? e.seats * s : e.seats; return [e.event, num(e.seats), ...(z > 0 ? [Math.ceil(n / z)] : []), ...(ok ? [rand(n * p), rand(n * p * .1)] : [])]; })) : el("p", "No ride requests yet."));
  }
  const money = el("div", "", "box wide", el("h2", "What it could be worth"), el("p", "A what-if, not real money. Change the numbers to try things out."), el("div", "", "sums", priceBox, shareBox, sizeBox), result);
  sums(); draw();
  const grid = el("div", "", "grid", total, weekly, path, money, demand);
  grid.draw = draw;
  let wait, width = innerWidth; const fit = () => { if (!grid.isConnected) return removeEventListener("resize", fit); if (innerWidth !== width) { width = innerWidth; clearTimeout(wait); wait = setTimeout(draw, 150); } }; addEventListener("resize", fit);
  return [el("h1", "Analytics"), pick(Object.entries(kinds).map(([k, [t]]) => [k, t]), () => kind, v => { kind = v; }), pick([[30, "30 days"], [90, "90 days"], [180, "6 months"]], () => span, v => { span = v; }), grid, el("p", "These count accounts. The waiting list in your Google Sheet isn't included yet.", "small")];
};
if (typeof module !== "undefined") module.exports = { forecast };
