// The emails about an account's ID number. Kept apart from index.ts so they can be checked without sending anything.
const SITE = "https://shuttlr.co.za", TEAM = "info@shuttlr.co.za";
const safe = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const firstName = name => {
  const first = String(name || "").trim().split(/\s+/)[0];
  return /^[A-Za-z\u00C0-\u024F'\u2019-]{2,20}$/.test(first) ? first[0].toUpperCase() + first.slice(1) : "";
};
const day = d => new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" }).format(new Date(d));

const words = {
  verified: () => ["You're verified", ["Your account has been successfully verified and set up with your ID number.", "You can carry on and use Shuttlr. When bookings open, you're ready to book."], "Open my account"],
  blocked: n => ["Your Shuttlr account is blocked", ["Someone else has been verified with the ID number on your account, so we've blocked your account. Each ID number can have one account.", `If you think this is a mistake, sign in and ask for a review by ${day(n.review_by)}. After that, the account is blocked permanently.`], "Ask for a review"],
  restored: () => ["Your account is open again", ["We've reviewed your account and unblocked it.", "Sign in and fill in your own ID number to carry on."], "Open my account"],
  refused: () => ["Your account stays blocked", ["We've reviewed your account and it's now permanently blocked, because its ID number belongs to another verified account.", "If you have questions, reply to this email."], null],
  recovery_added: () => ["You added a recovery email", ["Your Shuttlr account now has a recovery email. You can use it to get back in if you lose this one.", "If this wasn't you, change your password straight away and reply to this email."], "Open my account"],
  recovered: () => ["Your sign-in email was changed", ["Someone used the recovery email on your Shuttlr account to get back in. That address is now the sign-in email, and this one no longer works.", "If this was you, there's nothing to do. If it wasn't, reply to this email straight away and we'll help."], null],
  app_removed: () => ["Your authenticator app was removed", ["The authenticator app on your Shuttlr account was removed. You can still get your second code by email, or set up a new app.", "If this wasn't you, change your password straight away and reply to this email."], null],
  help: n => ["Someone needs a verification check", [`${n.email} signed up with an ID number that's already in use, and has asked for help.`, "Do the ID and selfie check with them. If they pass, their account goes live and the other one is blocked."], null],
  review: n => ["A blocked account wants a review", [`${n.email} has asked for a review of their blocked account.`, "Check their own ID and selfie before you decide."], null],
};

export const noticeEmail = n => {
  const [title, lines, button] = words[n.kind](n), team = n.kind === "help" || n.kind === "review";
  const first = firstName(n.name), hi = team ? "" : `<p style="margin:0 0 16px">${first ? `Hi ${safe(first)},` : "Hi there,"}</p>`;
  const html = `<!doctype html><html lang="en-ZA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(title)}</title></head><body style="margin:0;padding:0;background:#f1f1ef">
<div style="background:#f1f1ef;padding:20px 0"><table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;font-family:Arial,sans-serif;color:#17191c;font-size:17px;line-height:1.5">
<tr><td style="background:#ffc629;padding:20px 28px 0;font-size:26px;font-weight:bold">Shuttlr</td></tr>
<tr><td style="background:#ffc629;padding:12px 28px 22px;font-size:30px;line-height:1.15;font-weight:bold">${safe(title)}</td></tr>
<tr><td style="padding:28px 28px 8px">${hi}${lines.map(l => `<p style="margin:0 0 16px">${safe(l)}</p>`).join("")}${button ? `<p style="margin:8px 0 22px"><a href="${SITE}/app/account/" style="background:#17191c;color:#ffffff;text-decoration:none;font-weight:bold;padding:15px 26px;border-radius:8px;display:inline-block">${safe(button)}</a></p>` : ""}${team ? "" : `<p style="margin:0 0 22px"><b>The Shuttlr family</b></p>`}</td></tr>
${team ? "" : `<tr><td style="padding:16px 28px 26px;border-top:1px solid #e3e4e6;font-size:13px;color:#53575e">We'll never ask for your ID number, a selfie or your password by email or WhatsApp.</td></tr>`}</table></div></body></html>`;
  return { to: team ? TEAM : n.email, subject: title, html };
};
