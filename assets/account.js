/* Shuttle accounts: sign in with a code sent by email and a second one by SMS or from an authenticator app, then company, vehicles and drivers.
   The database decides who can see and change what (supabase/migrations). */
(async () => {
  const $ = id => document.getElementById(id);
  const { database: { url, key }, smsCodes } = window.SHUTTLR;
  const db = supabase.createClient(url, key, { auth: { flowType: "pkce" } });
  const steps = ["loading", "email-step", "code-step", "choose-step", "sms-step", "lock-step", "second-step", "company-step", "home"].map($);
  let company = null, email = "", signedIn = null, factor = null;

  const show = (id, focus = true) => {
    steps.forEach(s => s.hidden = s.id !== id);
    document.querySelectorAll(".status").forEach(s => s.textContent = "");
    if (focus) { $(id).focus({ preventScroll: true }); scrollTo(0, 0); }
  };
  const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || "" });

  const phone = v => {
    const n = v.replace(/[\s().-]/g, "").replace(/^00/, "+");
    if (/^0\d{9}$/.test(n)) return "+27" + n.slice(1);
    if (/^27\d{9}$/.test(n)) return "+" + n;
    return /^\+27\d{9}$/.test(n) || /^\+(?!27)\d{8,15}$/.test(n) ? n : null;
  };
  const problem = f => {
    const v = f.value.trim();
    if (!v && !f.validity.badInput) return "Please fill this in.";
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return "Check the email address, e.g. name@example.com.";
    if (f.type === "tel" && !phone(v)) return "Check the number, e.g. 082 123 4567.";
    if (f.id === "phone" && !/^\+27[6-8]/.test(phone(v))) return "SMS codes only work with South African cellphone numbers. You can use an app instead.";
    if (f.type === "number" && !f.validity.valid) return `Enter a whole number from ${f.min} to ${f.max}.`;
    if (f.name === "code" && !/^\d{6,10}$/.test(v.replace(/\s/g, ""))) return f.id === "code" ? "Enter all the numbers from the email." : "Enter all 6 numbers.";
    if (f.name === "plate" && !/^[a-z0-9]{2,12}$/i.test(v.replace(/[\s-]/g, ""))) return "Check the number plate. Use only letters and numbers.";
    return "";
  };
  const check = f => {
    const msg = problem(f);
    $(f.id + "-err").textContent = msg;
    f.setAttribute("aria-invalid", !!msg);
    f.setAttribute("aria-describedby", f.id + "-err");
    return !msg;
  };
  const why = err => {
    if (err.plain) return err.plain;
    console.error(err);
    if (err.code === "23505") return "You've already added that vehicle.";
    if (err.code === "P0001") return err.message;
    if (err.code === "otp_expired") return "That code is wrong or has run out. Check it, or send a new one.";
    if (err.code === "mfa_verification_failed") return "That code didn't match. Wait for the next one in the app and type that in.";
    if (err.status === 429) return "That's a lot of tries. Wait a few minutes, then try again.";
    if (err.code === "email_address_invalid") return "That email address doesn't work. Check it and try again.";
    return "That didn't work. Check your connection and try again.";
  };
  // Every form: check it, switch the button off while it sends, and say so if it fails
  const onSend = (form, busy, send) => {
    const fields = [...form.querySelectorAll("input")], button = form.querySelector("[type=submit]"), label = button.textContent;
    fields.forEach(f => f.addEventListener("input", () => { if (f.hasAttribute("aria-invalid")) check(f); }));
    form.addEventListener("submit", async e => {
      e.preventDefault();
      if (button.disabled) return;
      form.querySelector(".status").textContent = "";
      const bad = fields.filter(f => !check(f));
      if (bad.length) return bad[0].focus();
      button.disabled = true; button.textContent = busy;
      try { await send(Object.fromEntries(fields.map(f => [f.name, f.type === "tel" ? phone(f.value) : f.value.trim()]))); }
      catch (err) { form.querySelector(".status").textContent = why(err); }
      finally { button.disabled = false; button.textContent = label; }
    });
  };
  const must = ({ data, error }) => { if (error) throw error; return data; };

  /* Signing in */
  const sendCode = async () => must(await db.auth.signInWithOtp({ email }));
  onSend($("email-step").querySelector("form"), "Sending…", async v => {
    email = v.email.toLowerCase();
    await sendCode();
    $("sent-to").textContent = email;
    $("code").value = "";
    show("code-step"); $("code").focus();
  });
  onSend($("code-step").querySelector("form"), "Signing in…", async v => {
    const { user } = must(await db.auth.verifyOtp({ email, token: v.code.replace(/\s/g, ""), type: "email" }));
    await open(user);
  });
  $("again").addEventListener("click", async e => {
    const out = $("code-step").querySelector(".status");
    e.target.disabled = true; out.textContent = "";
    try { await sendCode(); out.textContent = "We've sent a new code. The old one no longer works."; } catch (err) { out.textContent = why(err); }
    e.target.disabled = false;
  });
  $("other").addEventListener("click", () => { show("email-step"); $("email").focus(); });
  $("out").addEventListener("click", async () => { await db.auth.signOut({ scope: "local" }); if (signedIn) signedOut(); });

  const signedOut = () => {
    company = signedIn = factor = number = null;
    $("who").hidden = $("sign").hidden = true;
    document.querySelectorAll("form").forEach(f => f.reset());
    document.querySelectorAll(".fleet, #details, #key").forEach(x => x.replaceChildren());
    $("lock-link").removeAttribute("href"); $("qr").removeAttribute("src");
    show("email-step", false);
  };

  /* The second step: a code by SMS, or one from an authenticator app */
  const sms = async body => {
    const { state, ends } = must(await db.functions.invoke("phone-code", { body }));
    const plain = {
      limit: "That's a lot of codes. Wait an hour, then try again.",
      unsent: "We couldn't send the SMS. Try again, or use an app instead.",
      number: "That number can't get our SMSes. Use a South African cellphone number.",
      wrong: "That code is wrong or has run out. Check it, or send a new one."
    }[state];
    if (plain) throw Object.assign(new Error(state), { plain });
    if (state === "error") throw new Error(state);
    if (ends) $("ends").textContent = ends;
    return state;
  };
  const secondStep = async () => {
    factor = must(await db.auth.mfa.listFactors()).all.find(f => f.factor_type === "totp" && f.status === "verified");
    if (factor) { show("second-step"); return $("second-code").focus(); }
    let state, problem = "";
    try { state = await sms({}); } catch (err) { if (!err.plain) throw err; state = "again"; problem = err.plain; } // there's a number, but the SMS didn't go
    if (state === "done") return editCompany();
    $("sms-other").hidden = state !== "wait"; $("sms-lost").hidden = state === "wait"; // a number that's been proven can't be changed here
    if (state === "phone") return smsCodes ? show("choose-step") : setUpApp();
    askSms(problem);
  };
  const askSms = problem => { $("sms-code").value = ""; show("sms-step"); $("sms-step").querySelector(".status").textContent = problem || ""; $("sms-code").focus(); };
  let number = null; // only while it's being set up
  onSend($("choose-step").querySelector("form"), "Sending…", async v => {
    await sms({ phone: v.phone }); number = v.phone;
    $("sms-other").hidden = false; $("sms-lost").hidden = true;
    askSms();
  });
  onSend($("sms-step").querySelector("form"), "Checking…", async v => {
    await sms({ code: v.code.replace(/\s/g, "") });
    number = null;
    await open(must(await db.auth.getUser()).user);
  });
  $("sms-again").addEventListener("click", async e => {
    const out = $("sms-step").querySelector(".status");
    e.target.disabled = true; out.textContent = "";
    try { out.textContent = await sms(number ? { phone: number } : {}) === "send" ? "We've sent a new code. The old one no longer works." : "We've just sent one. Give it a minute before you ask again."; }
    catch (err) { out.textContent = why(err); }
    e.target.disabled = false;
  });
  $("sms-other").addEventListener("click", () => show("choose-step"));
  $("use-sms").addEventListener("click", () => show("choose-step"));
  $("use-sms").hidden = !smsCodes;
  const setUpApp = async () => {
    for (const f of must(await db.auth.mfa.listFactors()).all) must(await db.auth.mfa.unenroll({ factorId: f.id })); // left over from not finishing last time
    factor = must(await db.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app", issuer: "Shuttlr" }));
    $("lock-link").href = factor.totp.uri; $("key").textContent = factor.totp.secret; $("qr").src = factor.totp.qr_code;
    show("lock-step");
  };
  $("use-app").addEventListener("click", async e => {
    e.target.disabled = true;
    try { await setUpApp(); } catch (err) { $("choose-step").querySelector(".status").textContent = why(err); }
    e.target.disabled = false;
  });
  for (const id of ["lock-step", "second-step"]) onSend($(id).querySelector("form"), "Checking…", async v => {
    must(await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: v.code.replace(/\s/g, "") }));
    $(id).querySelector("form").reset();
    await open(must(await db.auth.getUser()).user);
  });
  $("copy").addEventListener("click", async e => {
    try { await navigator.clipboard.writeText($("key").textContent); e.target.textContent = "Copied"; setTimeout(() => e.target.textContent = "Copy the key", 2000); }
    catch { getSelection().selectAllChildren($("key")); }
  });

  /* Company */
  const companyForm = $("company-step").querySelector("form");
  const editCompany = () => {
    let from = company;
    // Someone who just filled in the register form shouldn't have to type it all again
    if (!from) try { const r = JSON.parse(sessionStorage.getItem("shuttlr-company")); from = r && { name: r.company, contact_name: r.name, mobile: r.mobile, area: r.from }; } catch {}
    for (const f of companyForm.querySelectorAll("input")) f.value = (from && from[f.name]) || "";
    $("cancel").hidden = !company;
    document.querySelector("[data-new]").hidden = !!company; document.querySelector("[data-old]").hidden = !company;
    show("company-step");
  };
  onSend(companyForm, "Saving…", async v => {
    const saved = company ? db.from("companies").update(v).eq("id", company.id) : db.from("companies").insert(v);
    company = must(await saved.select().single());
    try { sessionStorage.removeItem("shuttlr-company"); } catch {}
    await home();
  });
  $("edit").addEventListener("click", editCompany);
  $("cancel").addEventListener("click", () => show("home"));

  /* Vehicles and drivers */
  const day = d => new Date(d + "T12:00").toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
  const standing = x => {
    if (x.status === "paused") return ["Paused. Contact us to sort it out.", "bad"];
    if (x.status !== "approved") return ["Waiting for our safety check", ""];
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
    return x.checked_until < today ? [`Documents ran out on ${day(x.checked_until)}`, "bad"] : [`Approved until ${day(x.checked_until)}`, "ok"];
  };
  const lists = {
    vehicles: { none: "No vehicles yet.", top: v => el("span", v.plate, "plate"), more: v => `${v.make}, ${v.seats} seat${v.seats === 1 ? "" : "s"}`, name: v => v.plate },
    drivers: { none: "No drivers yet.", top: d => el("h3", d.name), name: d => d.name }
  };
  const draw = async table => {
    const { none, top, more, name } = lists[table], box = $(table), ul = box.querySelector(".fleet");
    const rows = must(await db.from(table).select().order("created_at"));
    ul.replaceChildren(...rows.map(row => {
      const li = el("li", ""), info = el("div", ""), act = el("div", "", "sure");
      const [text, cls] = standing(row);
      info.append(top(row)); if (more) info.append(el("p", more(row))); info.append(el("p", text, cls));
      const button = (label, run, about) => { const b = el("button", label, "add"); b.type = "button"; if (about) b.setAttribute("aria-label", about); b.addEventListener("click", run); return b; };
      const ask = () => { act.replaceChildren(button("Yes, remove", remove, `Yes, remove ${name(row)}`), button("Keep", start)); act.firstChild.focus(); };
      const start = () => act.replaceChildren(button("Remove", ask, `Remove ${name(row)}`));
      const remove = async e => {
        e.target.disabled = true; box.querySelector("[data-list]").textContent = "";
        try { must(await db.from(table).delete().eq("id", row.id)); await draw(table); }
        catch (err) { start(); box.querySelector("[data-list]").textContent = why(err); }
      };
      start(); li.append(info, act);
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
      must(await db.from(table).insert({ ...v, company_id: company.id }));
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
    await Promise.all(Object.keys(lists).map(draw));
    show("home");
  };
  const open = async user => {
    signedIn = user.id;
    $("who").firstElementChild.textContent = user.email; $("who").hidden = false;
    // Without the second step the database answers as if there's no company
    company = must(await db.from("companies").select().maybeSingle());
    if (company) return home();
    const { currentLevel } = must(await db.auth.mfa.getAuthenticatorAssuranceLevel());
    await (currentLevel === "aal2" ? editCompany() : secondStep());
  };

  try { const r = JSON.parse(sessionStorage.getItem("shuttlr-company")); if (r) { $("email").value = r.email; $("phone").value = r.mobile; } } catch {}
  db.auth.onAuthStateChange(event => { if (event === "SIGNED_OUT" && signedIn) signedOut(); }); // e.g. signed out in another tab
  try {
    const { session } = must(await db.auth.getSession());
    if (session) await open(session.user); else show("email-step", false);
  } catch (err) {
    console.error(err);
    const again = el("button", "Try again", "btn"); again.addEventListener("click", () => location.reload());
    $("loading").replaceChildren(el("p", "We couldn't get your account. Check your connection.", "status"), again);
  }
})();
