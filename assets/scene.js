// The hero van: friends fill the windows, the scene follows the event, and it hoots.
(() => {
  const van = document.querySelector(".van");
  const form = document.querySelector("form[data-type]");
  if (!van) return;
  const event = form && form.elements.event, people = form && form.elements.people;
  const heads = van.querySelector(".heads");
  const NS = "http://www.w3.org/2000/svg", SEATS = 15;
  const skin = ["#8d5a3b", "#c68c5f", "#6f432a", "#e0ab82", "#a86f47"];
  const wear = ["#d9442b", "#ffc629", "#ffffff", "#5f9f80", "#6f86d6"];

  const el = (name, attrs, parent) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    parent.append(n);
    return n;
  };
  const seat = count => {
    const want = Math.max(0, Math.min(SEATS, Math.floor(count) || 0));
    while (heads.children.length > want) heads.lastChild.remove();
    for (let i = heads.children.length; i < want; i++) {
      // Fill from the front, one seat per window at a time
      const x = 50 + (2 - i % 3) * 122 + 11 + Math.floor(i / 3) * 22;
      const g = el("g", { class: "head" }, heads);
      el("path", { d: `M${x - 10} 132v-9q0-10 10-10t10 10v9z`, fill: wear[(i * 2) % 5] , stroke: "#17191c" }, g);
      el("circle", { cx: x, cy: 101, r: 9, fill: skin[i % 5], stroke: "#17191c" }, g);
      if ((i + Math.floor(i / 3)) % 3 === 0) el("path", { d: `M${x - 10} 98q0-11 10-11t10 11h6v3h-26z`, fill: wear[(i + 1) % 5] }, g); // cap
      else el("path", { d: `M${x - 9} 99q-2-${i % 2 ? 18 : 13} 9-${i % 2 ? 18 : 13}t9 ${i % 2 ? 18 : 13}q-9-7-18 0z`, fill: "#33241b" }, g); // hair
    }
  };

  const places = [
    [/bush\s*fire/i, "bushfire"], [/ultra|electronic|edm|techno|house|kunye|milk|purified|soundset|wav/i, "ultra"], [/jazz/i, "jazz"],
    [/derby|match|rugby|soccer|football|cricket|bok|chiefs|pirates|bafana|proteas|sa20|\bv\b/i, "match"]
  ];
  const setPlace = (name = event.value) => {
    const found = places.find(([re]) => re.test(name));
    const place = found ? found[1] : "festival";
    if ((van.dataset.place || "festival") === place) return;
    van.dataset.place = place;
    van.classList.remove("popped"); van.getBoundingClientRect(); van.classList.add("popped");
  };

  let audio;
  const hop = () => { van.classList.remove("hop"); van.getBoundingClientRect(); van.classList.add("hop"); };
  const hoot = () => {
    hop();
    // Starting sound can stall a phone, so let the van move first
    requestAnimationFrame(() => setTimeout(sound));
  };
  const sound = () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio = audio || new Ctx();
    audio.resume();
    // Two quick taps of a two-note horn
    [0, .17].forEach((at, i) => [415, 523].forEach(hz => {
      const osc = audio.createOscillator(), vol = audio.createGain(), t = audio.currentTime + at, end = t + (i ? .26 : .1);
      osc.type = "sawtooth"; osc.frequency.value = hz;
      vol.gain.setValueAtTime(0, t); vol.gain.linearRampToValueAtTime(.05, t + .01);
      vol.gain.setValueAtTime(.05, end); vol.gain.linearRampToValueAtTime(0, end + .03);
      osc.connect(vol).connect(audio.destination); osc.start(t); osc.stop(end + .05);
    }));
  };

  const controls = document.querySelector(".controls");
  controls.hidden = false;
  controls.addEventListener("click", e => {
    const act = e.target.dataset.do;
    if (act === "hoot") hoot();
    if (act === "night") e.target.setAttribute("aria-pressed", van.classList.toggle("night"));
    if (act === "friend") addFriend();
  });
  van.querySelector(".ride").addEventListener("click", hoot);

  // When the last seat fills, the shuttle hoots and drives off, and an empty one pulls in.
  // The group size in the form keeps counting: friend 16 is the first in shuttle two.
  const full = document.querySelector(".full"), board = van.querySelector(".board");
  let left = 0, adding = false, leaving = false, busy = false;
  const onBoard = () => { const n = Math.floor(people.value) || 0; return n === left ? 0 : n && (n - 1) % SEATS + 1; };
  const fill = () => {
    if (!adding) { left = 0; full.textContent = ""; }
    if (!leaving) seat(onBoard());
  };
  const addFriend = () => {
    const before = parseInt(people.value, 10) || 0, n = Math.min(+people.max, before + 1), wasFull = !busy && heads.children.length === SEATS;
    if (n === before) { full.textContent = `${n} is the most`; return; }
    people.value = n;
    adding = true; if (!wasFull) people.dispatchEvent(new Event("input")); adding = false;
    if (!busy && (wasFull || n % SEATS === 0)) driveOff();
  };
  const smoke = () => {
    const cloud = el("g", { class: "smoke" }, van);
    for (let i = 0; i < 16; i++) {
      // Each puff appears as the back of the shuttle passes it
      const x = i < 4 ? 4 + i * 16 : (i - 3) * 58, puff = el("circle", { cx: x, cy: 272 - i * 37 % 46, r: 26 + i * 17 % 26 }, cloud);
      puff.style.animationDelay = (i < 4 ? i * .1 : .3 + Math.sqrt(x / 820) * .95) + "s";
    }
    setTimeout(() => cloud.remove(), 2600);
  };
  const driveOff = () => {
    const n = +people.value, done = () => { left = n - n % SEATS; full.textContent = `Shuttle ${left / SEATS} is full`; };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { done(); return seat(onBoard()); }
    busy = leaving = true;
    board.textContent = "Full. Let's go!";
    setTimeout(hoot, 350);
    setTimeout(() => { done(); smoke(); van.classList.add("leaving"); }, 900);
    setTimeout(() => {
      leaving = false;
      board.textContent = event.value.trim() ? event.value.trim().slice(0, 24) : "Where to?";
      seat(onBoard());
      van.classList.remove("leaving", "hop"); // it drives in the same way as when the page opens
    }, 2900);
    setTimeout(() => { busy = false; if (heads.children.length === SEATS) driveOff(); }, 4500);
  };

  if (event) {
    event.addEventListener("input", () => setPlace());
    document.querySelectorAll("[data-event]").forEach(b => b.addEventListener("click", () => setPlace()));
    people.addEventListener("input", fill);
    setPlace(); seat(people.value);
    steps();
  } else seat(SEATS); // operators see a full van

  // The three slides: swipe, or tap 1, 2, 3. The van acts out each one.
  function steps() {
    const slides = document.querySelector(".slides"), dots = document.querySelector(".dots");
    const [...buttons] = dots.querySelectorAll("button:not(.next)"), next = dots.querySelector(".next");
    let at = 0;
    const act = i => {
      const mine = event.value.trim();
      const name = mine || (i ? "MTN Bushfire" : "");
      setPlace(name);
      if (!mine) board.textContent = name || "Where to?";
      if (!leaving) seat(i ? Math.max(onBoard(), 8) : onBoard());
      van.classList.toggle("night", i === 2);
      if (i) hop();
    };
    const mark = i => {
      if (i === at) return;
      at = i;
      buttons.forEach((b, n) => n === i ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current"));
      next.textContent = i === 2 ? "Go" : "Next";
      act(i);
    };
    const go = i => { mark(i); slides.scrollTo({ left: i * slides.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); moving = Date.now(); };
    let moving = 0, wait;
    dots.hidden = false;
    buttons.forEach((b, i) => b.addEventListener("click", () => go(i)));
    next.addEventListener("click", () => {
      if (at < 2) return go(at + 1);
      document.getElementById("register").scrollIntoView();
      form.elements.name.focus({ preventScroll: true });
    });
    slides.addEventListener("scroll", () => {
      if (Date.now() - moving < 600) return; // our own scrolling, already marked
      cancelAnimationFrame(wait);
      wait = requestAnimationFrame(() => mark(Math.round(slides.scrollLeft / slides.clientWidth)));
    }, { passive: true });
    playSlides(document.querySelector(".steps"), () => { if (at < 2) go(at + 1); return at < 2; });
    addEventListener("resize", () => slides.scrollTo({ left: at * slides.clientWidth }));
    // Typing in the form puts the van back to what the rider chose
    [event, people].forEach(f => f.addEventListener("input", () => { setPlace(); fill(); van.classList.remove("night"); }));
  }
})();
