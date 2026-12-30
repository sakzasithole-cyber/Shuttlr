// Lists events from events.json. Tapping one opens its official site.
(() => {
  const $ = id => document.getElementById(id);
  const K = 'stroke="#17191c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
  const ICONS = {
    tent: `<path d="M8 52l4-16 20-19 20 19 4 16z" fill="#fff" ${K}/><path d="M32 17L22 36l-2 16h24l-2-16z" fill="#d9442b" ${K}/><path d="M32 17V7l10 4-10 4" fill="#17191c" ${K}/>`,
    fire: `<path d="M18 54Q6 34 20 22q1 8 6 10Q24 16 38 6q-1 14 10 22 4-3 3-8 13 18 0 34z" fill="#d9442b" ${K}/><path d="M26 54q-4-10 5-16 1 5 4 5 0-7 5-10 1 8 5 11 2 5-1 10z" fill="#ffc629" ${K}/>`,
    stage: `<path d="M8 16h48v36H8z" fill="#17191c"/><path d="M15 46V32M24 46V24M33 46V35M42 46V22M50 46V30" stroke="#ffc629" stroke-width="5"/><path d="M15 16L8 7M49 16l7-9" ${K} stroke="#d9442b"/>`,
    jazz: `<path d="M4 54l9-22 6 5 5-17h22l5 15 5-4 4 23z" fill="#3f7a5f" ${K}/><path d="M22 23q-3-6 4-7 4-5 9-2 6-3 9 2 6 1 3 7z" fill="#fff" ${K}/>`,
    ball: `<circle cx="32" cy="32" r="22" fill="#fff" ${K}/><path d="M32 22l10 7-4 12H26l-4-12zM32 22V11M42 29l11-4M38 41l7 9M26 41l-7 9M22 29l-11-4" fill="#17191c" ${K}/>`,
    bike: `<g fill="none" ${K}><circle cx="17" cy="41" r="11" fill="#fff"/><circle cx="47" cy="41" r="11" fill="#fff"/><path d="M17 41l9-19h15l6 19M26 22l7 19H17M33 41l8-19M22 18h8M41 22l-2-7h7"/></g>`,
    run: `<path d="M12 56V8" ${K}/><path d="M13 10h40v27H13z" fill="#fff" ${K}/><path d="M13 10h10v9H13zM33 10h10v9H33zM23 19h10v9H23zM43 19h10v9H43zM13 28h10v9H13zM33 28h10v9H33z" fill="#17191c"/>`,
    food: `<path d="M12 24h40l-5 30H17z" fill="#fff" ${K}/><path d="M22 24l3 30M42 24l-3 30" stroke="#d9442b" stroke-width="5"/><path d="M12 24q0-9 10-9 4-8 12-5 8-3 10 5 9 0 8 9z" fill="#d9442b" ${K}/>`,
    rugby: `<g transform="rotate(-35 32 32)"><ellipse cx="32" cy="32" rx="25" ry="15" fill="#fff" ${K}/><path d="M20 32h24M25 28v8M32 28v8M39 28v8" ${K}/></g>`,
    flag: `<path d="M14 56V10" ${K}/><path d="M14 11h38v26H14z" fill="#fff" ${K}/><path d="M14 11h9.500v8.700H14zM33 11h9.500v8.700H33zM23.500 19.700H33v8.600h-9.500zM42.500 19.700H52v8.600h-9.500zM14 28.300h9.500V37H14zM33 28.300h9.500V37H33z" fill="#17191c"/>`,
    cricket: `<path d="M34 55V20M42 55V20M50 55V20M33 18h18" ${K}/><path d="M10 48l17-24 7 5-17 24z" fill="#fff" ${K}/><path d="M30 26l8-12" ${K} stroke-width="5"/><circle cx="14" cy="16" r="6" fill="#d9442b" ${K}/>`,
    mic: `<path d="M27 32L12 54q-3 3-5 1t1-5l19-18" fill="#d9442b" ${K}/><circle cx="38" cy="22" r="15" fill="#fff" ${K}/><path d="M27 12l22 21M38 7l14 14M25 21l14 15" ${K} stroke-width="2"/>`,
    golf: `<path d="M28 52V8" ${K}/><path d="M28 9l24 9-24 9z" fill="#d9442b" ${K}/><path d="M8 55q20-9 48 0z" fill="#3f7a5f" ${K}/><circle cx="44" cy="48" r="5" fill="#fff" ${K}/>`,
    comic: `<path d="M32 6l6 11 12-5-2 13 12 5-11 7 4 13-13-2-7 12-6-12-14 3 4-13-11-8 12-5-3-13 12 5z" fill="#ffc629" ${K}/><path d="M32 22v14M32 43v1" ${K} stroke-width="6"/>`,
    horse: `<path d="M16 55q0-16 10-22l-11 4-6-7 17-15 3-8 6 6q17 5 17 24v18z" fill="#fff" ${K}/><path d="M36 14q16 6 16 41h-9q2-22-7-30z" fill="#d9442b" ${K}/><circle cx="27" cy="22" r="2" fill="#17191c"/>`
  };
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const parts = iso => { const [y, m, d] = iso.split("-").map(Number); return { y, m: MONTHS[m - 1], d, day: DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] }; };
  const when = e => {
    if (!e.start) return e.when;
    const a = parts(e.start), b = parts(e.end);
    if (e.start === e.end) return `${a.day} ${a.d} ${a.m}`;
    return a.m === b.m ? `${a.day} ${a.d} to ${b.day} ${b.d} ${b.m}` : `${a.day} ${a.d} ${a.m} to ${b.day} ${b.d} ${b.m}`;
  };
  // Today's date in South Africa, wherever the phone is
  const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

  let events = [], type = "All";
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

  const icon = name => {
    const art = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    art.setAttribute("viewBox", "0 0 64 64"); art.setAttribute("aria-hidden", "true");
    art.innerHTML = ICONS[name] || ICONS.tent;
    return art;
  };
  // Tapping a row opens the official site. The Ride button asks for a shuttle.
  const row = (e, short) => {
    const li = make("li", "event"), info = make("div"), h = make("h3"), a = make("a", "", e.name);
    a.href = e.site; a.target = "_blank"; a.rel = "noopener";
    a.append(make("span", "hide", ", official site, opens in a new tab"));
    h.append(a);
    const where = e.region === "Several" || e.place.includes(e.region) ? e.place : `${e.place}, ${e.region}`;
    info.append(h, make("p", "when", when(e)), make("p", "where", where));
    if (e.note && short !== true) info.append(make("p", "note", e.note));
    const site = make("span", "site", "Official site"), ride = make("a", "ride", "Ride");
    site.setAttribute("aria-hidden", "true"); info.append(site);
    ride.href = "#ride/" + encodeURIComponent(e.name);
    ride.setAttribute("aria-label", `Ask for a ride to ${e.name}`);
    li.append(icon(e.icon), info, ride);
    return li;
  };

  const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const render = () => {
    const words = plain($("find").value).split(/\s+/).filter(Boolean);
    const shown = events.filter(e => (type === "All" || e.type === type) && (!area || e.region === area || e.region === "Several") &&
      words.every(w => plain([e.name, e.place, e.region, e.type, e.start ? parts(e.start).m : e.when].join(" ")).includes(w)));
    const out = $("list");
    out.replaceChildren();
    $("count").textContent = `${shown.length} ${shown.length === 1 ? "event" : "events"}`;
    if (mode === "calendar" && shown.some(e => e.start)) return calendar(shown, out);
    if (mode === "map" && shown.length) return showMap(shown, out, row);
    const groups = new Map();
    for (const e of shown) {
      const key = !e.start ? "Dates to be announced" : e.start < today ? "On now" : `${parts(e.start).m} ${parts(e.start).y}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    for (const [title, list] of groups) {
      const ul = make("ul"); ul.append(...list.map(e => row(e)));
      out.append(make("h2", "", title), ul);
    }
    if (!shown.length) {
      const p = make("p", "empty", "We don't have that one yet. "), a = make("a", "", "Add your event");
      const text = $("find").value.trim();
      a.href = text ? "#ride/" + encodeURIComponent(text) : "#add";
      p.append(a, " and we'll look into it."); out.append(p);
    } else {
      const a = make("a", "drive"), s = make("span", "", "Tell us and we'll look into it.");
      a.href = "#add"; s.prepend(make("b", "", "Can't find your event?")); a.append(s); out.append(a);
    }
  };

  /* The calendar: yellow days have something on. Tap one to see what. */
  let area = "", mode = "list", month = "", day = "";
  try { area = localStorage.getItem("shuttlr-area") || ""; } catch {}
  const shift = (m, by) => { const [y, n] = m.split("-").map(Number); return new Date(Date.UTC(y, n - 1 + by, 1)).toISOString().slice(0, 7); };
  const calendar = (shown, out) => {
    const dated = shown.filter(e => e.start), now = today.slice(0, 7);
    const first = [dated[0].start.slice(0, 7), now].sort()[1], last = dated.map(e => e.end.slice(0, 7)).sort().pop();
    if (!month || month < now || month > last) { month = first; day = ""; }
    const on = d => dated.filter(e => e.start <= d && e.end >= d);
    // A tournament that runs for weeks would colour every day, so it's only in the month's list
    const long = e => (Date.parse(e.end) - Date.parse(e.start)) / 864e5 > 14;
    const bar = make("div", "month"), title = make("h2", "", `${parts(month + "-01").m} ${month.slice(0, 4)}`);
    title.setAttribute("aria-live", "polite");
    const arrow = (label, by, off) => {
      const b = make("button", "", by < 0 ? "\u2039" : "\u203a"); b.type = "button"; b.setAttribute("aria-label", label); b.disabled = off;
      b.addEventListener("click", () => {
        month = shift(month, by); day = ""; render();
        const again = out.querySelector(`[aria-label="${label}"]`); (again.disabled ? out.querySelector(".month button:enabled") : again)?.focus();
      });
      return b;
    };
    bar.append(arrow("Previous month", -1, month <= now), title, arrow("Next month", 1, month >= last));
    const grid = make("div", "days");
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) { const s = make("span", "", d); s.setAttribute("aria-hidden", "true"); grid.append(s); }
    const [y, m] = month.split("-").map(Number), blank = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    for (let d = 1; d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); d++) {
      const iso = `${month}-${String(d).padStart(2, "0")}`, n = iso < today ? 0 : on(iso).filter(e => !long(e)).length, b = make("button", iso === today ? "today" : "", String(d));
      if (d === 1) b.style.gridColumnStart = blank + 1;
      b.type = "button"; b.disabled = !n; b.dataset.day = iso; b.setAttribute("aria-pressed", iso === day);
      b.setAttribute("aria-label", `${d} ${parts(iso).m}, ${n || "no"} ${n === 1 ? "event" : "events"}`);
      if (n > 1) b.append(make("i", "", String(n)));
      b.addEventListener("click", () => { day = day === iso ? "" : iso; render(); out.querySelector(`[data-day="${iso}"]`).focus(); });
      grid.append(b);
    }
    const list = day ? on(day) : dated.filter(e => e.start.slice(0, 7) <= month && e.end.slice(0, 7) >= month && e.end >= today), ul = make("ul");
    ul.append(...list.map(e => row(e)));
    const p = day ? parts(day) : null;
    out.append(bar, grid, make("h2", "", p ? `${p.day} ${p.d} ${p.m}` : `All of ${parts(month + "-01").m}`), list.length ? ul : make("p", "empty", "Nothing here this month. Try the next one."));
  };
  $("area").addEventListener("change", () => {
    area = $("area").value; month = day = "";
    try { localStorage.setItem("shuttlr-area", area); } catch {}
    render();
  });
  document.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => {
    mode = b.dataset.mode; document.querySelectorAll("[data-mode]").forEach(x => x.setAttribute("aria-pressed", x === b)); render();
  }));

  const start = async () => {
    try {
      const res = await fetch("/app/events.json");
      if (!res.ok) throw new Error(res.status);
      events = (await res.json()).events
        .filter(e => /^https:\/\//.test(e.site) && (!e.start || e.end >= today))
        .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));
    } catch (err) {
      console.error(err);
      const p = make("p", "empty", "We couldn't load the events. "), b = make("button", "", "Try again");
      b.addEventListener("click", start); p.append(b); $("list").replaceChildren(p);
      return;
    }
    const areas = [...new Set(events.map(e => e.region))].filter(r => r !== "Several").sort();
    if (!areas.includes(area)) area = "";
    $("area").replaceChildren(new Option("All areas", ""), ...areas.map(r => new Option(r, r))); $("area").value = area;
    const types = ["All", ...new Set(events.map(e => e.type))];
    $("filters").replaceChildren(...types.map(t => {
      const b = make("button", "", t); b.type = "button"; b.setAttribute("aria-pressed", t === type);
      b.addEventListener("click", () => { type = t; for (const x of $("filters").children) x.setAttribute("aria-pressed", x === b); render(); });
      return b;
    }));
    $("tiles").replaceChildren(...[["Music", "stage"], ["Sport", "ball"], ["Arts", "tent"]].map(([t, art]) => {
      const b = make("button"); b.type = "button"; b.append(icon(art), t);
      b.addEventListener("click", () => { [...$("filters").children].find(x => x.textContent === t).click(); location.hash = "events"; });
      return b;
    }));
    // Bushfire leads, then whatever is soonest
    const lead = events.filter(e => e.name === "MTN Bushfire");
    $("soon").replaceChildren(...[...lead, ...events.filter(e => !lead.includes(e))].slice(0, 4).map(e => row(e, true)));
    render(); view();
  };
  $("find").addEventListener("input", () => {
    if ($("find").value.trim() && location.hash !== "#events") history.replaceState(null, "", "#events"), view(true);
    month = day = "";
    render();
  });
  // Results are already showing: the button puts the keyboard away, or opens it if nothing's typed
  $("search").addEventListener("submit", e => {
    e.preventDefault();
    if (!$("find").value.trim()) return $("find").focus();
    $("find").blur();
  });
  document.addEventListener("touchstart", () => {}, { passive: true }); // iPhones need this to show presses

  /* The bus: friends in the windows, the event's scene behind it */
  const SVG = (tag, attrs, to) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) n.setAttribute(k, attrs[k]); to.append(n); return n; };
  const stage = $("stage"), scene = document.querySelector(".scene"), form = document.querySelector("form[data-type]"), f = form.elements;
  for (let i = 0; i < 5; i++) SVG("path", { class: "window", d: `M${i * 71} 0h${i === 4 ? 52 : 64}${i === 4 ? "l14 50h-66" : "v50h-64"}z` }, $("glass"));
  const SKIN = ["#8d5a3b", "#c68c5f", "#6f432a", "#e0ab82", "#a86f47"], WEAR = ["#d9442b", "#ffc629", "#fff", "#5f9f80", "#6f86d6"];
  const seat = n => {
    const box = $("heads"), want = Math.max(0, Math.min(15, Math.floor(n) || 0));
    while (box.children.length > want) box.lastChild.remove();
    for (let i = box.children.length; i < want; i++) {
      const x = (4 - i % 5) * 71 + 13 + Math.floor(i / 5) * 18, g = SVG("g", { class: "head" }, box);
      SVG("path", { d: `M${x - 9} 50v-9q0-10 9-10t9 10v9z`, fill: WEAR[(i * 2 + Math.floor(i / 5)) % 5], stroke: "#17191c" }, g);
      SVG("circle", { cx: x, cy: 22, r: 8.5, fill: SKIN[(i + Math.floor(i / 5) * 2) % 5], stroke: "#17191c" }, g);
      if ((i + Math.floor(i / 5)) % 3 === 0) SVG("path", { d: `M${x - 9} 19q0-10 9-10t9 10h6v3h-24z`, fill: WEAR[(i + 1) % 5] }, g);
      else SVG("path", { d: `M${x - 9} 21q-1-14 9-14t9 14q-9-7-18 0z`, fill: "#33241b" }, g);
    }
  };
  const PLACES = [[/bush\s*fire|afrikaburn/i, "bushfire"], [/ultra|delicious|kunye|milk|purified|soundset|wav/i, "ultra"], [/jazz/i, "jazz"], [/derby|cricket|rugby|marathon|cycle|july|match|sa20|\bv\b/i, "match"]];
  const dress = (name, people, night) => {
    const hit = PLACES.find(([re]) => re.test(name)), place = hit ? hit[1] : "festival";
    if (scene.dataset.place !== place) { scene.dataset.place = place; scene.classList.remove("popped"); scene.getBoundingClientRect(); scene.classList.add("popped"); }
    seat(people);
    [stage, scene, stage.parentNode].forEach(n => n.classList.toggle("night", !!night));
  };
  const hop = () => { $("bus").classList.remove("hop"); $("bus").getBoundingClientRect(); $("bus").classList.add("hop"); };
  let audio;
  $("horn").addEventListener("click", () => {
    hop();
    requestAnimationFrame(() => setTimeout(() => {
      const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
      audio = audio || new Ctx(); audio.resume();
      [0, .17].forEach((at, i) => [415, 523].forEach(hz => {
        const osc = audio.createOscillator(), vol = audio.createGain(), t = audio.currentTime + at, end = t + (i ? .26 : .1);
        osc.type = "sawtooth"; osc.frequency.value = hz;
        vol.gain.setValueAtTime(0, t); vol.gain.linearRampToValueAtTime(.05, t + .01); vol.gain.setValueAtTime(.05, end); vol.gain.linearRampToValueAtTime(0, end + .03);
        osc.connect(vol).connect(audio.destination); osc.start(t); osc.stop(end + .05);
      }));
    }));
  });

  /* 1, 2, 3 and go */
  const slides = document.querySelector(".slides"), dots = [...document.querySelectorAll(".dots button:not(.next)")], next = document.querySelector(".next");
  let at = 0, moving = 0;
  const act = () => { $("find").placeholder = at ? "MTN Bushfire" : "Where to?"; dress(at ? "MTN Bushfire" : "", at ? 9 : 3, at === 2); };
  const mark = i => {
    if (i === at) return;
    at = i; act(); if (i) hop();
    dots.forEach((d, n) => n === i ? d.setAttribute("aria-current", "step") : d.removeAttribute("aria-current"));
    next.textContent = i === 2 ? "Go" : "Next";
  };
  const go = i => { mark(i); moving = Date.now(); slides.scrollTo({ left: i * slides.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  dots.forEach((d, i) => d.addEventListener("click", () => go(i)));
  next.addEventListener("click", () => { if (at < 2) go(at + 1); else location.hash = "events"; });
  slides.addEventListener("scroll", () => { if (slides.clientWidth && Date.now() - moving > 600) mark(Math.round(slides.scrollLeft / slides.clientWidth)); }, { passive: true });

  playSlides(document.querySelector(".steps"), () => { if (at < 2) go(at + 1); return at < 2; });

  /* Requesting a ride */
  const trip = () => {
    dress(f.event.value, f.people.value);
    $("find").placeholder = f.event.value.trim() || "Where to?";
    const e = events.find(x => x.name === f.event.value.trim());
    $("official").hidden = !e; if (e) $("official").href = e.site;
  };
  [f.event, f.people].forEach(x => x.addEventListener("input", trip));
  const step = by => { f.people.value = Math.max(1, Math.min(60, (parseInt(f.people.value, 10) || 0) + by)); trip(); };
  $("less").addEventListener("click", () => step(-1)); $("more").addEventListener("click", () => step(1));
  const mine = async () => {
    const show = rides => {
      if (rides.length) return $("mine").replaceChildren(...rides.map(r => {
        const n = make("div", "mine"); n.append(make("b", "", r.event), make("span", "", `${r.people} ${r.people === "1" ? "person" : "people"} from ${r.from}. You're on the waiting list. We'll contact you when bookings open.`)); return n;
      }));
      const a = make("a", "go", "Find an event"); a.href = "#events";
      $("mine").replaceChildren(make("p", "empty", "You haven't joined a waiting list yet. The rides you ask for will show here."), a);
    };
    $("verify").hidden = true;
    if (ShuttlrDb.signedIn()) ShuttlrDb.me().then(me => {
      const words = { unverified: ["You're not verified yet", "Do it now, or before your first booking.", "Get verified"], in_use: ["Your ID number is already in use", "Fix it or get help to carry on.", "Sort it out"], blocked: ["Your account is blocked", "See what you can do about it.", "Open"] }[me?.status];
      if (words) $("verify").querySelectorAll("b, i, .ride").forEach((e, i) => { e.textContent = words[i]; });
      $("verify").hidden = !words;
    }).catch(console.error);
    if (ShuttlrDb.signedIn()) $("mine").replaceChildren(make("p", "empty", "Getting your rides…"));
    try { show(await ShuttlrDb.rides()); }
    catch (err) { console.error(err); $("mine").replaceChildren(make("p", "empty", "We couldn't get your rides. Check your connection and open this page again.")); }
  };

  /* Which screen is showing */
  const view = keep => {
    const [screen, ...rest] = location.hash.slice(1).split("/"), name = screen === "add" ? "ride" : screen;
    const now = document.querySelector(`[data-view="${CSS.escape(name)}"]`) ? name : "home";
    document.querySelectorAll("[data-view]").forEach(v => { v.hidden = v.dataset.view !== now; });
    document.querySelectorAll("[data-tab]").forEach(t => t.dataset.tab === now || (now === "ride" && t.dataset.tab === "events") ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current"));
    if (now !== "ride") $("find").placeholder = "Where to?";
    if (now === "home") act();
    if (now === "events") dress($("find").value, 6);
    if (now === "rides") { mine(); dress("", 3); }
    if (now === "play") dress("", 3);
    if (now === "ride") {
      let text = ""; try { text = decodeURIComponent(rest.join("/")); } catch {}
      if (text) { f.event.value = text.slice(0, 120); f.event.dispatchEvent(new Event("input")); }
      document.querySelector("[data-form]").hidden = false; $("done").hidden = true;
      if (screen === "add") form.dispatchEvent(new Event("addevent"));
      trip();
    }
    if (keep !== true) scrollTo(0, 0);
  };
  addEventListener("hashchange", view);
  view(); start();

  /* Adding it to the home screen */
  let prompt;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; $("install").hidden = false; });
  $("install").addEventListener("click", async () => { if (!prompt) return; prompt.prompt(); await prompt.userChoice; prompt = null; $("install").hidden = true; });
  addEventListener("appinstalled", () => { $("install").hidden = true; });
  if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) $("ios").hidden = false;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/app/sw.js").catch(console.error);
})();
