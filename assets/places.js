// Suggests suburbs and towns from Google as people type. Without a key, or if Google
// can't be reached, the field is an ordinary text box.
(() => {
  const key = (window.SHUTTLR || {}).googleMapsKey;
  const form = document.querySelector("form[data-type]");
  const input = form && form.elements.from;
  if (!input) return;

  // Google's ID for the chosen place, kept only while the text still matches it
  const id = Object.assign(document.createElement("input"), { type: "hidden", name: "placeId" });
  form.append(id);
  if (!key) return;

  const list = document.createElement("ul");
  list.id = "places"; list.setAttribute("role", "listbox"); list.setAttribute("aria-label", "Suggested places");
  const box = document.createElement("div");
  box.className = "places"; box.hidden = true;
  const credit = document.createElement("p"); // required by Google
  credit.textContent = "Google Maps"; credit.translate = false;
  box.append(list, credit);
  input.closest(".field").classList.add("has-places");
  input.after(box);
  for (const [k, v] of Object.entries({ role: "combobox", "aria-autocomplete": "list", "aria-controls": "places", "aria-expanded": "false", autocomplete: "off" })) input.setAttribute(k, v);

  let timer, abort, active = -1, off = false;
  const close = () => {
    clearTimeout(timer); if (abort) abort.abort();
    box.hidden = true; active = -1;
    input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
  };
  const mark = i => {
    active = i;
    [...list.children].forEach((li, n) => li.setAttribute("aria-selected", n === i));
    if (i < 0) input.removeAttribute("aria-activedescendant");
    else input.setAttribute("aria-activedescendant", list.children[i].id);
  };
  const choose = li => {
    input.value = li.dataset.value.slice(0, 100); id.value = li.dataset.id;
    close(); input.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const search = async text => {
    abort = new AbortController();
    const { signal } = abort;
    try {
      const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
        method: "POST", signal,
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text" },
        // Suburbs and towns only, in South Africa and its neighbours
        body: JSON.stringify({ input: text, languageCode: "en", includedPrimaryTypes: ["(regions)"], includedRegionCodes: ["za", "sz", "ls", "bw", "na", "zw", "mz"] })
      });
      if (!res.ok) { off = true; console.warn("Place search is off:", res.status); return close(); }
      const found = ((await res.json()).suggestions || []).map(s => s.placePrediction).filter(Boolean);
      if (signal.aborted || document.activeElement !== input) return;
      list.replaceChildren(...found.map((p, i) => {
        const li = document.createElement("li");
        li.id = "place-" + i; li.setAttribute("role", "option"); li.setAttribute("aria-selected", "false");
        li.textContent = li.dataset.value = p.text.text; li.dataset.id = p.placeId;
        return li;
      }));
      active = -1; box.hidden = !found.length;
      input.setAttribute("aria-expanded", String(!!found.length));
    } catch (err) { if (err.name !== "AbortError") close(); }
  };

  input.addEventListener("input", () => {
    id.value = ""; close();
    const text = input.value.trim();
    // Waiting for a pause keeps the number of paid lookups down
    if (!off && text.length >= 3) timer = setTimeout(() => search(text), 300);
  });
  input.addEventListener("keydown", e => {
    if (box.hidden) return;
    const n = list.children.length;
    if (e.key === "ArrowDown") { e.preventDefault(); mark((active + 1) % n); }
    else if (e.key === "ArrowUp") { e.preventDefault(); mark((active <= 0 ? n : active) - 1); }
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); choose(list.children[active]); }
    else if (e.key === "Escape") close();
  });
  box.addEventListener("pointerdown", e => e.preventDefault()); // keep focus in the field
  list.addEventListener("click", e => { const li = e.target.closest("li"); if (li) choose(li); });
  input.addEventListener("blur", close);
})();
