// tools/seva-requests.gs, run in Node with stand-ins for the Google services it uses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'tools', 'seva-requests.gs'), 'utf8');

function google(opts = {}) {
  const src = opts.temple === undefined ? SRC : SRC.replace(/^var TEMPLE = '[^']*';/m, "var TEMPLE = '" + opts.temple + "';");
  const rows = [], mails = [], store = new Map();
  const sheet = {
    appendRow: r => rows.push(Array.from(r)),   // copied out of the sandbox, so it compares as a plain array
    getLastRow: () => rows.length,
    setFrozenRows: () => {},
    getRange: (r, c) => ({ setValue: v => { rows[r - 1][c - 1] = v; }, setFontWeight: () => {} })
  };
  let made = false;
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => (made ? sheet : null), insertSheet: () => { made = true; return sheet; } }) },
    MailApp: { sendEmail: m => { if (opts.mailFails) throw new Error('quota'); mails.push(m); } },
    CacheService: { getScriptCache: () => ({ get: k => (store.has(k) ? store.get(k) : null), put: (k, v) => store.set(k, v) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !opts.locked, releaseLock: () => {} }) },
    Utilities: {
      formatDate: () => '2026-12-14 13:05',
      computeDigest: (alg, s) => [...crypto.createHash('sha256').update(s, 'utf8').digest()],
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64url'),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    ContentService: { createTextOutput: s => ({ setMimeType: () => JSON.parse(s) }), MimeType: { JSON: 'json' } }
  };
  vm.createContext(g);
  vm.runInContext(src, g);
  return { g, rows, mails, store, post: p => g.doPost({ parameter: p }) };
}

const GOOD = {
  name: 'Lakshmi Rao', phone: '+1 604 555 0100', email: 'lakshmi@example.com', seva: 'Vehicle Pooja', where: 'At the temple',
  date: 'December 20, 2026', notes: 'Morning if possible', subject: 'Seva request: Vehicle Pooja',
  message: 'Namaste,\r\n\r\nI would like to request a seva.\r\n\r\nName: Lakshmi Rao', page: 'https://thrivelabs.ca/hanumantemple-demo/sevas/', extra: ''
};

test('a good request is saved as a row and emailed to the temple, replies going to the visitor', () => {
  const s = google();
  assert.deepStrictEqual(s.post(GOOD), { ok: true });
  assert.strictEqual(s.rows.length, 2, 'heading and one request');
  assert.strictEqual(s.rows[0][0], 'Received (Vancouver)');
  assert.deepStrictEqual(s.rows[1], ['2026-12-14 13:05', 'Lakshmi Rao', "'+1 604 555 0100", 'lakshmi@example.com', 'Vehicle Pooja', 'At the temple',
    'December 20, 2026', 'Morning if possible', 'https://thrivelabs.ca/hanumantemple-demo/sevas/', 'info@yogahanuman.org']);
  assert.strictEqual(s.mails.length, 1);
  const m = s.mails[0];
  assert.strictEqual(m.to, 'info@yogahanuman.org');
  assert.strictEqual(m.replyTo, 'lakshmi@example.com');
  assert.strictEqual(m.name, 'Sri Yoga Hanuman Temple website');
  assert.strictEqual(m.subject, 'Seva request: Vehicle Pooja');
  assert.ok(m.body.startsWith('Namaste,\n\nI would like to request a seva.\n\nName: Lakshmi Rao'), m.body);
  assert.ok(/reply to this email: it goes to lakshmi@example\.com\./.test(m.body));
});

test('no email given: no Reply-To, and the email says to call', () => {
  const s = google();
  assert.strictEqual(s.post(Object.assign({}, GOOD, { email: '' })).ok, true);
  assert.strictEqual(s.mails[0].replyTo, undefined);
  assert.ok(/To answer, call \+1 604 555 0100\. No email address was given\./.test(s.mails[0].body));
});

test('a broken email address is dropped, not trusted as Reply-To', () => {
  const s = google();
  assert.strictEqual(s.post(Object.assign({}, GOOD, { email: 'not an email' })).ok, true);
  assert.strictEqual(s.mails[0].replyTo, undefined);
});

test('missing name, seva or a real phone number: nothing saved, nothing sent', () => {
  for (const bad of [{ name: '' }, { seva: '' }, { phone: '' }, { phone: '12345' }, { phone: '1234567890123456' }]) {
    const s = google();
    assert.deepStrictEqual(s.post(Object.assign({}, GOOD, bad)), { ok: false, error: 'missing' }, JSON.stringify(bad));
    assert.strictEqual(s.mails.length, 0);
    assert.strictEqual(s.rows.length, 0);
  }
});

test('the hidden field filled in: answered yes, nothing saved or sent', () => {
  const s = google();
  assert.deepStrictEqual(s.post(Object.assign({}, GOOD, { extra: 'http://spam.example' })), { ok: true });
  assert.strictEqual(s.mails.length, 0);
  assert.strictEqual(s.rows.length, 0);
});

test('the same request twice is sent once; a different one is sent', () => {
  const s = google();
  assert.strictEqual(s.post(GOOD).ok, true);
  assert.deepStrictEqual(s.post(GOOD), { ok: true, again: true });
  assert.strictEqual(s.mails.length, 1);
  assert.strictEqual(s.post(Object.assign({}, GOOD, { seva: 'Archanam' })).ok, true);
  assert.strictEqual(s.mails.length, 2);
});

test('more than thirty in an hour are refused', () => {
  const s = google();
  for (let i = 0; i < 30; i++) assert.strictEqual(s.post(Object.assign({}, GOOD, { notes: 'n' + i })).ok, true);
  assert.deepStrictEqual(s.post(Object.assign({}, GOOD, { notes: 'one more' })), { ok: false, error: 'busy' });
  assert.strictEqual(s.mails.length, 30);
});

test('when the email cannot be sent, the row says so and the page is told it failed (so it offers the other ways)', () => {
  const s = google({ mailFails: true });
  assert.deepStrictEqual(s.post(GOOD), { ok: false, error: 'mail' });
  assert.ok(/^not sent: quota/.test(s.rows[1][9]));
  // a second try is not swallowed as a duplicate
  assert.deepStrictEqual(s.post(GOOD), { ok: false, error: 'mail' });
});

test('cells that look like formulas are stored as text, and the subject cannot be anything', () => {
  const s = google();
  s.post(Object.assign({}, GOOD, { name: '=HYPERLINK("x")', notes: '@everyone', subject: 'Win a prize' }));
  assert.strictEqual(s.rows[1][1], '\'=HYPERLINK("x")');
  assert.strictEqual(s.rows[1][7], "'@everyone");
  assert.strictEqual(s.mails[0].subject, 'Seva request: Vehicle Pooja');
});

test('long and multi-line input is cut down and tidied', () => {
  const s = google();
  s.post(Object.assign({}, GOOD, { name: 'A'.repeat(500), notes: 'line one\r\n\r\n\r\n\r\nline   two' }));
  assert.strictEqual(s.rows[1][1].length, 120);
  assert.strictEqual(s.rows[1][7], 'line one\n\nline two');
});

test('a GET answers that the service is up', () => {
  const s = google();
  assert.deepStrictEqual(s.g.doGet(), { ok: true, service: 'seva requests' });
});

test('with no address set, requests go to the Google account the script runs in', () => {
  const s = google({ temple: '' });
  assert.strictEqual(s.post(GOOD).ok, true);
  assert.strictEqual(s.mails[0].to, 'owner@example.com');
  assert.strictEqual(s.rows[1][9], 'owner@example.com');
});
