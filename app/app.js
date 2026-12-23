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
    cricket: `<path d="M34 55V20M42 55V20M50 55V20M33 18h18" ${K}/><path d="M10 48l17-24 7 5-17 24z" fill="#fff" ${K}/><path d="M30 26l8-12" ${K} stroke-width="5"/><circle cx="14" cy="16" r="6" fill="#d9442b" ${K}/>`,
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

  const row = e => {
    const li = make("li", "event");
    const art = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    art.setAttribute("viewBox", "0 0 64 64"); art.setAttribute("aria-hidden", "true");
    art.innerHTML = ICONS[e.icon] || ICONS.tent;
    const info = make("div"), h = make("h3"), a = make("a", "", e.name);
    a.href = e.site; a.target = "_blank"; a.rel = "noopener";
    a.append(make("span", "hide", ", official site, opens in a new tab"));
    h.append(a);
    const where = e.region === "Several" || e.place.includes(e.region) ? e.place : `${e.place}, ${e.region}`;
    info.append(h, make("p", "when", when(e)), make("p", "where", where));
    if (e.note) info.append(make("p", "note", e.note));
    const acts = make("div", "acts"), site = make("span", "site", "Official site"), ride = make("a", "ride", "I want a ride");
    site.setAttribute("aria-hidden", "true");
    ride.href = `/?event=${encodeURIComponent(e.name)}&utm_source=app#register`;
    ride.setAttribute("aria-label", `I want a ride to ${e.name}`);
    acts.append(site, ride);
    li.append(art, info, acts);
    return li;
  };

  const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const render = () => {
    const words = plain($("find").value).split(/\s+/).filter(Boolean);
    const shown = events.filter(e => (type === "All" || e.type === type) &&
      words.every(w => plain([e.name, e.place, e.region, e.type, e.start ? parts(e.start).m : e.when].join(" ")).includes(w)));
    const out = $("list");
    out.replaceChildren();
    const groups = new Map();
    for (const e of shown) {
      const key = !e.start ? "Dates to be announced" : e.start < today ? "On now" : `${parts(e.start).m} ${parts(e.start).y}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    for (const [title, list] of groups) {
      const ul = make("ul"); ul.append(...list.map(row));
      out.append(make("h2", "", title), ul);
    }
    if (!shown.length) {
      const p = make("p", "empty", "We don't have that one yet. "), a = make("a", "", "Tell us where you want to go");
      const text = $("find").value.trim();
      a.href = `/?${text ? "event=" + encodeURIComponent(text) + "&" : ""}utm_source=app#register`;
      p.append(a, " and we'll look at adding a shuttle."); out.append(p);
    }
    $("count").textContent = `${shown.length} ${shown.length === 1 ? "event" : "events"}`;
  };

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
    const types = ["All", ...new Set(events.map(e => e.type))];
    $("filters").replaceChildren(...types.map(t => {
      const b = make("button", "", t); b.type = "button"; b.setAttribute("aria-pressed", t === type);
      b.addEventListener("click", () => { type = t; for (const x of $("filters").children) x.setAttribute("aria-pressed", x === b); render(); });
      return b;
    }));
    render();
  };
  $("find").addEventListener("input", render);
  // Results are already showing: the button puts the keyboard away, or opens it if nothing's typed
  $("search").addEventListener("submit", e => {
    e.preventDefault();
    if (!$("find").value.trim()) return $("find").focus();
    $("find").blur(); $("list").scrollIntoView({ block: "start" });
  });
  document.addEventListener("touchstart", () => {}, { passive: true }); // iPhones need this to show presses
  start();

  /* Adding it to the home screen */
  let prompt;
  addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; $("install").hidden = false; });
  $("install").addEventListener("click", async () => { if (!prompt) return; prompt.prompt(); await prompt.userChoice; prompt = null; $("install").hidden = true; });
  addEventListener("appinstalled", () => { $("install").hidden = true; });
  if (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone) $("ios").hidden = false;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/app/sw.js").catch(console.error);
})();
