// Site settings. Everything here is public, so never put passwords in it.
window.SHUTTLR = {
  // Web app URL from Google Apps Script (ends in /exec). See README.md.
  // While this is empty the forms tell people registration isn't open.
  endpoint: "https://script.google.com/macros/s/AKfycbxH-yD5qAj6meX1bKXEoKgv2G5tOiwJ_TBIEdMxHk-39HsG1kPdukmqtfwHLtQt0Ti3zg/exec",

  // Google Maps key for suggesting suburbs and towns. Visitors can see it, so it must be
  // restricted to your website and to the Places API (New). See README.md.
  googleMapsKey: "",

  // The accounts database. This key only lets people sign in and reach their own details,
  // so it's meant to be public. Never put a "secret" or "service_role" key here.
  database: { url: "https://bduymfyojaqinrbcpyhm.supabase.co", key: "sb_publishable_fGFnB28YsCm7cxl0IcNnBw_nQtSbLGU" },

  // Shows the form for creating an account. While it's false they're sent to the waiting list, and people with accounts can still sign in.
  signUps: false,

  // A private link still shows the form, for testing: /app/account/#try-CODE. This is only the code's SHA-256, so the code
  // can't be read from here. To end the link, empty this. To make a new one, put a new code's SHA-256 here.
  tryCode: "249c153f7008efbbf4535515ba78021a719df1ad706ec53785768bdc1f7eef8b",

  // Offers sign-in codes by SMS as well as the authenticator app. Turn it on once BulkSMS is set up. See README.md.
  smsCodes: false,

  // Opens the camera on the "Get verified" page. Turn it on once an ID checking service is connected.
  selfieChecks: false,

  // Shown in the footer and on the privacy page once filled in.
  contactEmail: "info@shuttlr.co.za",

  // Full profile links, e.g. "https://www.instagram.com/yourname". Empty ones stay hidden.
  social: { Instagram: "", TikTok: "", Facebook: "", X: "", WhatsApp: "" }
};
