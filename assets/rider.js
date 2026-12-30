/* Passenger accounts: their details and the rides they've asked for */
(() => {
  const { $, el, must, show, onSend, formIn, typed, start } = Account;
  let me = null;
  const whole = () => !!(me && me.surname && me.mobile && me.has_id);
  const save = async v => {
    me = must(await Account.db().rpc("save_details", { p_name: v.name, p_surname: v.surname, p_mobile: v.mobile, p_id: v.id || null }));
    try { sessionStorage.removeItem("shuttlr-signup"); } catch {}
  };
  const edit = () => {
    const t = typed(), from = me || (t.type === "rider" ? t : {}), [first, ...rest] = (from.name || "").trim().split(/\s+/);
    // Older accounts have the whole name in one place
    $("name").value = from.surname ? from.name : first; $("surname").value = from.surname || rest.join(" "); $("mobile").value = from.mobile || "";
    // Someone who's been checked can't change their ID, and nobody gets to see it again
    const has = me?.has_id; $("id").value = ""; $("id").required = !has; $("id").placeholder = has ? "Saved. Only fill in to change it" : "";
    $("id-box").hidden = ["live", "paused"].includes(me?.status);
    $("cancel").hidden = !whole();
    show("details-step");
  };
  onSend(formIn("details-step"), "Saving…", async v => {
    await save(v); $("id").value = "";
    await home();
  });
  $("get-verified").addEventListener("click", () => { $("soon").hidden = !!SHUTTLR.selfieChecks; $("selfie").hidden = !SHUTTLR.selfieChecks; show("verify-step"); });
  $("verify-back").addEventListener("click", () => show("home"));
  $("edit").addEventListener("click", edit);
  $("cancel").addEventListener("click", () => show("home"));
  const home = async () => {
    $("hello").textContent = "Hi, " + me.name.trim().split(/\s+/)[0];
    $("details").replaceChildren(...[["Name", `${me.name} ${me.surname}`], ["Phone", me.mobile], ["ID number", "Saved"]].map(([k, v]) => { const d = el("div", ""); d.append(el("dt", k), el("dd", v)); return d; }));
    const [title, words] = {
      live: ["You're verified", "You're ready to book when bookings open."],
      paused: ["Your account is paused", "Contact us to sort it out."],
      duplicate: ["This account isn't valid", "This ID number already has a Shuttlr account. Sign in to that one, or fix the number if you typed it wrong. If it wasn't you, contact us."]
    }[me.status] || ["You're not verified yet", "Do it now, or before your first booking."];
    $("verify-title").textContent = title; $("verify-text").textContent = words; $("get-verified").hidden = me.status !== "unverified";
    const rides = await ShuttlrDb.rides();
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
  }, () => { me = null; $("hello").textContent = "Your account"; $("rides").replaceChildren(); $("details").replaceChildren(); });
})();
