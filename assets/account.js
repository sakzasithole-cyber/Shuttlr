/* Shuttle accounts: after signing in, a second step, then the company, its vehicles and drivers.
   The database decides who can see and change what (supabase/migrations). */
(() => {
  const { $, el, must, show, why, onSend, formIn, typed, start, go, askApp, askEmail, db } = Account;
  const { smsCodes } = window.SHUTTLR;
  let company = null, factor = null;

  /* The second step: a code by email or SMS, or one from an authenticator app. They choose each time. */
  const sms = async body => {
    const { state, ends } = must(await db().functions.invoke("phone-code", { body }));
    const plain = {
      limit: "That's a lot of codes. Wait an hour, then try again.",
      unsent: "We couldn't send the SMS. Try again, or pick another way.",
      number: "That number can't get our SMSes. Use a South African cellphone number.",
      wrong: "That code is wrong or has run out. Check it, or send a new one.",
      email: "To add a cellphone number, sign in with a code by email first.",
      app: "This account uses an authenticator app. Use that, or get a code by email."
    }[state];
    if (plain) throw Object.assign(new Error(state), { plain });
    if (state === "error") throw new Error(state);
    if (ends) $("ends").textContent = ends;
    return state;
  };
  const choose = problem => { show("choose-step"); $("choose-step").querySelector(".status").textContent = problem || ""; };
  const askSms = () => { $("sms-code").value = ""; show("sms-step"); $("sms-code").focus(); };
  const picked = (id, act) => $(id).addEventListener("click", async e => {
    const all = $("choose-step").querySelectorAll("button"), out = $("choose-step").querySelector(".status");
    all.forEach(b => b.disabled = true); out.textContent = "";
    try { await act(); } catch (err) { out.textContent = why(err); }
    all.forEach(b => b.disabled = false);
  });
  picked("use-email", askEmail);
  let number = null; // only while it's being set up
  onSend(formIn("choose-step"), "Sending…", async v => {
    await sms({ phone: v.phone }); number = v.phone;
    askSms();
  });
  onSend(formIn("sms-step"), "Checking…", async v => {
    await sms({ code: v.code.replace(/\s/g, "") });
    number = null;
    await go(must(await db().auth.getUser()).user);
  });
  $("sms-again").addEventListener("click", async e => {
    const out = $("sms-step").querySelector(".status");
    e.target.disabled = true; out.textContent = "";
    try { out.textContent = await sms(number ? { phone: number } : {}) === "send" ? "We've sent a new code. The old one no longer works." : "We've just sent one. Give it a minute before you ask again."; }
    catch (err) { out.textContent = why(err); }
    e.target.disabled = false;
  });
  document.querySelectorAll("[data-choose]").forEach(b => b.addEventListener("click", () => choose()));
  $("by-sms").hidden = !smsCodes;
  const useApp = async () => {
    const all = must(await db().auth.mfa.listFactors()).all, ready = all.find(f => f.factor_type === "totp" && f.status === "verified");
    if (ready) return askApp(ready);
    for (const f of all) must(await db().auth.mfa.unenroll({ factorId: f.id })); // left over from not finishing last time
    factor = must(await db().auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app", issuer: "Shuttlr" }));
    $("lock-link").href = factor.totp.uri; $("key").textContent = factor.totp.secret; $("qr").src = factor.totp.qr_code;
    show("lock-step");
  };
  picked("use-app", useApp);
  onSend(formIn("lock-step"), "Checking…", async v => {
    must(await db().auth.mfa.challengeAndVerify({ factorId: factor.id, code: v.code.replace(/\s/g, "") }));
    formIn("lock-step").reset();
    await go(must(await db().auth.getUser()).user);
  });
  $("copy").addEventListener("click", async e => {
    try { await navigator.clipboard.writeText($("key").textContent); e.target.textContent = "Copied"; setTimeout(() => e.target.textContent = "Copy the key", 2000); }
    catch { getSelection().selectAllChildren($("key")); }
  });

  /* Company */
  const companyForm = formIn("company-step");
  const editCompany = () => {
    let from = company;
    // Someone who just filled in the register form shouldn't have to type it all again
    if (!from) { const r = typed(); if (r.type === "operator") from = { name: r.company, contact_name: r.name, mobile: r.mobile, area: r.from }; }
    for (const f of companyForm.querySelectorAll("input")) f.value = (from && from[f.name]) || "";
    $("cancel").hidden = !company;
    document.querySelector("[data-new]").hidden = !!company; document.querySelector("[data-old]").hidden = !company;
    show("company-step");
  };
  onSend(companyForm, "Saving…", async v => {
    const saved = company ? db().from("companies").update(v).eq("id", company.id) : db().from("companies").insert(v);
    company = must(await saved.select().single());
    try { sessionStorage.removeItem("shuttlr-signup"); } catch {}
    await home();
  });
  $("edit").addEventListener("click", editCompany);
  $("cancel").addEventListener("click", () => show("home"));

  /* Vehicles and drivers */
  const day = d => new Date(d + "T12:00").toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
  const standing = x => {
    if (x.status === "paused") return ["Paused. Contact us to sort it out.", "bad"];
    if (x.status !== "approved") return ["photo" in x && !x.photo ? "Take their picture so we can check them" : "Waiting for our safety check", ""];
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
    return x.checked_until < today ? [`Documents ran out on ${day(x.checked_until)}`, "bad"] : [`Approved until ${day(x.checked_until)}`, "ok"];
  };
  const lists = {
    vehicles: { none: "No vehicles yet.", top: v => el("span", v.plate, "plate"), more: v => `${v.make}, ${v.seats} seat${v.seats === 1 ? "" : "s"}`, name: v => v.plate },
    drivers: { none: "No drivers yet.", top: d => el("h3", d.name), name: d => d.name, photo: true }
  };
  const draw = async table => {
    const { none, top, more, name, photo } = lists[table], box = $(table), ul = box.querySelector(".fleet");
    const rows = must(await db().from(table).select().order("created_at"));
    ul.replaceChildren(...rows.map(row => {
      const li = el("li", ""), info = el("div", ""), act = el("div", "", "sure");
      const [text, cls] = standing(row);
      info.append(top(row)); if (more) info.append(el("p", more(row))); info.append(el("p", text, cls));
      const button = (label, run, about) => { const b = el("button", label, "add"); b.type = "button"; if (about) b.setAttribute("aria-label", about); b.addEventListener("click", run); return b; };
      const ask = () => { act.replaceChildren(button("Yes, remove", remove, `Yes, remove ${name(row)}`), button("Keep", start)); act.firstChild.focus(); };
      const start = () => act.replaceChildren(button("Remove", ask, `Remove ${name(row)}`));
      const remove = async e => {
        e.target.disabled = true; box.querySelector("[data-list]").textContent = "";
        try { must(await db().from(table).delete().eq("id", row.id)); await draw(table); }
        catch (err) { start(); box.querySelector("[data-list]").textContent = why(err); }
      };
      start();
      if (photo) {
        li.className = "person"; li.append(Photo.face(row.photo, name(row)));
        if (row.status !== "paused") info.append(button(row.photo ? "Change picture" : "Take picture", () => Photo.take({
          title: `Take ${name(row)}'s picture`, side: "environment", problem: why,
          words: "Passengers see it so they know who's fetching them. Get their whole face in the circle, with no hat or sunglasses." + (row.status === "approved" ? " We'll need to check this driver again." : ""),
          save: async taken => { must(await db().from(table).update({ photo: taken }).eq("id", row.id).select("id").single()); await draw(table); }
        }), `${row.photo ? "Change" : "Take"} ${name(row)}'s picture`));
      }
      li.append(info, act);
      return li;
    }));
    if (!rows.length) ul.append(el("li", none, "none"));
  };
  for (const table of Object.keys(lists)) {
    const box = $(table), form = box.querySelector("form"), openButton = box.querySelector("[data-open]");
    const toggle = on => {
      form.hidden = !on; openButton.hidden = on;
      form.reset(); form.querySelectorAll("input").forEach(f => { f.removeAttribute("aria-invalid"); $(f.id + "-err").textContent = ""; });
      form.querySelector(".status").textContent = "";
      (on ? form.querySelector("input") : openButton).focus();
    };
    openButton.addEventListener("click", () => toggle(true));
    form.querySelector("[data-close]").addEventListener("click", () => toggle(false));
    onSend(form, "Adding…", async v => {
      if (v.seats) v.seats = Number(v.seats);
      must(await db().from(table).insert({ ...v, company_id: company.id }));
      toggle(false);
      await draw(table);
    });
  }

  const home = async () => {
    $("sign").textContent = company.name; $("sign").hidden = false;
    $("standing").textContent = {
      approved: "Your company is approved.",
      paused: "Your company is paused. Contact us to sort it out."
    }[company.status] || "We still need to check your company. Add your vehicles and drivers, and we'll contact you about the documents.";
    $("details").replaceChildren(...[["Contact", company.contact_name], ["WhatsApp", company.mobile], ["Based in", company.area]].map(([k, v]) => {
      const d = el("div", ""); d.append(el("dt", k), el("dd", v)); return d;
    }));
    await Promise.all([...Object.keys(lists).map(draw), Account.recoveryBox()]);
    show("home");
    Account.welcome("shuttle");
  };
  if (typed().type === "operator") $("phone").value = typed().mobile;
  start(async () => {
    if (!must(await db().rpc("two_steps_done"))) {
      if (must(await db().auth.mfa.getAuthenticatorAssuranceLevel()).currentLevel !== "aal2") return choose();
      await askEmail(); $("sent").prepend("One last check, because this app is new. "); return; // an app added with only the password doesn't count yet
    }
    company = must(await db().from("companies").select().maybeSingle());
    await (company ? home() : editCompany());
  }, () => {
    company = factor = number = null; Photo.shut();
    $("sign").hidden = true;
    document.querySelectorAll(".fleet, #details, #key").forEach(x => x.replaceChildren());
    $("lock-link").removeAttribute("href"); $("qr").removeAttribute("src");
  }, choose);
})();
