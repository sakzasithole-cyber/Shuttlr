/* Passenger accounts: their details and the rides they've asked for */
(() => {
  const { $, el, must, show, onSend, formIn, typed, start } = Account;
  let me = null;
  const whole = () => !!(me && me.surname && me.mobile && me.has_id);
  const save = async v => {
    me = must(await Account.db().rpc("save_details", { p_name: v.name, p_surname: v.surname, p_mobile: v.mobile, p_id: v.id || null }));
    try { sessionStorage.removeItem("shuttlr-signup"); } catch {}
  };
  /* Their picture, on the account and on the details form. On the form it's kept until they save. */
  let taken = null;
  const store = async photo => { me = must(await Account.db().from("profiles").update({ photo }).eq("id", me.id).select().single()); };
  const drawPhoto = (id, photo, save) => {
    const b = el("button", photo ? "Change my picture" : "Take my picture", "add"), words = el("div", ""); b.type = "button";
    words.append(el("p", photo ? "Your driver will use this to find you." : "Add your picture so your driver can find you. You'll need one before your first booking."), b);
    b.addEventListener("click", () => Photo.take({
      title: "Take your picture", words: "Look at the camera, with your whole face in the circle. No hat or sunglasses.", side: "user", problem: Account.why,
      save: async p => { await save(p); drawPhoto(id, p, save); $(id).querySelector("button").focus(); }
    }));
    $(id).replaceChildren(Photo.face(photo, "you"), words);
  };
  const edit = () => {
    const t = typed(), from = me || (t.type === "rider" ? t : {}), [first, ...rest] = (from.name || "").trim().split(/\s+/);
    // Older accounts have the whole name in one place
    $("name").value = from.surname ? from.name : first; $("surname").value = from.surname || rest.join(" "); $("mobile").value = from.mobile || "";
    // Someone who's been checked can't change their ID, and nobody gets to see it again
    const has = me?.has_id; $("id").value = ""; $("id").required = !has; $("id").placeholder = me?.status === "in_use" ? "Type your own ID number" : has ? "Saved. Only fill in to change it" : "";
    $("id-box").hidden = ["live", "paused"].includes(me?.status);
    $("cancel").hidden = !whole(); taken = null; drawPhoto("new-photo", me?.photo, async p => { taken = p; });
    show("details-step");
  };
  onSend(formIn("details-step"), "Saving…", async v => {
    await save(v); $("id").value = "";
    if (taken) { await store(taken); taken = null; }
    await home();
  });
  $("get-verified").addEventListener("click", () => { $("soon").hidden = !!SHUTTLR.selfieChecks; $("selfie").hidden = !SHUTTLR.selfieChecks; show("verify-step"); });
  $("verify-back").addEventListener("click", () => show("home"));
  $("edit").addEventListener("click", edit);
  $("cancel").addEventListener("click", () => show("home"));
  $("fix-id").addEventListener("click", edit);
  $("help").addEventListener("click", async () => {
    $("help").disabled = true; $("help-status").textContent = "";
    try { me = must(await Account.db().rpc("ask_for_help")); await home(); } catch (err) { $("help-status").textContent = Account.why(err); }
    $("help").disabled = false;
  });
  /* What the top of the account says, and the button if they can ask us for something */
  const state = () => {
    const last = new Date(Date.parse(me.blocked_at) + 30 * 864e5);
    if (me.status === "live") return ["You're verified", "You're ready to book when bookings open."];
    if (me.status === "paused") return ["Your account is paused", "Contact us to sort it out."];
    if (me.status === "in_use") return me.help_asked_at
      ? ["We've got your request", "We'll email you to do a verification check. Once you get the email saying your account is verified, you can carry on."]
      : ["This ID number is already in use", "Another account has this ID number. If you typed it wrong, you can fix it. If it's yours, ask for help and we'll do a verification check.", "Get help"];
    if (me.status === "blocked") {
      if (me.review_refused_at || (!me.review_asked_at && last < new Date())) return ["This account is permanently blocked", "Its ID number belongs to another verified account."];
      if (me.review_asked_at) return ["We're reviewing your account", "It stays blocked for now. We'll email you when we've decided."];
      return ["This account is blocked", `Someone else has been verified with this ID number. If that's a mistake, ask for a review by ${last.toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" })}. After that, it's permanently blocked.`, "Ask for a review"];
    }
    return ["You're not verified yet", "Do it now, or before your first booking."];
  };
  const home = async () => {
    $("hello").textContent = "Hi, " + me.name.trim().split(/\s+/)[0];
    $("details").replaceChildren(...[["Name", `${me.name} ${me.surname}`], ["Phone", me.mobile], ["ID number", "Saved"]].map(([k, v]) => { const d = el("div", ""); d.append(el("dt", k), el("dd", v)); return d; }));
    drawPhoto("photo", me.photo, store);
    const [title, words, help] = state();
    $("verify-title").textContent = title; $("verify-text").textContent = words; $("get-verified").hidden = me.status !== "unverified";
    $("help").hidden = !help; $("help").textContent = help || ""; $("help-status").textContent = ""; $("fix-id").hidden = me.status !== "in_use";
    // Nothing else to do here until it's sorted out
    const stopped = ["in_use", "blocked", "paused"].includes(me.status);
    document.querySelectorAll("[data-open]").forEach(p => { p.hidden = stopped; });
    if (stopped) return show("home");
    const [rides] = await Promise.all([ShuttlrDb.rides(), Account.recoveryBox()]);
    $("rides").replaceChildren(...(rides.length ? rides.map(r => {
      const li = el("li", ""), box = el("div", "");
      box.append(el("h3", r.event), el("p", `${r.people} ${r.people === "1" ? "person" : "people"} from ${r.from}`), el("p", "On the waiting list. We'll contact you when bookings open."));
      li.append(box); return li;
    }) : [el("li", "You haven't asked for a ride yet.", "none")]));
    show("home");
    Account.welcome("rider");
  };
  start(async () => {
    me = must(await Account.db().from("profiles").select().maybeSingle());
    const j = Account.joined();
    if (j && !whole()) try { await save(j); } catch (err) { edit(); for (const k in j) $(k).value = j[k]; formIn("details-step").querySelector(".status").textContent = Account.why(err); return; }
    await (whole() ? home() : edit());
    if (whole() && me.status === "unverified" && location.hash === "#verify") $("get-verified").click();
  }, () => { me = null; Photo.shut(); taken = null; $("photo").replaceChildren(); $("new-photo").replaceChildren(); $("hello").textContent = "Your account"; $("rides").replaceChildren(); $("details").replaceChildren(); });
})();
