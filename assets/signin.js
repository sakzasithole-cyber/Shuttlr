/* Signing in, creating an account and resetting a password. Passengers and shuttles share this,
   and each page says what to do once someone is in: Account.start(signedIn, signedOut). */
window.Account = (() => {
  const $ = id => document.getElementById(id);
  const { must } = ShuttlrDb, shuttle = document.body.dataset.account === "shuttle";
  let open = SHUTTLR.signUps !== false;
  const text = `
    <div class="who-tabs" data-tabs>
      <a href="/app/account/"${shuttle ? "" : ' aria-current="page"'}>I need a ride</a><a href="/operators/account/"${shuttle ? ' aria-current="page"' : ""}>I drive a shuttle</a>
    </div>
    <div class="panel" id="in-step" data-step tabindex="-1" hidden>
      <h2>Sign in</h2>
      <form novalidate>
        <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" maxlength="200" required></div>
        <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="72" required></div>
        <p class="links tight"><button class="add" type="button" data-peek="password">Show password</button> <button class="add" type="button" data-go="forgot-step">Forgot password?</button> <button class="add" type="button" data-go="lost-step">Can't get into your email?</button></p>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Sign in</button>
      </form>
      <p class="or">New to Shuttlr?</p>
      <button class="btn light wide" type="button" data-go="up-step" data-open>Create an account</button>
      <div data-closed><p class="note">New accounts aren't open yet. ${shuttle ? "Register your company" : "Join the waiting list"} and we'll contact you when they are.</p>
      <a class="btn light wide" href="${shuttle ? "/operators/register/" : "/#register"}">${shuttle ? "Register my company" : "Join the waiting list"}</a></div>
    </div>
    <div class="panel" id="up-step" data-step tabindex="-1" hidden>
      <h2>Create an account</h2>
      <p class="note">${shuttle ? "For shuttle companies. It's free." : "Keep your ride requests in one place, on any phone. It's free."}</p>
      <form novalidate>
        ${shuttle ? "" : `<div class="pair">
          <div class="field"><label for="up-name">Name</label><input id="up-name" name="name" autocomplete="given-name" maxlength="100" required></div>
          <div class="field"><label for="up-surname">Surname</label><input id="up-surname" name="surname" autocomplete="family-name" maxlength="100" required></div>
        </div>
        <div class="field"><label for="up-mobile">Phone number</label><input id="up-mobile" name="mobile" type="tel" autocomplete="tel" maxlength="25" placeholder="082 123 4567" required></div>
        `}<div class="field"><label for="up-email">Email</label><input id="up-email" name="email" type="email" autocomplete="username" maxlength="200" required></div>
        ${shuttle ? "" : `<div class="field"><label for="up-id">South African ID number</label><input id="up-id" name="id" inputmode="numeric" autocomplete="off" maxlength="16" required></div>
        <p class="small under">We use it to check that it's you, and that each person has one account. It's stored securely and isn't shared with shuttles or other passengers.</p>
        `}<div class="field"><label for="up-password">Choose a password <small>(at least 8 characters)</small></label><input id="up-password" name="password" type="password" autocomplete="new-password" maxlength="72" data-new required></div>
        <div class="field"><label for="up-confirm">Confirm password</label><input id="up-confirm" name="confirm" type="password" autocomplete="new-password" maxlength="72" data-same="up-password" required></div>
        <p class="links tight"><button class="add" type="button" data-peek="up-password up-confirm">Show passwords</button></p>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Create account</button>
        <p class="small">See how we use your details in our <a href="/privacy/">privacy notice</a>.</p>
      </form>
      <p class="links"><button class="add" type="button" data-go="in-step">I already have an account</button></p>
    </div>
    <div class="panel" id="forgot-step" data-step tabindex="-1" hidden>
      <h2>Forgot your password?</h2>
      <p class="note">We'll email you a code, then you can choose a new one.</p>
      <form novalidate>
        <div class="field"><label for="forgot-email">Email</label><input id="forgot-email" name="email" type="email" autocomplete="username" maxlength="200" required></div>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Email me a code</button>
      </form>
      <p class="links"><button class="add" type="button" data-go="in-step">Back to sign in</button></p>
    </div>
    <div class="panel" id="code-step" data-step tabindex="-1" hidden>
      <h2>Check your email</h2>
      <p class="note" id="sent"></p>
      <form novalidate>
        <div class="field"><label for="code">Code from the email</label><input id="code" name="code" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required></div>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Continue</button>
      </form>
      <p class="links"><button class="add" type="button" id="again">Send a new code</button> <button class="add" type="button" id="code-back" data-go="in-step">Back to sign in</button> <button class="add" type="button" data-other>Get it another way</button></p>
    </div>
    <div class="panel" id="second-step" data-step tabindex="-1" hidden>
      <h2>One more code</h2>
      <p class="note">Open your authenticator app and type in the code for Shuttlr.</p>
      <form novalidate>
        <div class="field"><label for="second-code">Code from the app</label><input id="second-code" name="code" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></div>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Continue</button>
      </form>
      <p class="links"><button class="add" type="button" data-other>Get it another way</button></p>
      <p class="small">Lost your app? Tap "Get it another way" and we'll email you a code instead. Still stuck? Contact us at <a href="mailto:${SHUTTLR.contactEmail}">${SHUTTLR.contactEmail}</a>. We'll check it's really you before we reset this.</p>
    </div>
    <div class="panel" id="lost-step" data-step tabindex="-1" hidden>
      <h2>Can't get into your email?</h2>
      <p class="note">If you added a recovery email, we'll send a code there. It then becomes the email you sign in with.</p>
      <form novalidate>
        <div class="field"><label for="lost-email">The email you used to sign in with</label><input id="lost-email" name="email" type="email" autocomplete="username" maxlength="200" required></div>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Send the code</button>
      </form>
      <p class="links"><button class="add" type="button" data-go="in-step">Back to sign in</button></p>
      <p class="small">No recovery email? Contact us at <a href="mailto:${SHUTTLR.contactEmail}">${SHUTTLR.contactEmail}</a>. We'll check it's really you first.</p>
    </div>
    <div class="panel" id="prove-step" data-step tabindex="-1" hidden>
      <h2>Now your password</h2>
      <p class="note">This account has an authenticator app, so we also need the password you already use.</p>
      <form novalidate>
        <div class="field"><label for="prove-password">Password</label><input id="prove-password" name="password" type="password" autocomplete="current-password" maxlength="72" required></div>
        <p class="links tight"><button class="add" type="button" data-peek="prove-password">Show password</button></p>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Continue</button>
      </form>
      <p class="small">Forgot it too? Contact us at <a href="mailto:${SHUTTLR.contactEmail}">${SHUTTLR.contactEmail}</a>. We'll check it's really you first.</p>
    </div>
    <div class="panel" id="recovery-step" data-step tabindex="-1" hidden>
      <h2>Your recovery email</h2>
      <p class="note">Use a different inbox that only you can open. We'll send it a code to check it. It starts working after 3 days, and changing your password removes it.</p>
      <form novalidate>
        <div class="field"><label for="recovery-email">Recovery email</label><input id="recovery-email" name="email" type="email" autocomplete="off" maxlength="200" required></div>
        <div class="field"><label for="recovery-password">Your Shuttlr password</label><input id="recovery-password" name="password" type="password" autocomplete="current-password" maxlength="72" required></div>
        <p class="links tight"><button class="add" type="button" data-peek="recovery-password">Show password</button></p>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Send the code</button>
      </form>
      <p class="links"><button class="add" type="button" id="recovery-back">Back to my account</button></p>
    </div>
    <div class="panel" id="new-step" data-step tabindex="-1" hidden>
      <h2>Choose a new password</h2>
      <p class="note">Any other phone or computer that's signed in will be signed out.</p>
      <form novalidate>
        <div class="field"><label for="new-password">New password <small>(at least 8 characters)</small></label><input id="new-password" name="password" type="password" autocomplete="new-password" maxlength="72" data-new required></div>
        <div class="field"><label for="new-confirm">Confirm password</label><input id="new-confirm" name="confirm" type="password" autocomplete="new-password" maxlength="72" data-same="new-password" required></div>
        <p class="links tight"><button class="add" type="button" data-peek="new-password new-confirm">Show passwords</button></p>
        <p class="status" role="alert"></p>
        <button class="btn" type="submit">Save password</button>
      </form>
    </div>`;
  $("signin").innerHTML = text; // our own words only, never anyone's details

  const show = (id, focus = true) => {
    document.querySelectorAll("[data-step]").forEach(s => s.hidden = s.id !== id);
    document.querySelector("[data-tabs]").hidden = !["in-step", "up-step"].includes(id);
    document.querySelectorAll(".status").forEach(s => s.textContent = "");
    if (focus) { $(id).focus({ preventScroll: true }); scrollTo(0, 0); }
  };
  const el = (tag, words, cls) => Object.assign(document.createElement(tag), { textContent: words, className: cls || "" });

  const phone = v => {
    const n = v.replace(/[\s().-]/g, "").replace(/^00/, "+");
    if (/^0\d{9}$/.test(n)) return "+27" + n.slice(1);
    if (/^27\d{9}$/.test(n)) return "+" + n;
    return /^\+27\d{9}$/.test(n) || /^\+(?!27)\d{8,15}$/.test(n) ? n : null;
  };
  // A South African ID number starts with the birth date and ends with a check digit. The database checks this again.
  const idProblem = v => {
    const n = v.replace(/\s/g, "");
    if (!/^\d{13}$/.test(n)) return "Enter all 13 numbers of your ID.";
    const sum = [...n].reduce((t, c, i) => { const d = c * (i % 2 ? 2 : 1); return t + (d > 9 ? d - 9 : d); }, 0);
    const [yy, m, d] = [n.slice(0, 2), n.slice(2, 4), n.slice(4, 6)].map(Number), now = new Date();
    const date = y => { const t = new Date(y, m - 1, d); return t.getMonth() === m - 1 && t.getDate() === d && t <= now ? t : null; };
    const born = date(2000 + yy) || date(1900 + yy);
    if (sum % 10 || !born || n[10] > 2) return "Check the ID number. One of the numbers looks wrong.";
    if (new Date(born.getFullYear() + 18, born.getMonth(), born.getDate()) > now) return "You need to be 18 or older to have an account. Please ask a parent or guardian to sign up.";
    return "";
  };
  const problem = f => {
    const v = f.type === "password" || f.dataset.peeking ? f.value : f.value.trim();
    if (!v && !f.validity.badInput) return f.required ? "Please fill this in." : "";
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return "Check the email address, e.g. name@example.com.";
    if ("new" in f.dataset && v.length < 8) return "Use at least 8 characters.";
    if (f.dataset.same && v !== $(f.dataset.same).value) return "The passwords don't match.";
    if (f.name === "id") return idProblem(v);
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
    return !msg;
  };
  const why = err => {
    if (err.plain) return err.plain;
    console.error(err);
    if (err.code === "23505") return "You've already added that vehicle.";
    if (err.code === "P0001") return err.message;
    if (err.code === "invalid_credentials") return "That email or password is wrong. Try again, or tap \"Forgot password?\".";
    if (err.code === "otp_expired") return "That code is wrong or has run out. Check it, or send a new one.";
    if (err.code === "mfa_verification_failed") return "That code didn't match. Wait for the next one in the app and type that in.";
    if (err.code === "weak_password") return "That password is too easy to guess. Make it longer, or mix in numbers.";
    if (err.code === "same_password") return "That's your old password. Choose a different one.";
    if (err.code === "over_email_send_rate_limit") return "We can't send another code yet. Wait a minute, then try again.";
    if (err.status === 429) return "That's a lot of tries. Wait a few minutes, then try again.";
    if (err.code === "email_address_invalid") return "That email address doesn't work. Check it and try again.";
    return "That didn't work. Check your connection and try again.";
  };
  document.querySelectorAll("[data-step] input").forEach(f => {
    const out = el("p", "", "err"); out.id = f.id + "-err";
    f.closest(".field").append(out); f.setAttribute("aria-describedby", out.id);
    f.addEventListener("input", () => { if (f.hasAttribute("aria-invalid")) check(f); });
  });
  // Every form: check it, switch the button off while it sends, and say so if it fails
  const onSend = (form, busy, send) => {
    const fields = [...form.querySelectorAll("input")], button = form.querySelector("[type=submit]"), label = button.textContent;
    form.addEventListener("input", () => { form.querySelector(".status").textContent = ""; });
    form.addEventListener("submit", async e => {
      e.preventDefault();
      if (button.disabled) return;
      form.querySelector(".status").textContent = "";
      const bad = fields.filter(f => !check(f));
      if (bad.length) return bad[0].focus();
      button.disabled = true; button.textContent = busy;
      try { await send(Object.fromEntries(fields.map(f => [f.name, f.type === "tel" ? phone(f.value) : ["password", "confirm"].includes(f.name) ? f.value : f.value.trim()]))); }
      catch (err) { form.querySelector(".status").textContent = why(err); }
      finally { button.disabled = false; button.textContent = label; }
    });
  };
  const formIn = id => $(id).querySelector("form");

  // What they typed in the register form, so they don't have to type it again
  const typed = () => { try { const t = JSON.parse(sessionStorage.getItem("shuttlr-signup")) || {}; return t.at < Date.now() - 36e5 ? {} : t; } catch { return {}; } };

  let db, enter, leave, other, user = null, email = "", password = "", resetting = false, factor = null;
  let joining = null, ticket = null, special = null, second = false, typedIn = false; // while the second step is a code by email

  const peek = (f, on) => {
    f.type = on ? "text" : "password"; if (on) f.dataset.peeking = 1; else delete f.dataset.peeking;
  };
  const peeked = b => b.dataset.peek.split(" ").map($);
  const peekAll = (b, on) => { const f = peeked(b); f.forEach(x => peek(x, on)); b.textContent = `${on ? "Hide" : "Show"} password${f.length > 1 ? "s" : ""}`; };
  document.querySelectorAll("[data-peek]").forEach(b => b.addEventListener("click", () => peekAll(b, peeked(b)[0].type === "password")));
  const clear = () => { password = ""; document.querySelectorAll("[data-peek]").forEach(b => { peekAll(b, false); peeked(b).forEach(f => f.value = ""); }); };
  const boxes = ["email", "up-email", "forgot-email", "lost-email"].map($);
  document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => {
    const now = boxes.find(x => x.checkVisibility()); if (now) boxes.forEach(x => x.value = now.value);
    const home = user && special; clear(); special = null; show(home ? "home" : b.dataset.go);
  }));

  // The second step comes with a way back to the choices
  const choices = on => { document.querySelectorAll("[data-other]").forEach(b => b.hidden = !on); $("code-back").hidden = on; };
  document.querySelectorAll("[data-other]").forEach(b => b.addEventListener("click", () => { second = false; other(); }));
  const askApp = f => { factor = f; choices(!resetting); $("second-code").value = ""; show("second-step"); $("second-code").focus(); };

  /* An emailed code is a sign-in of its own, so the password sign-in gets a ticket for it to hand in.
     The database only counts it as the second step if both are there. */
  const askEmail = async () => {
    ticket = must(await db.rpc("start_email_step"));
    if (!ticket) { // this sign-in didn't use the password
      const was = user.email;
      await db.auth.signOut({ scope: "local" }); if (user) out();
      boxes.forEach(b => b.value = was); $("in-step").querySelector(".status").textContent = "Please sign in with your password first.";
      return;
    }
    email = user.email; resetting = false;
    must(await db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }));
    second = true; typedIn = false; askCode();
  };
  // They've just proved their email and set a password, so there's no need to email them again
  const both = async pass => {
    const { url, key } = SHUTTLR.database, side = supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "shuttlr-check" } });
    try {
      must(await side.auth.signInWithPassword({ email, password: pass }));
      must(await db.rpc("finish_email_step", { ticket: must(await side.rpc("start_email_step")) }));
      await side.auth.signOut({ scope: "local" });
    } catch (err) { console.error(err); } // they'll be asked for a second code instead
  };

  const askCode = () => {
    choices(second); $("code-back").textContent = user && special ? "Back to my account" : "Back to sign in";
    $("sent").replaceChildren(...(special ? special.sent : second ? ["We've sent a code to ", el("b", email), ". Check your spam folder if it isn't there in a minute."] : resetting
      ? ["If there's an account for ", el("b", email), ", we've sent it a code. Check your spam folder if it isn't there in a minute."]
      : ["We've sent a code to ", el("b", email), ". Check your spam folder if it isn't there in a minute. If you already have an account, sign in instead."]));
    $("code").value = ""; show("code-step"); $("code").focus();
  };
  onSend(formIn("in-step"), "Signing in…", async v => {
    if (v.email.toLowerCase() !== email) joining = null;
    email = v.email.toLowerCase(); password = v.password; resetting = false;
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error && error.code === "email_not_confirmed") { must(await db.auth.resend({ type: "signup", email })); return askCode(); }
    if (error) throw error;
    await go(data.user);
  });
  onSend(formIn("up-step"), "Creating…", async v => {
    joining = v.id ? { name: v.name, surname: v.surname, mobile: v.mobile, id: v.id } : null; // saved once their email is confirmed, and only kept in memory until then
    email = v.email.toLowerCase(); password = v.password; resetting = false;
    const { user, session } = must(await db.auth.signUp({ email, password }));
    if (session) return go(user);
    askCode();
  });
  onSend(formIn("forgot-step"), "Sending…", async v => {
    email = v.email.toLowerCase(); resetting = true;
    must(await db.auth.resetPasswordForEmail(email));
    askCode();
  });
  onSend(formIn("code-step"), "Checking…", async v => {
    if (special) return special.code(v.code.replace(/\s/g, ""));
    if (second) {
      if (!typedIn) must(await db.auth.verifyOtp({ email, token: v.code.replace(/\s/g, ""), type: "email" }));
      typedIn = true; // if the next part fails, the code itself can't be used again
      const ok = must(await db.rpc("finish_email_step", { ticket }));
      second = false; ticket = null;
      if (!ok) return other("That took too long. Please get a new code.");
      return go(must(await db.auth.getUser()).user);
    }
    const { user } = must(await db.auth.verifyOtp({ email, token: v.code.replace(/\s/g, ""), type: resetting ? "recovery" : "email" }));
    // Someone else may have tried this email before with a password of their own. Make sure it's this person's.
    if (!resetting && password) {
      const { error } = await db.auth.updateUser({ password });
      if (error && error.code !== "same_password") { await db.auth.signOut({ scope: "local" }); throw Object.assign(error, { plain: "Your email is confirmed, but we couldn't save your password. Go back and tap \"Forgot password?\" to set it." }); }
      await both(password);
    }
    await go(user);
  });
  $("again").addEventListener("click", async e => {
    const out = $("code-step").querySelector(".status");
    e.target.disabled = true; out.textContent = "";
    try { if (special) await special.again(); else must(await (second ? db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }) : resetting ? db.auth.resetPasswordForEmail(email) : db.auth.resend({ type: "signup", email }))); out.textContent = "We've sent a new code. The old one no longer works."; }
    catch (err) { out.textContent = why(err); }
    e.target.disabled = false;
  });
  onSend(formIn("second-step"), "Checking…", async v => {
    must(await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code: v.code.replace(/\s/g, "") }));
    formIn("second-step").reset();
    await go(must(await db.auth.getUser()).user);
  });
  onSend(formIn("new-step"), "Saving…", async v => {
    if (special) return special.finish(v.password);
    const { user } = must(await db.auth.updateUser({ password: v.password }));
    resetting = false;
    await db.auth.signOut({ scope: "others" });
    email = user.email; await both(v.password);
    await go(user);
  });

  /* A recovery email: adding one, and getting back in with it. The server checks everything (functions/recovery). */
  const recovery = async body => {
    const got = must(await db.functions.invoke("recovery", { body }));
    const plain = {
      wrong: "That code is wrong or has run out. Check it, or send a new one.",
      limit: "That's a lot of codes. Wait an hour, then try again.",
      unsent: "We couldn't send the code. Check the address and try again.",
      same: "That's the email you sign in with. Use a different one.",
      taken: "That email already has its own Shuttlr account. Use a different one.",
      password: "That password is wrong. Try again.",
      weak: "That password is too easy to guess. Make it longer, or mix in numbers.",
      "signed-out": "Please sign out, sign in again and then try this."
    }[got.state];
    if (plain) throw Object.assign(new Error(got.state), { plain });
    if (got.state === "error") throw new Error(got.state);
    return got;
  };
  onSend(formIn("lost-step"), "Sending…", async v => {
    const old = v.email.toLowerCase(), send = async () => { pass = (await recovery({ act: "start", email: old })).ticket; };
    let code = "", pass = "";
    await send();
    special = {
      sent: ["If ", el("b", old), " has a recovery email, we've sent a code there. Check your spam folder if it isn't there in a minute."],
      again: send,
      code: async c => { const { app } = await recovery({ act: "check", email: old, code: c, ticket: pass }); code = c; show(app ? "prove-step" : "new-step"); },
      finish: async word => {
        email = (await recovery({ act: "finish", email: old, code, ticket: pass, password: word })).email; special = null; resetting = false;
        await go(must(await db.auth.signInWithPassword({ email, password: word })).user);
      }
    };
    askCode();
  });
  onSend(formIn("prove-step"), "Checking…", v => special.finish(v.password));
  // Someone at the second step who can't open the email it goes to
  const lost = async () => { const was = user.email; await db.auth.signOut({ scope: "local" }); if (user) out(); boxes.forEach(b => b.value = was); show("lost-step"); };
  document.querySelectorAll("[data-lost]").forEach(b => b.addEventListener("click", lost));
  onSend(formIn("recovery-step"), "Sending…", async v => {
    const send = () => recovery({ act: "add", email: v.email.toLowerCase(), password: v.password });
    await send();
    special = {
      sent: ["We've sent a code to ", el("b", v.email.toLowerCase()), ". Check your spam folder if it isn't there in a minute."],
      again: send,
      code: async c => { await recovery({ act: "added", code: c }); special = null; clear(); formIn("recovery-step").reset(); await enter(user); }
    };
    askCode();
  });
  $("recovery-back").addEventListener("click", () => { clear(); show("home"); });
  /* The box on the account page */
  const recoveryBox = async () => {
    const box = $("recovery"), has = must(await db.rpc("recovery_email")), out = el("p", "", "status"); out.setAttribute("role", "alert");
    const button = (words, cls, act) => { const b = el("button", words, cls); b.type = "button"; b.addEventListener("click", act); return b; };
    box.replaceChildren(el("h2", "If you get locked out"), el("p", has ? `Your recovery email is ${has}.` : "Add a recovery email, so you can still get in if you lose this one."),
      button(has ? "Change it" : "Add a recovery email", has ? "add" : "btn light", () => { clear(); show("recovery-step"); }));
    if (shuttle && must(await db.auth.mfa.listFactors()).all.some(f => f.status === "verified")) {
      const row = el("p", "Lost the phone with your authenticator app? "), word = Object.assign(el("input"), { type: "password", autocomplete: "current-password", maxLength: 72, placeholder: "Your password" }), ask = () => { word.value = ""; word.setAttribute("aria-label", "Your password"); row.replaceChildren("Type your password to remove the app from your account. ", word, " ", button("Yes, remove it", "add", async e => {
        e.target.disabled = true;
        out.textContent = "";
        try { await recovery({ act: "remove-app", password: word.value }); word.value = ""; row.replaceChildren("Your app is removed. You can set up a new one next time you sign in."); } catch (err) { out.textContent = why(err); e.target.disabled = false; }
      }), " ", button("Keep it", "add", () => { word.value = ""; row.replaceChildren(first, start); })); };
      const first = "Lost the phone with your authenticator app? ", start = button("Remove the app", "add", ask);
      row.className = "app-row"; row.append(start); box.append(row);
    }
    box.append(out);
  };

  // Someone with an authenticator app needs it to set a new password, so an inbox alone can't get past it
  const go = async who => {
    if (resetting) {
      const { currentLevel, nextLevel } = must(await db.auth.mfa.getAuthenticatorAssuranceLevel());
      if (nextLevel === "aal2" && currentLevel !== "aal2") return askApp(must(await db.auth.mfa.listFactors()).totp.find(f => f.status === "verified"));
      return show("new-step");
    }
    user = who; clear();
    $("who").firstElementChild.textContent = who.email; $("who").hidden = false;
    document.querySelectorAll(".sign-in").forEach(a => a.textContent = "Account");
    await enter(who);
  };
  const out = () => {
    user = factor = ticket = joining = special = null; resetting = second = false; clear();
    try { sessionStorage.removeItem("shuttlr-signup"); } catch {} // the next person here mustn't see it
    $("who").hidden = true;
    document.querySelectorAll("form").forEach(f => f.reset());
    document.querySelectorAll(".sign-in").forEach(a => a.textContent = "Sign in");
    leave(); show("in-step", false);
  };
  $("out").addEventListener("click", async () => { await db.auth.signOut({ scope: "local" }); if (user) out(); });

  /* The welcome email. The server sends it once, and this remembers not to ask again. */
  const welcome = async kind => {
    const mark = `shuttlr-welcomed-${kind}-${user.id}`;
    try {
      if (localStorage.getItem(mark)) return;
      const { state } = must(await db.functions.invoke("welcome", { body: { kind } }));
      if (state === "sent" || state === "done") localStorage.setItem(mark, "1");
    } catch (err) { console.error(err); } // it tries again next time
  };

  // The private link shows the form while new accounts are hidden, until the tab is closed. Only the form is hidden, so this isn't a lock.
  const invited = async () => {
    try {
      const code = (location.hash.match(/^#try-(\w+)$/) || [])[1] || sessionStorage.getItem("shuttlr-try");
      if (!code || !SHUTTLR.tryCode) return false;
      const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)));
      if ([...sum].map(b => b.toString(16).padStart(2, "0")).join("") !== SHUTTLR.tryCode) return false;
      sessionStorage.setItem("shuttlr-try", code); // so it carries over to the other tab, passenger or shuttle
      return true;
    } catch { return false; }
  };
  const start = async (onEnter, onLeave, onOther) => {
    enter = onEnter; leave = onLeave; other = onOther;
    open = open || await invited();
    document.querySelectorAll("[data-open]").forEach(b => b.hidden = !open); document.querySelectorAll("[data-closed]").forEach(b => b.hidden = open);
    try {
      db = await ShuttlrDb.open();
      db.auth.onAuthStateChange(event => { if (event === "SIGNED_OUT" && user) out(); }); // e.g. signed out in another tab
      const { session } = must(await db.auth.getSession());
      if (session) return await go(session.user);
      const was = typed().email;
      if (was) boxes.forEach(b => b.value = was);
      show(open && (was || /^#(new$|try-)/.test(location.hash)) ? "up-step" : "in-step", false);
    } catch (err) {
      console.error(err);
      const again = el("button", "Try again", "btn"); again.addEventListener("click", () => location.reload());
      show("loading", false); $("loading").replaceChildren(el("p", "We couldn't get your account. Check your connection.", "status"), again);
    }
  };
  return { $, el, must, show, why, onSend, formIn, phone, typed, start, go, askApp, askEmail, recoveryBox, welcome, idProblem, joined: () => { const j = joining; joining = null; return j; }, db: () => db };
})();
