/* Profile pictures: taken here with the camera, never uploaded from the gallery. Comes back as a small square JPEG in base64. */
const Photo = (() => {
  const SIZE = 400, make = (tag, words, cls) => Object.assign(document.createElement(tag), { textContent: words || "", className: cls || "" });
  const button = (words, cls, act) => { const b = make("button", words, cls); b.type = "button"; b.addEventListener("click", act); return b; };
  const why = err => ({
    NotAllowedError: "We can't use your camera yet. Allow it for shuttlr.co.za in your browser's settings, then try again.",
    NotFoundError: "We can't find a camera. Try again on your phone.",
    NotReadableError: "Something else is using your camera. Close it, then try again."
  }[err.name] || "Your camera didn't open. Try again, or use a different browser.");

  /* The picture, or a plain outline when there isn't one */
  const face = (photo, name) => {
    if (photo) return Object.assign(make("img", "", "face"), { src: "data:image/jpeg;base64," + photo, alt: "Picture of " + name, width: 72, height: 72 });
    const s = make("span", "", "face none"); s.setAttribute("aria-hidden", "true");
    s.innerHTML = '<svg viewBox="0 0 40 40"><circle cx="20" cy="15" r="7"/><path d="M6 38q1-13 14-13t14 13z"/></svg>';
    return s;
  };

  /* side is "user" for a selfie or "environment" for a picture of someone else. save gets the picture, and the box closes once it's saved. */
  const take = ({ title, words, side, save, problem }) => {
    const box = make("dialog", "", "camera"), view = make("div", "", "view"), video = make("video"), still = make("canvas"), out = make("p", "", "status"), acts = make("div", "", "acts");
    const head = make("h2", title); head.id = "camera-title"; box.setAttribute("aria-labelledby", head.id); out.setAttribute("role", "alert");
    video.muted = video.playsInline = true; video.setAttribute("aria-label", "What your camera sees"); still.width = still.height = SIZE; still.setAttribute("role", "img"); still.setAttribute("aria-label", "The picture you took");
    let stream, turn = 0;
    const stop = () => { turn++; stream?.getTracks().forEach(t => t.stop()); stream = null; };
    const close = () => box.close();
    const cancel = button("Cancel", "add", close);
    const look = async () => {
      stop(); const mine = turn;
      still.hidden = true; video.hidden = false; view.classList.toggle("mirror", side === "user"); out.textContent = "";
      const snap = button("Take picture", "btn", shoot), swap = button("Switch camera", "add", () => { side = side === "user" ? "environment" : "user"; look(); });
      snap.disabled = true; acts.replaceChildren(snap, swap, cancel);
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera support");
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: side, width: { ideal: 1280 }, height: { ideal: 960 } } });
        if (mine !== turn) return s.getTracks().forEach(t => t.stop()); // closed or switched while it was asking
        stream = s; video.srcObject = s; await video.play();
        if (mine === turn) { snap.disabled = false; snap.focus(); }
      } catch (err) {
        if (mine !== turn) return;
        console.error(err); out.textContent = why(err); acts.replaceChildren(button("Try again", "btn", look), cancel);
      }
    };
    const shoot = () => {
      const w = video.videoWidth, h = video.videoHeight, n = Math.min(w, h); if (!n) return;
      still.getContext("2d").drawImage(video, (w - n) / 2, (h - n) / 2, n, n, 0, 0, SIZE, SIZE);
      stop(); video.hidden = true; still.hidden = false; view.classList.remove("mirror");
      const use = button("Use this one", "btn", async () => {
        const all = acts.querySelectorAll("button"); all.forEach(b => { b.disabled = true; }); out.textContent = ""; use.textContent = "Saving…";
        try { await save(still.toDataURL("image/jpeg", .8).split(",")[1]); close(); }
        catch (err) { out.textContent = problem(err); all.forEach(b => { b.disabled = false; }); use.textContent = "Use this one"; }
      });
      acts.replaceChildren(use, button("Take it again", "add", look), cancel); use.focus();
    };
    view.append(video, still); box.append(head, make("p", words, "note"), view, out, acts);
    box.addEventListener("close", () => { stop(); box.remove(); });
    document.body.append(box); box.showModal(); look();
  };
  // Nothing of the camera is left open when someone signs out
  const shut = () => document.querySelector("dialog.camera")?.close();
  return { face, take, shut };
})();
