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
    [/bush\s*fire/i, "bushfire"], [/ultra|electronic|edm|techno|house/i, "ultra"], [/jazz/i, "jazz"],
    [/derby|match|rugby|soccer|football|cricket|bok|chiefs|pirates|bafana|proteas/i, "match"]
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
    if (act === "friend") {
      people.value = Math.min(+people.max, (parseInt(people.value, 10) || 0) + 1);
      people.dispatchEvent(new Event("input"));
    }
  });
  van.querySelector(".ride").addEventListener("click", hoot);

  if (event) {
    event.addEventListener("input", () => setPlace());
    document.querySelectorAll("[data-event]").forEach(b => b.addEventListener("click", () => setPlace()));
    people.addEventListener("input", () => seat(people.value));
    setPlace(); seat(people.value);
    steps();
  } else seat(SEATS); // operators see a full van

  // The three slides: swipe, or tap 1, 2, 3. The van acts out each one.
  function steps() {
    const slides = document.querySelector(".slides"), dots = document.querySelector(".dots");
    const [...buttons] = dots.querySelectorAll("button:not(.next)"), next = dots.querySelector(".next");
    const board = van.querySelector(".board");
    let at = 0;
    const act = i => {
      const mine = event.value.trim();
      const name = mine || (i ? "MTN Bushfire" : "");
      setPlace(name);
      if (!mine) board.textContent = name || "Where to?";
      seat(i ? Math.max(people.value, 8) : people.value);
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
    [event, people].forEach(f => f.addEventListener("input", () => { setPlace(); seat(people.value); van.classList.remove("night"); }));
  }
})();
