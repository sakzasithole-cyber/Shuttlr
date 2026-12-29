// The Events map. It needs a Google Maps key in assets/config.js; without one the Map button stays
// hidden. Google is only contacted when someone opens the map. Venue positions are in venues.json.
(() => {
  const key = (window.SHUTTLR || {}).googleMapsKey;
  if (!key) return;
  document.querySelector("[data-mode=map]").hidden = false;

  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const box = make("div", "map"), canvas = make("div"), below = make("div");
  box.append(canvas);
  let loading, map, pins, venues, spots = [], rest = [], chosen = [], seen = "", row, broken = false;

  const load = () => loading = loading || Promise.all([
    fetch("/app/venues.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    new Promise((ok, no) => {
      window.shuttlrMapReady = ok;
      const s = make("script"); s.async = true; s.onerror = () => no(new Error("Google Maps didn't load")); setTimeout(() => no(new Error("Google Maps took too long")), 15000);
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&language=en&region=ZA&callback=shuttlrMapReady`;
      document.head.append(s);
    })
  ]).then(([v]) => { venues = v; });
  const fail = err => {
    console.error(err); broken = true; box.hidden = true;
    below.replaceChildren(make("p", "empty", "We couldn't load the map. You can still use the list or calendar."));
  };
  window.gm_authFailure = () => fail(new Error("Google refused the Maps key"));

  const list = () => {
    const events = chosen.length ? spots.filter(s => chosen.includes(s.place)).flatMap(s => s.events) : rest;
    const ul = make("ul"); ul.append(...events.map(e => row(e)));
    if (!chosen.length) {
      below.replaceChildren(make("p", "tip", spots.length ? "Tap a pin to see what's on there." : "None of these events have a venue yet."));
      const by = make("p", "tip", "Venue positions: "), osm = make("a", "", "© OpenStreetMap contributors");
      osm.href = "https://www.openstreetmap.org/copyright"; osm.target = "_blank"; osm.rel = "noopener"; by.append(osm); below.append(by);
      if (rest.length) below.append(make("h2", "", "Not on the map"), ul);
      return;
    }
    const h = make("h2", "", chosen.length === 1 ? chosen[0] : `${chosen.length} venues close together`); h.tabIndex = -1;
    below.replaceChildren(h);
    if (chosen.length === 1) {
      const a = make("a", "directions", "Open in Google Maps"); a.target = "_blank"; a.rel = "noopener";
      a.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(chosen[0]);
      below.append(a);
    }
    below.append(ul);
    h.focus({ preventScroll: true });
  };
  const fit = some => {
    const b = new google.maps.LatLngBounds(); some.forEach(s => b.extend(s.at));
    map.fitBounds(b, 44);
  };

  const build = () => {
    map = new google.maps.Map(canvas, {
      center: { lat: -29, lng: 25 }, zoom: 5, maxZoom: 17, minZoom: 4, gestureHandling: "cooperative", clickableIcons: false,
      mapTypeControl: false, streetViewControl: false, fullscreenControl: false, backgroundColor: "#ececea",
      styles: [{ featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] }, { featureType: "transit", stylers: [{ visibility: "off" }] }, { featureType: "landscape", stylers: [{ saturation: -60 }] }]
    });
    // Our own pins: taxi yellow, with the number of events. Pins that would overlap join up until you zoom in.
    pins = new class extends google.maps.OverlayView {
      onAdd() { this.layer = make("div", "pins"); google.maps.OverlayView.preventMapHitsAndGesturesFrom(this.layer); this.getPanes().floatPane.append(this.layer); }
      onRemove() { this.layer.remove(); }
      draw() {
        const p = this.getProjection(); if (!p || !this.layer) return;
        const groups = [];
        for (const s of spots) {
          const { x, y } = p.fromLatLngToDivPixel(new google.maps.LatLng(s.at)), near = groups.find(g => Math.hypot(g.x - x, g.y - y) < 40);
          if (near) near.spots.push(s); else groups.push({ x, y, spots: [s] });
        }
        const had = this.layer.contains(document.activeElement) && document.activeElement.dataset.id;
        this.layer.replaceChildren(...groups.map(g => {
          const n = g.spots.reduce((t, s) => t + s.events.length, 0), b = make("button", "pin"), names = g.spots.map(s => s.place);
          b.type = "button"; b.dataset.id = names[0]; b.append(make("span", "", String(n)));
          b.style.left = g.x + "px"; b.style.top = g.y + "px";
          b.setAttribute("aria-label", `${names.length > 1 ? `${names.length} venues near ${names[0]}` : names[0]}, ${n} ${n === 1 ? "event" : "events"}`);
          b.setAttribute("aria-pressed", names.some(x => chosen.includes(x)));
          b.addEventListener("click", () => {
            if (names.length > 1 && map.getZoom() < 15) { chosen = []; list(); return fit(g.spots); }
            chosen = names; this.draw(); list();
          });
          return b;
        }));
        if (had) [...this.layer.children].find(b => b.dataset.id === had)?.focus({ preventScroll: true });
      }
    }();
    pins.setMap(map);
  };

  // Called by app.js each time the search, area or type changes
  window.showMap = async (shown, out, makeRow) => {
    row = makeRow; out.append(box, below);
    if (broken) return;
    if (!venues) below.replaceChildren(make("p", "empty", "Loading the map…"));
    try { await load(); if (!map) build(); } catch (err) { return fail(err); }
    if (broken || !box.isConnected) return;
    const now = shown.map(e => e.name).join("|");
    if (now === seen && below.childElementCount && !below.querySelector(".empty")) return;
    seen = now; chosen = []; spots = []; rest = [];
    for (const e of shown) {
      const v = venues[e.place];
      if (!v) { rest.push(e); continue; }
      const s = spots.find(x => x.place === e.place);
      if (s) s.events.push(e); else spots.push({ place: e.place, at: { lat: v[0], lng: v[1] }, events: [e] });
    }
    // Any earlier search may still be waiting, so only the last one gets drawn
    list(); pins.draw(); if (spots.length) fit(spots);
  };
})();
