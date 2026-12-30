// The welcome emails. Kept apart from index.ts so they can be opened and checked without sending anything.
const SITE = "https://shuttlr.co.za";
const track = "?utm_source=welcome&utm_medium=email&utm_campaign=account";

const words = {
  rider: {
    subject: "You're in! Welcome to the Shuttlr family",
    title: "Hoot hoot! You're in.",
    intro: "Sign-up successful! Welcome to the Shuttlr family. Leave the car at home, bring your friends, and we'll sort out the ride.",
    next: "What to do next",
    steps: [
      ["Find your event", "Look through festivals, concerts and matches, or see what's on near you in the calendar."],
      ["Ask for a ride", "Tell us where you're leaving from and how many of you are going. There's nothing to pay yet."],
      ["Verify that it's you", "Before you can book, we'll check your ID number and a live selfie, to keep everyone on board safe. We'll tell you when it's time. Please don't send them by email or WhatsApp."],
    ],
    button: ["Find an event", `${SITE}/app/${track}#events`],
    also: ["Can't find your event? Add it", `${SITE}/app/${track}#add`],
  },
  shuttle: {
    subject: "You're in! Welcome to the Shuttlr family",
    title: "Hoot hoot! You're in.",
    intro: "Sign-up successful! Welcome to the Shuttlr family. We bring the festival, concert and match crowds together, and you get them there and back.",
    next: "What to do next",
    steps: [
      ["Add your vehicles and drivers", "It takes a few minutes in your account."],
      ["Get your papers ready", "Have a look at what we'll need, so there are no surprises. Please don't email any documents yet."],
      ["We do the safety check", "Every company, vehicle and driver is vetted before the first trip. We'll contact you about it."],
    ],
    button: ["Open my account", `${SITE}/operators/account/${track}`],
    also: ["See what we need from you", `${SITE}/operators/${track}#requirements`],
  },
};

const safe = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** First names only, and only if it looks like one. */
export const firstName = name => {
  const first = String(name || "").trim().split(/\s+/)[0];
  return /^[A-Za-z\u00C0-\u024F'\u2019-]{2,20}$/.test(first) ? first[0].toUpperCase() + first.slice(1) : "";
};

export const welcomeEmail = (kind, name) => {
  const w = words[kind], first = firstName(name), hi = first ? `Hi ${first},` : "Hi there,";
  const small = "You're getting this once because an account was made at shuttlr.co.za with this address. If it wasn't you, reply and we'll remove it.";
  const step = ([head, body], i) => `<tr><td valign="top" width="46" style="padding:0 0 18px;font-size:34px;line-height:1;font-weight:bold">${i + 1}</td><td valign="top" style="padding:0 0 18px"><b>${safe(head)}</b><br><span style="color:#53575e">${safe(body)}</span></td></tr>`;
  const html = `<!doctype html><html lang="en-ZA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(w.subject)}</title></head><body style="margin:0;padding:0;background:#f1f1ef">
<div style="display:none;max-height:0;overflow:hidden">Here's what to do next.</div>
<div style="background:#f1f1ef;padding:20px 0"><table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;font-family:Arial,sans-serif;color:#17191c;font-size:17px;line-height:1.5">
<tr><td style="background:#ffc629;padding:20px 28px 0;font-size:26px;font-weight:bold">Shuttlr</td></tr>
<tr><td style="background:#ffc629;padding:12px 28px 20px;font-size:34px;line-height:1.15;font-weight:bold">${safe(w.title)}</td></tr>
<tr><td style="background:#0b1020"><img src="${SITE}/assets/welcome.gif" width="560" alt="A shuttle full of friends driving at night to a festival with its lights on" style="display:block;width:100%;height:auto;border:0;color:#ffffff"></td></tr>
<tr><td style="padding:28px 28px 4px"><p style="margin:0 0 16px">${safe(hi)}</p><p style="margin:0 0 22px">${safe(w.intro)}</p><p style="margin:0 0 16px;font-size:21px;font-weight:bold">${safe(w.next)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:17px;line-height:1.45">${w.steps.map(step).join("")}</table>
<p style="margin:8px 0 16px"><a href="${safe(w.button[1])}" style="background:#17191c;color:#ffffff;text-decoration:none;font-weight:bold;padding:15px 26px;border-radius:8px;display:inline-block">${safe(w.button[0])}</a></p>
<p style="margin:0 0 24px"><a href="${safe(w.also[1])}" style="color:#17191c;font-weight:bold">${safe(w.also[0])}</a></p>
<p style="margin:0 0 22px">See you on the road,<br><b>The Shuttlr family</b></p></td></tr>
<tr><td style="padding:16px 28px 26px;border-top:1px solid #e3e4e6;font-size:13px;color:#53575e">${safe(small)}</td></tr></table></div></body></html>`;
  return { subject: w.subject, html };
};
