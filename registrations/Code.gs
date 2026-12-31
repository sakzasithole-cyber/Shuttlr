/**
 * Saves Shuttlr registrations into a Google Sheet. Setup steps are in README.md.
 * SHEET_ID is only needed when the script isn't attached to the sheet.
 */
var SHEET_ID = '';
var COLUMNS = {
  rider: ['name', 'email', 'mobile', 'event', 'from', 'placeId', 'people'],
  operator: ['company', 'name', 'mobile', 'email', 'from', 'placeId', 'vehicles', 'seats', 'licence', 'border', 'notes']
};
var REQUIRED = {
  rider: ['name', 'email', 'event', 'from', 'people'],
  operator: ['company', 'name', 'mobile', 'email', 'from', 'vehicles', 'seats', 'licence', 'border']
};
var TRACKING = ['source', 'medium', 'campaign', 'referrer'];
var TABS = { rider: 'Riders', operator: 'Operators' };
var SITE = 'https://shuttlr.co.za';
var FROM = 'info@shuttlr.co.za';

/**
 * Run this from the editor after any change. It asks for permission, creates the tabs, puts
 * riders who joined earlier on the email list, and sends or retries their welcome emails.
 */
function setup() {
  sheetFor('operator');
  MailApp.getRemainingDailyQuota();
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var riders = sheetFor('rider'), last = riders.getLastRow();
    (last > 1 ? riders.getRange(2, 1, last - 1, 5).getValues() : []).forEach(function (r) {
      if (!/@example\.com$/i.test(r[2])) addToList({ name: r[1], email: r[2], event: r[4] }, r[0]);
    });
    listRows().forEach(function (r, i) { if (r[5] === 'Failed') emailList().getRange(i + 2, 6, 1, 1).setValues([['']]); });
    var count = sendWelcomes(100);
    console.log('Setup finished. Welcome emails sent: ' + count.sent + ', failed: ' + count.failed);
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return reply({ ok: true, message: 'Shuttlr registrations are running.' });
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    // Hidden field that only bots fill in. Say yes, save nothing.
    if (data.website) return reply({ ok: true });

    var error = problemWith(data);
    if (error) return reply({ ok: false, error: error });

    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      if (tooMany(data)) return reply({ ok: false, error: 'Busy' });
      save(data);
      if (data.type === 'rider') welcome(data);
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
    return reply({ ok: false, error: 'Could not save' });
  }
  if (data.type === 'operator') notifyOwner(data);
  return reply({ ok: true });
}

/**
 * Slows down bots. Google doesn't tell us who is sending, so the limits are on everyone together
 * (60 a minute) and on each email address (5 an hour). The site keeps what people typed, so they can try again.
 */
function tooMany(data) {
  return overLimit(inbox(data.email).slice(0, 100), 5, 3600) || overLimit('all', 60, 60);
}

/** The inbox behind an address, so name+1@ and name+2@ count as one. Gmail ignores dots too. */
function inbox(email) {
  var parts = text(email).toLowerCase().split('@'), name = parts[0].split('+')[0], gmail = /^(gmail|googlemail)\.com$/.test(parts[1]);
  return (gmail ? name.replace(/\./g, '') : name) + '@' + (gmail ? 'gmail.com' : parts[1]);
}

/** Counts one more use of `key` in the current stretch of time, or says the limit has been reached. */
function overLimit(key, most, seconds) {
  var cache = CacheService.getScriptCache(), slot = key + '|' + Math.floor(Date.now() / 1000 / seconds);
  var count = Number(cache.get(slot)) || 0;
  if (count >= most) return true;
  cache.put(slot, String(count + 1), seconds);
  return false;
}

function problemWith(data) {
  if (!data || !Object.prototype.hasOwnProperty.call(COLUMNS, data.type)) return 'Unknown form';
  if (data.consent !== true) return 'Consent is required';
  var missing = REQUIRED[data.type].filter(function (k) { return !text(data[k]); });
  if (missing.length) return 'Missing: ' + missing.join(', ');
  if (!/^[^\s@,;:<>()"]+@[^\s@,;:<>()"]+\.[^\s@,;:<>()"]{2,}$/.test(text(data.email))) return 'Invalid email';
  return '';
}

function save(data) {
  var sheet = sheetFor(data.type);
  var last = sheet.getLastRow();
  var emailColumn = COLUMNS[data.type].indexOf('email') + 2;
  var email = text(data.email).toLowerCase();
  var repeat = last > 1 && sheet.getRange(2, emailColumn, last - 1, 1).getValues()
    .some(function (row) { return String(row[0]).toLowerCase() === email; });

  // The leading apostrophe makes Sheets store plain text, so nobody can submit a formula
  // and "+27" numbers survive.
  var values = COLUMNS[data.type].concat(TRACKING).map(function (k) {
    var v = text(data[k]).slice(0, k === 'notes' ? 1000 : 200);
    return /^\d{1,5}$/.test(v) ? Number(v) : v && "'" + v;
  });
  var row = [new Date()].concat(values, ['Yes', repeat ? 'Yes' : '']);
  sheet.getRange(last + 1, 1, 1, row.length).setValues([row]);
  SpreadsheetApp.flush();
}

function sheetFor(type) {
  return tab(TABS[type], ['registered'].concat(COLUMNS[type], TRACKING, ['consent', 'repeat email']));
}

function emailList() {
  return tab('Email list', ['email', 'first name', 'event', 'joined', 'status', 'welcome email']);
}

function tab(name, head) {
  var book = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(name);
  if (!sheet) {
    sheet = book.insertSheet(name);
    sheet.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Adds a rider to the Email list tab once, then sends any welcome emails that are due.
 * To stop emailing someone, change their status to Stopped. Don't delete the row.
 * A failure here never loses the registration.
 */
function welcome(data) {
  try {
    addToList(data, new Date());
    sendWelcomes(3);
  } catch (err) {
    console.error(err);
  }
}

function listRows() {
  var sheet = emailList(), last = sheet.getLastRow();
  return last > 1 ? sheet.getRange(2, 1, last - 1, 6).getValues() : [];
}

/** Only names on our own events list go into the email, so nobody can use the form to send their own words. */
function knownEvent(name) {
  try {
    var events = JSON.parse(UrlFetchApp.fetch(SITE + '/app/events.json').getContentText()).events;
    return events.some(function (e) { return e.name === name; }) ? name : '';
  } catch (err) {
    console.error(err);
    return '';
  }
}

function addToList(data, joined) {
  var email = text(data.email).toLowerCase(), rows = listRows();
  if (rows.some(function (r) { return inbox(r[0]) === inbox(email); })) return;
  var first = text(data.name).split(/\s+/)[0];
  first = /^[A-Za-z\u00C0-\u024F'\u2019-]{2,20}$/.test(first) ? first.charAt(0).toUpperCase() + first.slice(1) : '';
  var event = knownEvent(text(data.event));
  emailList().getRange(rows.length + 2, 1, 1, 6).setValues([["'" + email, first && "'" + first, event, joined, 'Subscribed', '']]);
}

/** Sends up to `most` waiting emails. Without a ZeptoMail token they simply keep waiting. */
function sendWelcomes(most) {
  var token = text(PropertiesService.getScriptProperties().getProperty('ZEPTO_TOKEN')).replace(/^Zoho-enczapikey\s*/i, '');
  var count = { sent: 0, failed: 0 };
  if (!token) { console.log('No ZEPTO_TOKEN yet, so no welcome emails were sent.'); return count; }
  var sheet = emailList(), rows = listRows();
  for (var i = 0; i < rows.length && count.sent + count.failed < most; i++) {
    if (rows[i][4] !== 'Subscribed' || rows[i][5]) continue;
    // At most 100 an hour. The rest wait, and go out as more people join or when setup is run.
    if (overLimit('welcome', 100, 3600)) break;
    var ok = false;
    try { ok = sendEmail(token, welcomeEmail(rows[i][0], rows[i][1], rows[i][2])); } catch (err) { console.error(err); }
    count[ok ? 'sent' : 'failed']++;
    sheet.getRange(i + 2, 6, 1, 1).setValues([[ok ? 'Sent' : 'Failed']]);
    SpreadsheetApp.flush();
  }
  return count;
}

function sendEmail(token, mail) {
  var res = UrlFetchApp.fetch('https://api.zeptomail.com/v1.1/email', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Zoho-enczapikey ' + token },
    payload: JSON.stringify({ from: { address: FROM, name: 'Shuttlr' }, to: [{ email_address: { address: mail.to } }], subject: mail.subject, htmlbody: mail.html })
  });
  var ok = res.getResponseCode() >= 200 && res.getResponseCode() < 300;
  if (!ok) console.error('ZeptoMail said ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 500));
  return ok;
}

function welcomeEmail(to, first, event) {
  var hi = first ? 'Hi ' + first + ',' : 'Hi there,';
  var list = "You're on the waiting list" + (event ? ' for ' + event : '') + '.';
  var lines = [
    'Welcome to the Shuttlr family. ' + list,
    "We look forward to getting you there and back easily and safely. Leave the car at home, bring your friends, and we'll sort out the ride.",
    "We'll email you when bookings open. Until then, there's nothing to pay."
  ];
  var link = SITE + '/app/?utm_source=welcome&utm_medium=email#events';
  var bye = 'See you on the road,', from = 'The Shuttlr family';
  var small = "You're getting this because someone joined the waiting list at shuttlr.co.za with this address. If it wasn't you, or you don't want our emails, reply STOP and we'll take you off the list.";
  var p = function (t) { return '<p style="margin:0 0 16px">' + t + '</p>'; };
  var html = '<div style="background:#f1f1ef;padding:20px 0"><table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;font-family:Arial,sans-serif;color:#17191c;font-size:17px;line-height:1.5">' +
    '<tr><td style="background:#ffc629;padding:22px 28px 0;font-size:26px;font-weight:bold">Shuttlr</td></tr>' +
    '<tr><td style="background:#ffc629;padding:14px 28px 6px;font-size:32px;line-height:1.15;font-weight:bold">Hoot hoot! You&#39;re on the list.</td></tr>' +
    '<tr><td style="background:#ffc629"><img src="' + SITE + '/assets/email.png" width="560" alt="A yellow scene with a shuttle full of friends on the way to a festival" style="display:block;width:100%;height:auto;border:0"></td></tr>' +
    '<tr><td style="padding:28px 28px 12px">' + p(hi) + lines.map(p).join('') +
    '<p style="margin:24px 0"><a href="' + link.replace('&', '&amp;') + '" style="background:#17191c;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:8px;display:inline-block">See what&#39;s coming up</a></p>' +
    p(bye + '<br><b>' + from + '</b>') + '</td></tr>' +
    '<tr><td style="padding:16px 28px 26px;border-top:1px solid #e3e4e6;font-size:13px;color:#53575e">' + small + '</td></tr></table></div>';
  return { to: to, subject: "Hoot hoot! You're on the Shuttlr list", html: html };
}

/** Emails whoever owns the script, at most 10 times an hour. The sheet always has them all. A mail failure never loses the registration. */
function notifyOwner(data) {
  try {
    if (overLimit('notify', 10, 3600)) return;
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'New Shuttlr operator registration',
      'Someone filled in the operator form with these details. Nobody has checked them.\n\n' +
      COLUMNS.operator.map(function (k) { return k + ': ' + text(data[k]).replace(/\s+/g, ' ').slice(0, 300); }).join('\n'));
  } catch (err) {
    console.error(err);
  }
}

function text(v) {
  return v === undefined || v === null ? '' : String(v).trim().slice(0, 1000);
}

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
