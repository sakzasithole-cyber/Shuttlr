// Site settings. Everything here is public, so never put passwords in it.
window.SHUTTLR = {
  // Web app URL from Google Apps Script (ends in /exec). See README.md.
  // While this is empty the forms tell people registration isn't open.
  endpoint: "https://script.google.com/macros/s/AKfycbxH-yD5qAj6meX1bKXEoKgv2G5tOiwJ_TBIEdMxHk-39HsG1kPdukmqtfwHLtQt0Ti3zg/exec",

  // Google Maps key for suggesting suburbs and towns. Visitors can see it, so it must be
  // restricted to your website and to the Places API (New). See README.md.
  googleMapsKey: "",

  // Shown in the footer and on the privacy page once filled in.
  contactEmail: "info@shuttlr.co.za",

  // Full profile links, e.g. "https://www.instagram.com/yourname". Empty ones stay hidden.
  social: { Instagram: "", TikTok: "", Facebook: "", X: "", WhatsApp: "" }
};
