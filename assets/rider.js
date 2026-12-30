/* Passenger accounts: their details and the rides they've asked for */
(() => {
  const { $, el, must, show, onSend, formIn, typed, start } = Account;
  let me = null;
  const edit = () => {
    const t = typed(), from = me || (t.type === "rider" ? t : {});
    $("name").value = from.name || ""; $("mobile").value = from.mobile || "";
    $("cancel").hidden = !me;
    show("details-step");
  };
  onSend(formIn("details-step"), "Saving…", async v => {
    const { data: { session } } = await Account.db().auth.getSession(), row = { name: v.name, mobile: v.mobile || null };
    const table = Account.db().from("profiles");
    me = must(await (me ? table.update(row).eq("id", session.user.id) : table.insert(row)).select().single());
    try { sessionStorage.removeItem("shuttlr-signup"); } catch {}
    await home();
  });
  $("edit").addEventListener("click", edit);
  $("cancel").addEventListener("click", () => show("home"));
  const home = async () => {
    $("hello").textContent = "Hi, " + me.name.trim().split(/\s+/)[0];
    $("details").replaceChildren(...[["Name", me.name], ["WhatsApp", me.mobile || "Not added"], ["Account", {
      live: "Verified", paused: "Paused. Contact us to sort it out.", duplicate: "Not valid. This ID already has a Shuttlr account."
    }[me.status] || "Not verified yet. We'll check your ID and a selfie before your first booking, and tell you when it's time."]].map(([k, v]) => { const d = el("div", ""); d.append(el("dt", k), el("dd", v)); return d; }));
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
    await (me ? home() : edit());
  }, () => { me = null; $("hello").textContent = "Your account"; $("rides").replaceChildren(); $("details").replaceChildren(); });
})();
