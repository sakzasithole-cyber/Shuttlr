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

/** Run this once from the editor. It creates the tabs and asks for permission. */
function setup() {
  sheetFor('rider');
  sheetFor('operator');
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text(data.email))) return 'Invalid email';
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
  var book = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(TABS[type]);
  if (!sheet) {
    sheet = book.insertSheet(TABS[type]);
    var head = ['registered'].concat(COLUMNS[type], TRACKING, ['consent', 'repeat email']);
    sheet.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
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
