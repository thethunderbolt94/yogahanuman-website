/**
 * @OnlyCurrentDoc
 *
 * Sri Yoga Hanuman Temple: seva requests from the website.
 *
 * The Sevas page posts each request here. This script saves it as a row in the sheet it belongs to (tab
 * "Requests") and emails it to the temple. The page waits for the answer and then tells the visitor the request
 * has been received and that the temple will reach out.
 *
 * Set up (once): a Google Sheet > Extensions > Apps Script > paste this file as Code.gs > Deploy > New deployment >
 * Web app, Execute as: Me, Who has access: Anyone > Deploy, and allow it to send email as you and to use this
 * sheet. Put the web app address (https://script.google.com/macros/s/.../exec) in build.py as seva_endpoint.
 * To change where requests go, change TEMPLE below and deploy again (Manage deployments > edit > New version);
 * the address stays the same. Left empty, requests go to the Google account the script runs in (set up under
 * info@yogahanuman.org itself, that is the temple's own inbox, from and to info@). Step by step: docs/seva-requests.md
 */

var TEMPLE = 'info@yogahanuman.org';    // where every request is emailed; '' = the Google account the script runs in
var FROM_NAME = 'Sri Yoga Hanuman Temple website';
var MAX_PER_HOUR = 30;                  // more than this in an hour is a robot, not devotees
var TAB = 'Requests';
var HEAD = ['Received (Vancouver)', 'Name', 'Phone', 'Email', 'Seva', 'Where', 'Preferred date', 'Notes', 'Sent from', 'Emailed to temple'];

function doGet() {
  return answer_({ ok: true, service: 'seva requests' });
}

function doPost(e) {
  var p = (e && e.parameter) || {};
  if (p.extra) return answer_({ ok: true });   // the hidden field was filled in: a robot; say yes and do nothing

  var name = text_(p.name, 120);
  var phone = text_(p.phone, 40);
  var email = text_(p.email, 200);
  var seva = text_(p.seva, 200);
  var digits = phone.replace(/\D/g, '');
  if (!name || !seva || digits.length < 7 || digits.length > 15) return answer_({ ok: false, error: 'missing' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) email = '';
  var where = text_(p.where, 80);
  var date = text_(p.date, 80);
  var notes = text_(p.notes, 3000, true);
  var page = text_(p.page, 300);

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return answer_({ ok: false, error: 'busy' });
  try {
    var cache = CacheService.getScriptCache();
    var count = Number(cache.get('count') || 0);
    if (count >= MAX_PER_HOUR) return answer_({ ok: false, error: 'busy' });
    cache.put('count', String(count + 1), 3600);
    // the same request twice within ten minutes (a double tap, a resend) is kept once
    var key = 'same:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
      [name, digits, seva, where, date, notes].join('\n'), Utilities.Charset.UTF_8));
    if (cache.get(key)) return answer_({ ok: true, again: true });

    var when = Utilities.formatDate(new Date(), 'GMT-7', 'yyyy-MM-dd HH:mm');   // B.C. keeps UTC-7 all year
    var sheet = tab_();
    sheet.appendRow([when, name, phone, email, seva, where, date, notes, page, 'sending'].map(cell_));
    var row = sheet.getLastRow();

    var subject = /^Seva request: /.test(p.subject || '') ? text_(p.subject, 160) : 'Seva request: ' + seva;
    var body = text_(p.message, 6000, true) || [
      'Name: ' + name, 'Phone: ' + phone, 'Email: ' + (email || 'not given'), 'Seva: ' + seva,
      'Where: ' + where, 'Preferred date: ' + (date || 'no preference')
    ].concat(notes ? ['', 'Anything else:', notes] : []).join('\n');
    body += '\n\n' + [
      'Sent from the Sevas page of the temple website on ' + when + ' (Vancouver time).',
      email ? 'To answer, call ' + phone + ', or reply to this email: it goes to ' + email + '.' : 'To answer, call ' + phone + '. No email address was given.'
    ].join('\n');

    var to = TEMPLE || Session.getEffectiveUser().getEmail();
    var mail = { to: to, subject: subject, body: body, name: FROM_NAME };
    if (email) mail.replyTo = email;
    try {
      MailApp.sendEmail(mail);
    } catch (err) {
      sheet.getRange(row, HEAD.length).setValue(cell_('not sent: ' + String(err && err.message || err).slice(0, 200)));
      return answer_({ ok: false, error: 'mail' });
    }
    sheet.getRange(row, HEAD.length).setValue(cell_(to));
    cache.put(key, '1', 600);
    return answer_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function tab_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(TAB);
  if (!sheet) {
    sheet = book.insertSheet(TAB, 0);
    sheet.appendRow(HEAD);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEAD.length).setFontWeight('bold');
  }
  return sheet;
}

// Plain text only, trimmed and cut to length; line breaks kept only where asked for
function text_(v, max, lines) {
  var s = String(v == null ? '' : v).replace(/\r\n?/g, '\n');
  s = lines ? s.replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim().slice(0, max);
}

// A cell that starts like a formula (=, +, -, @) is stored as text, so a phone number such as +1 604... stays as typed
function cell_(v) {
  var s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function answer_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
