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
// Only these names go into the welcome email, so nobody can use the form to send their own words
var EVENTS = ['Soweto Derby', 'Cape Town Cycle Tour', 'Cape Town International Jazz Festival', 'Splashy Fen', 'Two Oceans Marathon',
  'Delicious Festival', 'AfrikaBurn', 'Ultra Cape Town', 'Ultra Johannesburg', 'MTN Bushfire', 'Comrades Marathon', 'Cricket World Cup',
  'National Arts Festival', 'Durban July'];

/** Run this once from the editor. It creates the tabs and asks for permission. */
function setup() {
  sheetFor('rider');
  sheetFor('operator');
  emailList();
  MailApp.getRemainingDailyQuota();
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
    var v = text(data[k]);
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
    var sheet = emailList(), last = sheet.getLastRow(), email = text(data.email).toLowerCase();
    var rows = last > 1 ? sheet.getRange(2, 1, last - 1, 6).getValues() : [];
    if (!rows.some(function (r) { return String(r[0]).toLowerCase() === email; })) {
      var first = text(data.name).split(/\s+/)[0];
      first = /^[A-Za-z\u00C0-\u024F'\u2019-]{2,20}$/.test(first) ? first.charAt(0).toUpperCase() + first.slice(1) : '';
      var event = EVENTS.indexOf(text(data.event)) < 0 ? '' : text(data.event);
      var row = [email, first, event, new Date(), 'Subscribed', ''];
      sheet.getRange(last + 1, 1, 1, 6).setValues([["'" + email, first && "'" + first, event, row[3], row[4], '']]);
      rows.push(row);
    }
    // Google limits emails per day. Anyone missed is picked up by later sign-ups.
    var sent = 0;
    for (var i = 0; i < rows.length && sent < 3; i++) {
      if (rows[i][4] !== 'Subscribed' || rows[i][5]) continue;
      if (MailApp.getRemainingDailyQuota() <= 10) break; // kept for operator alerts
      sent++;
      var result = 'Sent';
      try { MailApp.sendEmail(welcomeEmail(rows[i][0], rows[i][1], rows[i][2])); } catch (err) { console.error(err); result = 'Failed'; }
      sheet.getRange(i + 2, 6, 1, 1).setValues([[result]]);
    }
  } catch (err) {
    console.error(err);
  }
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
  return { to: to, name: 'Shuttlr', subject: "Hoot hoot! You're on the Shuttlr list", htmlBody: html,
    body: [hi].concat(lines, ["See what's coming up: " + link, bye + '\n' + from, small]).join('\n\n') };
}

/** Emails whoever owns the script. A mail failure never loses the registration. */
function notifyOwner(data) {
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(),
      'New Shuttlr operator: ' + text(data.company).replace(/\s+/g, ' '),
      COLUMNS.operator.map(function (k) { return k + ': ' + text(data[k]); }).join('\n'));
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
