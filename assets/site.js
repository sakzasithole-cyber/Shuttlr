(() => {
  const cfg = window.SHUTTLR || {};
  document.addEventListener("touchstart", () => {}, { passive: true }); // iPhones need this to show presses

  /* Slides move along by themselves once, until someone takes over. `next` returns false at the end. */
  window.playSlides = (box, next) => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer;
    const seen = new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (e.isIntersecting) timer = setInterval(() => { if (!document.hidden && !next()) stop(); }, 4500);
    }, { threshold: .8 });
    const stop = () => { clearInterval(timer); seen.disconnect(); };
    ["pointerdown", "keydown", "focusin"].forEach(t => box.addEventListener(t, stop));
    box.addEventListener("wheel", e => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) stop(); }, { passive: true });
    document.addEventListener("focusin", e => { if (e.target.matches("input, select, textarea")) stop(); });
    document.addEventListener("input", stop);
    seen.observe(box);
  };

  /* Contact details, shown only once they are filled in */
  document.querySelectorAll("[data-contact]").forEach(el => {
    if (!cfg.contactEmail) return;
    const a = document.createElement("a");
    a.href = "mailto:" + cfg.contactEmail;
    a.textContent = cfg.contactEmail;
    el.replaceChildren(a);
  });
  document.querySelectorAll("[data-social]").forEach(el => {
    for (const [name, url] of Object.entries(cfg.social || {})) {
      if (!/^https:\/\//.test(url)) continue;
      const a = document.createElement("a");
      a.href = url; a.textContent = name; a.rel = "noopener";
      el.append(a);
    }
  });

  /* Remember which ad or post brought someone here, across pages in this visit */
  const query = new URLSearchParams(location.search);
  let source = {};
  try { source = JSON.parse(sessionStorage.getItem("shuttlr-source")) || {}; } catch {}
  if (query.has("utm_source") || !Object.keys(source).length) {
    source = {
      source: query.get("utm_source") || (location.pathname.startsWith("/app/") ? "app" : ""),
      medium: query.get("utm_medium") || "",
      campaign: query.get("utm_campaign") || "",
      referrer: document.referrer && new URL(document.referrer).host !== location.host ? document.referrer : ""
    };
    try { sessionStorage.setItem("shuttlr-source", JSON.stringify(source)); } catch {}
  }

  const form = document.querySelector("form[data-type]");
  if (!form) return;

  /* The board on the van shows the event, or the operator's company, as it's typed */
  const eventInput = form.elements.event;
  const boardInput = eventInput || form.elements.company;
  const board = document.querySelector(".board");
  const blank = board ? board.textContent : "";
  const showBoard = () => {
    if (!board) return;
    const text = boardInput.value.trim() || blank;
    board.textContent = text.length > 24 ? text.slice(0, 23).trimEnd() + "…" : text;
  };
  boardInput.addEventListener("input", showBoard);
  if (eventInput) {
    // Ad links can preselect an event: shuttlr.co.za/?event=Ultra%20Cape%20Town
    if (query.get("event")) eventInput.value = query.get("event").slice(0, 120);
    showBoard();
    document.querySelectorAll("[data-event]").forEach(btn => btn.addEventListener("click", () => {
      eventInput.value = btn.dataset.event;
      showBoard();
      document.getElementById("register").scrollIntoView();
      form.elements.name.focus({ preventScroll: true });
    }));
  }

  /* An event we don't have yet: ask where and when it is */
  const own = form.querySelector(".own"), addButton = form.querySelector("[data-add]");
  let known = null, asked = false, typing;
  const words = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) || [];
  const showOwn = on => { own.hidden = !on; addButton.hidden = on; };
  const checkEvent = () => {
    const typed = words(eventInput.value);
    // "bushfire" or "cape town jazz festival" counts as one of ours, and so does a name still being typed
    const ours = known && known.some(name => { const w = words(name); return typed.every(t => w.some(x => x.startsWith(t))) || w.every(x => typed.includes(x)); });
    if (ours && typed.length) { asked = false; showOwn(false); }
    else showOwn(asked || !!(known && typed.join("").length > 2));
  };
  if (own) {
    form.elements.eventDate.min = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
    fetch("/app/events.json").then(r => r.json()).then(({ events }) => {
      const today = form.elements.eventDate.min;
      known = events.filter(e => !e.start || e.end >= today).map(e => e.name);
      const list = document.getElementById("events");
      if (list) list.append(...known.map(name => Object.assign(document.createElement("option"), { value: name })));
      checkEvent();
    }).catch(console.error); // the button still works
    eventInput.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(checkEvent, 400); });
    const add = () => {
      asked = true; showOwn(true);
      (eventInput.value.trim() ? form.elements.eventPlace : eventInput).focus();
    };
    addButton.addEventListener("click", add);
    form.addEventListener("addevent", () => { eventInput.value = ""; add(); });
    document.querySelectorAll("[data-event]").forEach(b => b.addEventListener("click", checkEvent));
  }

  const phone = v => {
    const n = v.replace(/[\s().-]/g, "");
    if (/^0\d{9}$/.test(n)) return "+27" + n.slice(1);
    if (/^27\d{9}$/.test(n)) return "+" + n;
    if (/^00\d{8,15}$/.test(n)) return "+" + n.slice(2);
    return /^\+27/.test(n) ? (/^\+27\d{9}$/.test(n) ? n : null) : (/^\+\d{8,15}$/.test(n) ? n : null);
  };

  const problem = el => {
    if (el.closest("[hidden]")) return "";
    const v = el.value.trim();
    if (el.type === "checkbox") return el.required && !el.checked ? "Please tick this so we're allowed to contact you." : "";
    if (el.required && !v) return el.dataset.missing || "Please fill this in.";
    if (!v) return "";
    if (el.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return "Check the email address, e.g. name@example.com.";
    if (el.type === "tel" && !phone(v)) return "Check the number, e.g. 082 123 4567.";
    if (el.type === "date" && el.validity.rangeUnderflow) return "That date has already passed.";
    if (el.type === "number" && !el.validity.valid) return `Enter a whole number from ${el.min} to ${el.max}.`;
    return "";
  };
  const fields = [...form.querySelectorAll("input, select, textarea")].filter(el => el.name !== "website");
  const check = el => {
    const msg = problem(el);
    const out = document.getElementById(el.id + "-err");
    if (out) out.textContent = msg;
    el.setAttribute("aria-invalid", msg ? "true" : "false");
    return !msg;
  };
  fields.forEach(el => {
    const out = document.createElement("p");
    out.className = "err"; out.id = el.id + "-err";
    el.closest(".field").append(out);
    el.setAttribute("aria-describedby", out.id);
    // As they type, not when they leave: the button moves when a message goes, and the tap would miss it
    el.addEventListener("input", () => { if (el.hasAttribute("aria-invalid")) check(el); });
  });

  // Someone who's signed in doesn't have to type their details again
  if (form.dataset.type === "rider" && window.ShuttlrDb?.signedIn()) ShuttlrDb.me().then(me => {
    for (const k of ["name", "email", "mobile"]) if (me?.[k] && !form.elements[k].value) form.elements[k].value = me[k];
  }).catch(console.error);

  const status = form.querySelector(".status");
  const button = form.querySelector("button[type=submit]");
  const label = button.textContent;

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (button.disabled) return;
    status.textContent = "";
    if (own) { clearTimeout(typing); checkEvent(); }
    const bad = fields.filter(el => !check(el));
    if (bad.length) return bad[0].focus();
    if (!cfg.endpoint) {
      status.textContent = "Registration isn't open yet, so nothing was saved. Please try again soon.";
      return;
    }

    const data = { type: form.dataset.type, ...source };
    for (const el of form.elements) {
      if (el.name) data[el.name] = el.type === "checkbox" ? el.checked : el.value.trim();
    }
    data.mobile = data.mobile ? phone(data.mobile) : "";
    const event = data.event, isNew = own && !own.hidden;
    // Kept in the event column, so requests stand out in the sheet
    if (isNew) data.event = `NEW: ${[event, data.eventPlace, data.eventDate].filter(Boolean).join(", ")}`;
    delete data.eventPlace; delete data.eventDate;

    button.disabled = true;
    button.textContent = "Sending…";
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 25000);
    try {
      // Sent as plain text because Apps Script can't answer a CORS preflight.
      const res = await fetch(cfg.endpoint, { method: "POST", body: JSON.stringify(data), signal: abort.signal });
      const reply = await res.json();
      if (!reply.ok) throw new Error(reply.error || "not saved");
      const done = document.getElementById("done");
      const thanks = done.querySelector(".own-done");
      if (thanks) thanks.hidden = !isNew;
      if (cfg.signUps) try { sessionStorage.setItem("shuttlr-signup", JSON.stringify({ ...data, at: Date.now() })); } catch {} // fills in their account form
      if (data.type === "rider") window.ShuttlrDb?.addRide({ event, from: data.from, people: data.people });
      form.closest("[data-form]").hidden = true;
      done.hidden = false;
      done.focus();
      form.dispatchEvent(new CustomEvent("registered", { detail: { ...data, event } }));
    } catch (err) {
      console.error("Registration failed:", err);
      status.textContent = err.message === "Busy" ? "Lots of people are signing up right now. Wait a minute, then try again. Your details are still filled in." : "We couldn't confirm your registration. Check your connection and try again. Your details are still filled in.";
    } finally {
      clearTimeout(timer);
      button.disabled = false;
      button.textContent = label;
    }
  });
})();
