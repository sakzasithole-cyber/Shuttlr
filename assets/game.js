// Dodge the potholes: tap or press space to hop. Nothing runs until someone presses Drive.
(() => {
  const canvas = document.getElementById("road");
  if (!canvas) return;
  const c = canvas.getContext("2d");
  const $ = id => document.getElementById(id);
  const INK = "#17191c", TAXI = "#ffc629", RED = "#d9442b", H = 320, GROUND = 252, VAN = 40, WHEELS = [26, 100];
  const wear = [RED, "#fff", "#5f9f80", "#6f86d6"];
  let W = 0, g, frame, last;
  let best = 0;
  try { best = +localStorage.getItem("shuttlr-best") || 0; } catch {}

  const reset = () => { g = { on: false, x: 0, y: 0, vy: 0, speed: 270, tyres: 3, friends: 0, items: [], next: 700, safe: 0, early: 0, note: "", noteFor: 0 }; };

  const add = () => {
    const hole = Math.random() < .6;
    // Narrow screens show less road ahead, so top speed depends on width. Holes stay short enough to clear at the current speed
    g.items.push({ x: g.next, hole, w: hole ? 32 + Math.random() * (g.speed - 220) * .3 : 0, i: Math.floor(Math.random() * 4), done: false });
    g.next += g.speed * (1.05 + Math.random() * .75);
  };

  const step = dt => {
    g.speed = Math.min(540, 220 + W * .4, g.speed + 6 * dt);
    g.x += g.speed * dt;
    g.vy += 2000 * dt; g.y = Math.min(0, g.y + g.vy * dt);
    if (g.y === 0) { g.vy = 0; if (g.early > 0) { g.early = 0; g.vy = -640; } }
    g.early -= dt;
    g.safe -= dt; g.noteFor -= dt;
    while (g.next < g.x + W + 200) add();
    for (const it of g.items) {
      if (it.done) continue;
      const at = it.x - g.x;
      if (it.hole) {
        if (g.y > -4 && g.safe <= 0 && WHEELS.some(w => VAN + w > at + 5 && VAN + w < at + it.w - 5)) {
          it.done = true; g.tyres--; g.safe = .8; g.vy = -260; say("Flat tyre!");
        }
      } else if (at < VAN + 90) {
        it.done = true;
        if (g.y > -14) { g.friends++; it.in = true; say("Got one!"); } else say("You jumped over a friend!");
      }
    }
    g.items = g.items.filter(it => it.x - g.x > -160);
    if (g.tyres <= 0) end();
  };
  const say = t => { g.note = t; g.noteFor = .9; };
  const km = () => (g.x / 2000).toFixed(1);

  const line = (...p) => { c.beginPath(); p.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); };
  const disc = (x, y, r, fill) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = fill; c.fill(); };
  const box = (x, y, w, h, fill) => { c.fillStyle = fill; c.fillRect(x, y, w, h); };

  const draw = () => {
    c.fillStyle = "#fff3cf"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#f7d774"; c.beginPath(); c.moveTo(0, H);
    for (let x = 0; x <= W + 20; x += 20) c.lineTo(x, 190 + Math.sin((x + g.x * .15) / 130) * 24 + Math.sin((x + g.x * .15) / 57) * 8);
    c.lineTo(W, H); c.fill();
    c.strokeStyle = INK; c.lineWidth = 3; c.lineJoin = "round";
    // Festival tents going past in the distance
    for (let i = Math.floor(g.x * .3 / 520); i * 520 - g.x * .3 < W + 60; i++) {
      const x = i * 520 + 380 - g.x * .3;
      c.fillStyle = i % 2 ? RED : "#fff";
      c.beginPath(); c.moveTo(x - 44, GROUND); c.lineTo(x - 38, 205); c.lineTo(x, 164); c.lineTo(x + 38, 205); c.lineTo(x + 44, GROUND); c.closePath(); c.fill(); c.stroke();
      line([x, 164], [x, 142], [x + 18, 149], [x, 156]);
    }
    box(0, GROUND, W, H - GROUND, "#4a4d52"); box(0, GROUND, W, 4, INK);
    for (let x = -(g.x % 90); x < W; x += 90) box(x, 288, 46, 5, TAXI);

    for (const it of g.items) {
      const x = it.x - g.x;
      if (it.hole) {
        c.beginPath(); c.ellipse(x + it.w / 2, GROUND + 6, it.w / 2, 11, 0, 0, 7); c.fillStyle = INK; c.fill();
        c.strokeStyle = "#a5a8ad"; c.lineWidth = 2; c.stroke(); c.strokeStyle = INK; c.lineWidth = 3;
      } else if (!it.in) {
        const up = Math.sin(performance.now() / 110) * 6;
        line([x - 5, GROUND], [x, 230], [x + 5, GROUND]);
        line([x, 214], [x - 13, 200 + up]); line([x, 214], [x + 12, 220]);
        box(x - 7, 209, 14, 23, wear[it.i]); c.strokeRect(x - 7, 209, 14, 23);
        disc(x, 200, 8, ["#8d5a3b", "#c68c5f", "#6f432a", "#e0ab82"][it.i]); c.stroke();
      }
    }
    // The van
    if (!(g.safe > 0 && g.on && Math.floor(g.safe * 12) % 2)) {
      const x = VAN, y = GROUND - 82 + g.y;
      c.beginPath(); c.moveTo(x, y + 68); c.lineTo(x, y + 12); c.quadraticCurveTo(x, y, x + 12, y); c.lineTo(x + 84, y);
      c.lineTo(x + 106, y + 28); c.lineTo(x + 124, y + 34); c.quadraticCurveTo(x + 130, y + 38, x + 130, y + 68); c.closePath();
      c.fillStyle = "#fff"; c.fill(); c.stroke();
      [8, 32, 56].forEach((wx, i) => { box(x + wx, y + 9, 20, 18, INK); if (g.friends > i) disc(x + wx + 10, y + 20, 6, ["#c68c5f", "#8d5a3b", "#e0ab82"][i]); });
      c.fillStyle = INK; c.beginPath(); c.moveTo(x + 80, y + 9); c.lineTo(x + 86, y + 9); c.lineTo(x + 99, y + 27); c.lineTo(x + 80, y + 27); c.fill();
      box(x + 8, y + 34, 68, 15, INK); c.fillStyle = TAXI; c.font = "700 11px Overpass, Arial"; c.textAlign = "center"; c.fillText("Shuttlr", x + 42, y + 46);
      WHEELS.forEach(w => { disc(x + w, y + 68, 14, INK); disc(x + w, y + 68, 6, "#d5d7da"); });
    }
    if (g.noteFor > 0) { c.fillStyle = INK; c.font = "800 22px Overpass, Arial"; c.textAlign = "left"; c.fillText(g.note, VAN, 110); }
    if (g.x) $("score").textContent = `${g.friends} ${g.friends === 1 ? "friend" : "friends"}, ${km()} km, ${g.tyres} ${g.tyres === 1 ? "tyre" : "tyres"} left`;
  };

  const tick = now => {
    // Small fixed steps, so slow phones play the same game
    let dt = Math.min(.05, (now - last) / 1000); last = now;
    while (dt > 0 && g.on) { step(Math.min(dt, 1 / 120)); dt -= 1 / 120; }
    draw();
    if (g.on) frame = requestAnimationFrame(tick);
  };
  // A tap just before landing counts as soon as the wheels touch down
  const hop = () => { if (g.on) { if (g.y === 0) g.vy = -640; else g.early = .16; } };

  const start = () => {
    cancelAnimationFrame(frame);
    reset(); g.on = true; $("over").hidden = true;
    canvas.focus({ preventScroll: true });
    last = performance.now(); frame = requestAnimationFrame(tick);
  };
  const end = () => {
    g.on = false;
    const record = g.friends > best;
    if (record) { best = g.friends; try { localStorage.setItem("shuttlr-best", best); } catch {} }
    const who = g.friends === 1 ? "1 friend" : `${g.friends} friends`;
    $("result").textContent = `Out of tyres. You picked up ${who} in ${km()} km.` + (record ? " That's your best yet." : best ? ` Your best is ${best}.` : "");
    $("dare").href = "https://wa.me/?text=" + encodeURIComponent(
      `I picked up ${who} before the potholes got me. Beat that: https://shuttlr.co.za/?utm_source=whatsapp&utm_medium=game#game`);
    $("play").textContent = "Drive again"; $("dare").hidden = $("real").hidden = false; $("over").hidden = false;
  };

  $("play").addEventListener("click", start);
  canvas.addEventListener("pointerdown", hop);
  canvas.addEventListener("keydown", e => {
    if (![" ", "ArrowUp"].includes(e.key) || !g.on) return;
    e.preventDefault(); if (!e.repeat) hop();
  });
  // Wait for the player if they switch apps
  document.addEventListener("visibilitychange", () => { last = performance.now(); });

  const size = () => {
    const r = Math.min(2, devicePixelRatio || 1);
    W = canvas.clientWidth; canvas.width = W * r; canvas.height = H * r; c.setTransform(r, 0, 0, r, 0, 0);
    draw();
  };
  reset(); new ResizeObserver(size).observe(canvas); size();
})();
