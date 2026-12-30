// node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const ev = require('../assets/js/events.js');

test('parseCSV handles quotes, commas, doubled quotes, CRLF and a BOM', () => {
  const rows = ev.parseCSV('﻿a,b,c\r\n"one, two","say ""om""",\r\n"line\nbreak",x,y');
  assert.deepStrictEqual(rows[0], ['a', 'b', 'c']);
  assert.deepStrictEqual(rows[1], ['one, two', 'say "om"', '']);
  assert.deepStrictEqual(rows[2], ['line\nbreak', 'x', 'y']);
});

test('parseDate reads the three formats and rejects nonsense', () => {
  assert.strictEqual(ev.parseDate('2027-01-14'), '2027-01-14');
  assert.strictEqual(ev.parseDate('1/14/2027'), '2027-01-14');
  assert.strictEqual(ev.parseDate('January 14, 2027'), '2027-01-14');
  assert.strictEqual(ev.parseDate('14 January 2027'), '2027-01-14');
  assert.strictEqual(ev.parseDate('2/30/2027'), '');
  assert.strictEqual(ev.parseDate('soon'), '');
  assert.strictEqual(ev.parseDate(''), '');
});

const FORM_HEAD = 'Timestamp,Title,Date,End date,Time,Type of event,Venue,Note,Poster or flyer image link,Link for details or registration';

test('headings match by first known word; Timestamp is not time', () => {
  const csv = FORM_HEAD + '\n12/1/2026 10:00:00,Festival,2027-03-05,,6 pm,Festival,Hall,A note,https://example.com/p.jpg,https://zeffy.com/x\n';
  const [e] = ev.readEvents(csv);
  assert.strictEqual(e.title, 'Festival');
  assert.strictEqual(e.date, '2027-03-05');
  assert.strictEqual(e.time, '6 pm', 'time comes from the Time column, not Timestamp');
  assert.strictEqual(e.type, 'Festival');
  assert.strictEqual(e.venue, 'Hall');
  assert.strictEqual(e.note, 'A note');
  assert.strictEqual(e.poster, 'https://example.com/p.jpg');
  assert.strictEqual(e.link, 'https://zeffy.com/x');
});

test('End date and Poster or flyer image link headings are found, in any column order', () => {
  const csv = 'Poster or flyer image link,End date,Date,Title,Extra\nhttps://example.com/a.png,2027-04-20,2027-04-18,Utsavam,ignored\n';
  const [e] = ev.readEvents(csv);
  assert.strictEqual(e.end, '2027-04-20');
  assert.strictEqual(e.date, '2027-04-18');
  assert.strictEqual(e.poster, 'https://example.com/a.png');
});

test('an end date that is blank, unreadable or not after the start is ignored', () => {
  const rows = (end) => ev.readEvents('Title,Date,End date\nA,2027-04-18,' + end + '\n')[0].end;
  assert.strictEqual(rows(''), '');
  assert.strictEqual(rows('later'), '');
  assert.strictEqual(rows('2027-04-18'), '');
  assert.strictEqual(rows('2027-04-10'), '');
});

test('multi-day events stay upcoming through their last day, then become past', () => {
  const all = ev.readEvents('Title,Date,End date\nUtsavam,2027-04-18,2027-04-20\nSingle,2027-04-19,\n');
  assert.deepStrictEqual(ev.upcoming(all, '2027-04-18').map(e => e.title), ['Utsavam', 'Single']);
  assert.deepStrictEqual(ev.upcoming(all, '2027-04-20').map(e => e.title), ['Utsavam'], 'still on its last day');
  assert.deepStrictEqual(ev.upcoming(all, '2027-04-21').map(e => e.title), []);
  assert.deepStrictEqual(ev.past(all, '2027-04-20').map(e => e.title), ['Single']);
  assert.deepStrictEqual(ev.past(all, '2027-04-21').map(e => e.title), ['Utsavam', 'Single'], 'newest last day first');
  assert.strictEqual(ev.past(all, '2027-04-21', 1).length, 1);
});

test('field formats single days and ranges', () => {
  const one = { title: 'T', date: '2027-01-14', end: '', time: '6 pm', type: 'Festival', venue: '' };
  assert.strictEqual(ev.field(one, 'when'), 'Thursday, January 14, 2027, 6 pm');
  assert.strictEqual(ev.field(one, 'full'), 'Thursday, January 14, 2027');
  assert.strictEqual(ev.field(one, 'short'), 'Jan 14');
  assert.strictEqual(ev.field(one, 'venue'), 'At the temple');
  const span = { title: 'T', date: '2026-03-31', end: '2026-04-02', time: '', venue: 'Hall' };
  assert.strictEqual(ev.field(span, 'long'), 'March 31 to April 2, 2026');
  assert.strictEqual(ev.field(span, 'venue'), 'Hall');
  assert.strictEqual(ev.field({ date: '2027-04-18', end: '2027-04-20' }, 'long'), 'April 18 to 20, 2027');
  assert.strictEqual(ev.field({ date: '2026-12-30', end: '2027-01-02' }, 'long'), 'December 30, 2026 to January 2, 2027');
});

test('posterUrl converts Drive share links and keeps other https images', () => {
  const thumb = 'https://drive.google.com/thumbnail?id=ABC_123-x&sz=w1200';
  assert.strictEqual(ev.posterUrl('https://drive.google.com/file/d/ABC_123-x/view?usp=sharing'), thumb);
  assert.strictEqual(ev.posterUrl('https://drive.google.com/open?id=ABC_123-x'), thumb);
  assert.strictEqual(ev.posterUrl('https://drive.google.com/uc?id=ABC_123-x'), thumb);
  assert.strictEqual(ev.posterUrl('https://drive.google.com/uc?export=view&id=ABC_123-x'), thumb);
  assert.strictEqual(ev.posterUrl('https://drive.google.com/drive/folders/zzz'), '', 'a folder is not an image');
  assert.strictEqual(ev.posterUrl('https://www.yogahanuman.org/static/media/HanumanJayanthi.jpg'), 'https://www.yogahanuman.org/static/media/HanumanJayanthi.jpg');
});

test('unsafe links and posters are rejected', () => {
  assert.strictEqual(ev.safeLink('javascript:alert(1)'), '');
  assert.strictEqual(ev.safeLink('http://example.com'), '', 'links must be https');
  assert.strictEqual(ev.safeLink('https://example.com/a b'), '');
  assert.strictEqual(ev.safeLink('https://example.com/"onload="x'), '');
  assert.strictEqual(ev.safeLink('  https://example.com/ok  '), 'https://example.com/ok');
  assert.strictEqual(ev.posterUrl('http://example.com/p.jpg'), '', 'posters must be https');
  assert.strictEqual(ev.posterUrl('javascript:alert(1)'), '');
  assert.strictEqual(ev.posterUrl('data:image/png;base64,AAAA'), '');
  const [e] = ev.readEvents('Title,Date,Link,Poster\nA,2027-01-01,javascript:alert(1),http://x.test/p.png\n');
  assert.strictEqual(e.link, '');
  assert.strictEqual(e.poster, '');
});

const NEW_HEAD = 'Timestamp,Title,Date,End date,Time,Type of event,Venue,Details,Photo or poster,Link for details or registration';

test('the form with Details and Photo headings reads into note and poster', () => {
  const csv = NEW_HEAD + '\n12/10/2026 9:00:00,Annadanam,2027-02-01,,11 am,Community,,"Lunch for all.\n\nBring a friend.",https://drive.google.com/open?id=1AbC_d-9,https://example.com/more\n';
  const [e] = ev.readEvents(csv);
  assert.strictEqual(e.title, 'Annadanam');
  assert.strictEqual(e.note, 'Lunch for all.\n\nBring a friend.');
  assert.strictEqual(e.poster, 'https://drive.google.com/thumbnail?id=1AbC_d-9&sz=w1200');
  assert.strictEqual(e.link, 'https://example.com/more', 'a "Link for details" heading is still the link, not the note');
});

test('an uploaded photo cell with several files uses the first', () => {
  assert.strictEqual(ev.posterUrl('https://drive.google.com/open?id=AAA111, https://drive.google.com/open?id=BBB222'),
    'https://drive.google.com/thumbnail?id=AAA111&sz=w1200');
  assert.strictEqual(ev.posterUrl(''), '');
});

test('paragraphs splits details on line breaks and drops blanks', () => {
  assert.deepStrictEqual(ev.paragraphs('One.\n\n Two. \r\nThree.'), ['One.', 'Two.', 'Three.']);
  assert.deepStrictEqual(ev.paragraphs(''), []);
});

test('hasRows is false for a new sheet with headings only', () => {
  assert.strictEqual(ev.hasRows(NEW_HEAD + '\n'), false);
  assert.strictEqual(ev.hasRows(NEW_HEAD + '\n,,,,,,,,,\n'), false);
  assert.strictEqual(ev.hasRows(NEW_HEAD + '\n12/10/2026 9:00:00,Annadanam,2027-02-01,,,,,,,\n'), true);
});

test('tidyTime reads the times a sheet writes and leaves the rest alone', () => {
  assert.strictEqual(ev.tidyTime('6:00:00 PM'), '6 pm');
  assert.strictEqual(ev.tidyTime('18:30:00'), '6:30 pm');
  assert.strictEqual(ev.tidyTime('9:05 am'), '9:05 am');
  assert.strictEqual(ev.tidyTime('12:00:00'), '12 pm');
  assert.strictEqual(ev.tidyTime('6:30'), '6:30', 'no am or pm: left as typed');
  assert.strictEqual(ev.tidyTime('6 to 8 pm'), '6 to 8 pm');
  assert.strictEqual(ev.tidyTime(''), '');
});

test('linkLabel names the destination', () => {
  assert.strictEqual(ev.linkLabel('https://www.facebook.com/events/1'), 'See details on Facebook');
  assert.strictEqual(ev.linkLabel('https://www.eventbrite.ca/e/1'), 'Get tickets on Eventbrite');
  assert.strictEqual(ev.linkLabel('https://www.zeffy.com/ticketing/x'), 'Register on Zeffy');
  assert.strictEqual(ev.linkLabel('https://example.com'), 'See details');
});

test('usable() guards against a list with rows nobody can read', () => {
  assert.strictEqual(ev.usable('Title,Date\n'), true, 'an empty list is fine');
  assert.strictEqual(ev.usable(FORM_HEAD + '\n'), true);
  assert.strictEqual(ev.usable('Title,When\nA,2027-01-01\n'), false, 'a renamed heading');
  assert.strictEqual(ev.usable('Title,Date\nA,not a date\n'), false);
  assert.strictEqual(ev.usable('Title,Date\nA,2027-01-01\n'), true);
});

test('calendarUrl is all-day with an exclusive end date when there is no clear time', () => {
  const u = new URL(ev.calendarUrl({ title: 'Maha Shivaratri', date: '2027-03-05', end: '', venue: '', note: 'A night of prayer & chanting' }));
  assert.strictEqual(u.origin + u.pathname, 'https://calendar.google.com/calendar/render');
  assert.strictEqual(u.searchParams.get('action'), 'TEMPLATE');
  assert.strictEqual(u.searchParams.get('text'), 'Maha Shivaratri');
  assert.strictEqual(u.searchParams.get('dates'), '20270305/20270306');
  assert.strictEqual(u.searchParams.get('location'), 'Sri Yoga Hanuman Temple, #4, 13415 Comber Way, Surrey, BC V3W 5V8');
  assert.strictEqual(u.searchParams.get('details'), 'A night of prayer & chanting');

  // with a time: the same hour as the .ics file, in UTC; with the page's address: a link back in the details
  const timed = new URL(ev.calendarUrl({ title: 'Satsang', date: '2027-03-05', end: '', time: '6 to 8 pm', note: 'Bhajans' },
    'https://thrivelabs.ca/hanumantemple-demo/events/#ev-2027-03-05'));
  assert.strictEqual(timed.searchParams.get('dates'), '20270306T010000Z/20270306T030000Z');
  assert.strictEqual(timed.searchParams.get('details'), 'Bhajans\n\nOn the temple website: https://thrivelabs.ca/hanumantemple-demo/events/#ev-2027-03-05');
  assert.strictEqual(new URL(ev.calendarUrl({ title: 'x', date: '2027-03-05', note: 'n' }, 'http://localhost/events/')).searchParams.get('details'), 'n', 'only an https page');

  const span = new URL(ev.calendarUrl({ title: 'Utsavam', date: '2027-04-18', end: '2027-04-20', venue: 'Hall', note: '' }));
  assert.strictEqual(span.searchParams.get('dates'), '20270418/20270421');
  assert.strictEqual(span.searchParams.get('location'), 'Hall');
  assert.strictEqual(span.searchParams.has('details'), false);

  const month = new URL(ev.calendarUrl({ title: 'x', date: '2027-04-29', end: '2027-04-30' }));
  assert.strictEqual(month.searchParams.get('dates'), '20270429/20270501', 'rolls into the next month');
  const year = new URL(ev.calendarUrl({ title: 'x', date: '2026-12-31', end: '' }));
  assert.strictEqual(year.searchParams.get('dates'), '20261231/20270101', 'rolls into the next year');
});

test('ids are stable and unique', () => {
  assert.deepStrictEqual(ev.ids([{ date: '2027-01-14' }, { date: '2027-01-14' }, { date: '2027-02-01' }]),
    ['ev-2027-01-14', 'ev-2027-01-14-2', 'ev-2027-02-01']);
});

test('the sample CSV on disk reads cleanly', () => {
  const text = require('node:fs').readFileSync(require('node:path').join(__dirname, '../assets/data/events.csv'), 'utf8');
  assert.ok(ev.usable(text));
  const all = ev.readEvents(text);
  assert.ok(all.length >= 5);
  assert.ok(ev.upcoming(all, '2026-12-09').length >= 5);
  assert.strictEqual(ev.past(all, '2026-12-09').length, 1);
  assert.strictEqual(ev.past(all, '2028-01-01').length, 1, 'examples whose day has gone by are dropped, not listed as past');
});

test('a one-day event from the form (M/D/YYYY) is upcoming the day before and on its day, and past the day after', () => {
  const all = ev.readEvents('Timestamp,Title,Date,End date\n12/13/2026 20:00:00,Rama Navami,4/14/2027,\n');
  assert.deepStrictEqual(ev.upcoming(all, '2027-04-13').map(e => e.title), ['Rama Navami']);
  assert.deepStrictEqual(ev.upcoming(all, '2027-04-14').map(e => e.title), ['Rama Navami'], 'still listed on its own day');
  assert.deepStrictEqual(ev.past(all, '2027-04-14'), []);
  assert.deepStrictEqual(ev.upcoming(all, '2027-04-15'), [], 'gone from the list the day after');
  assert.deepStrictEqual(ev.past(all, '2027-04-15').map(e => e.title), ['Rama Navami']);
});

test('a row marked as an example is shown while it is coming up, and never listed as past', () => {
  const all = ev.readEvents('Title,Date,Example\nReal,2026-03-31,\nSample,2026-12-20,yes\n');
  assert.deepStrictEqual(ev.upcoming(all, '2026-12-10').map(e => e.title), ['Sample']);
  assert.deepStrictEqual(ev.past(all, '2027-01-01').map(e => e.title), ['Real']);
});

/* ---------- the second list: activities in the community ---------- */

const TEMPLE = 'Title,Date\nUgadi,2027-04-07\nPongal,2027-01-14\nSame day at the temple,2027-02-06\n';
const COMMUNITY = 'Title,Date,Link\nBlood drive,2027-01-09,https://example.com/blood\nSame day outside,2027-02-06,\n';

test('merge puts both lists in date order and marks the community rows', () => {
  const temple = ev.readEvents(TEMPLE), community = ev.readEvents(COMMUNITY);
  const all = ev.merge(temple, community);
  assert.deepStrictEqual(all.map(e => e.title), ['Blood drive', 'Pongal', 'Same day at the temple', 'Same day outside', 'Ugadi'],
    'date order; on the same day the temple comes first');
  assert.deepStrictEqual(all.map(e => e.community), [true, false, false, true, false]);
  assert.strictEqual(temple[0].community, undefined, 'the lists given are not changed');
  assert.deepStrictEqual(ev.merge(temple, null).map(e => e.title), ['Pongal', 'Same day at the temple', 'Ugadi']);
  assert.deepStrictEqual(ev.merge(undefined, community).map(e => e.title), ['Blood drive', 'Same day outside']);
});

test('ids over the merged list stay unique when the temple and the community share a day', () => {
  const all = ev.merge(ev.readEvents(TEMPLE), ev.readEvents(COMMUNITY));
  assert.deepStrictEqual(ev.ids(all), ['ev-2027-01-09', 'ev-2027-01-14','ev-2027-02-06', 'ev-2027-02-06-2', 'ev-2027-04-07']);
});

test('a community activity with no place is never put at the temple in a calendar', () => {
  const [c] = ev.merge([], ev.readEvents('Title,Date\nBlood drive,2027-01-09\n'));
  assert.strictEqual(new URL(ev.calendarUrl(c)).searchParams.has('location'), false);
  const [v] = ev.merge([], ev.readEvents('Title,Date,Venue\nFood drive,2027-02-06,Community hall\n'));
  assert.strictEqual(new URL(ev.calendarUrl(v)).searchParams.get('location'), 'Community hall');
});

test('every slide carries its label in words', () => {
  const [t, c] = ev.merge(ev.readEvents('Title,Date\nA,2027-01-01\n'), ev.readEvents('Title,Date\nB,2027-01-02\n'));
  assert.strictEqual(ev.label(t), 'At the temple');
  assert.strictEqual(ev.label(c), 'In the community');
});

test('link rule: a community activity with a link opens it in a new tab; everything else opens the Events page', () => {
  const all = ev.merge(ev.readEvents('Title,Date,Link\nFestival,2027-01-01,https://zeffy.com/x\n'), ev.readEvents(COMMUNITY));
  const [festival, blood, outside] = all;
  assert.deepStrictEqual(ev.slideLink(blood, 'ev-2027-01-09', '../'), { href: 'https://example.com/blood', newTab: true });
  assert.deepStrictEqual(ev.slideLink(outside, 'ev-2027-02-06', '../'), { href: '../events/#ev-2027-02-06', newTab: false },
    'no link of its own: the Events page');
  assert.deepStrictEqual(ev.slideLink(festival, 'ev-2027-01-01', ''), { href: 'events/#ev-2027-01-01', newTab: false },
    'a temple event goes to the Events page even when it has a link');
});

test('one list failing leaves the other showing; both failing is a failure', async () => {
  const fail = () => Promise.reject(new Error('offline'));
  const thrown = () => { throw new Error('bad'); };
  let got = await ev.gather(() => Promise.resolve(TEMPLE), fail);
  assert.strictEqual(got.temple.length, 3);
  assert.deepStrictEqual(got.community, []);
  assert.strictEqual(got.communityOk, false);
  got = await ev.gather(thrown, () => COMMUNITY);
  assert.deepStrictEqual(got.temple, []);
  assert.deepStrictEqual(got.community.map(e => e.title), ['Blood drive', 'Same day outside']);
  assert.strictEqual(got.templeOk, false);
  await assert.rejects(ev.gather(fail, thrown));
});

test('the community list reads a published Google Sheet, and the example file on disk reads cleanly, marked as examples', () => {
  assert.match(ev.COMMUNITY_URL, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/e\/[\w-]+\/pub\?gid=\d+&single=true&output=csv$/, 'the published CSV of the community form (empty would mean: read assets/data/community.csv only)');
  const read = f => require('node:fs').readFileSync(require('node:path').join(__dirname, '../assets/data/' + f), 'utf8');
  const text = read('community.csv');
  assert.ok(ev.usable(text));
  const rows = ev.readEvents(text);
  assert.deepStrictEqual(rows.map(e => e.title), ['Blood donation drive', 'Food donation drive']);
  assert.ok(rows.every(e => e.example), 'both rows are marked as examples');
  assert.ok(rows.every(e => !e.venue && !e.time && !e.link), 'no venue, time or link is made up');
  assert.strictEqual(read('community.csv').split('\n')[0], read('events.csv').split('\n')[0], 'the same columns as the events file');
  assert.strictEqual(ev.upcoming(rows, '2026-12-13').length, 2);
  assert.strictEqual(ev.past(rows, '2028-01-01').length, 0, 'examples never become past events');
});

/* ---------- "Add to my calendar": the .ics file ---------- */

test('times read from the sheet: a clear time or range, or nothing', () => {
  const r = (s) => ev.timeRange(s);
  assert.deepStrictEqual(r('6 pm'), { start: 1080, end: 1140 }, 'a start alone lasts an hour');
  assert.deepStrictEqual(r('6:30 pm'), { start: 1110, end: 1170 });
  assert.deepStrictEqual(r('6 to 8 pm'), { start: 1080, end: 1200 }, 'the start borrows pm');
  assert.deepStrictEqual(r('6:00 PM to 8:00 PM'), { start: 1080, end: 1200 });
  assert.deepStrictEqual(r('6 p.m. - 8 p.m.'), { start: 1080, end: 1200 });
  assert.deepStrictEqual(r('10 am – 1 pm'), { start: 600, end: 780 });
  assert.deepStrictEqual(r('11 to 1 pm'), { start: 660, end: 780 }, '11 pm would come after 1 pm, so it is 11 am');
  assert.deepStrictEqual(r('12 to 2 pm'), { start: 720, end: 840 });
  assert.deepStrictEqual(r('6 pm to 8'), { start: 1080, end: 1200 }, 'the end borrows pm');
  assert.deepStrictEqual(r('9 pm to 1 am'), { start: 1260, end: 1500 }, 'past midnight');
  assert.deepStrictEqual(r('noon'), { start: 720, end: 780 });
  assert.deepStrictEqual(r('18:30'), { start: 1110, end: 1170 }, '24-hour');
  assert.deepStrictEqual(r(ev.tidyTime('6:00:00 PM')), { start: 1080, end: 1140 }, 'what a sheet sends, once tidied');
  for (const s of ['6:30', '6', 'After the evening aarti', '6 pm onwards', '13 pm', '6:75 pm', '', null, undefined]) assert.strictEqual(r(s), null, String(s));
});

const PAGE = 'https://thrivelabs.ca/hanumantemple-demo/events/#ev-2026-12-20';
const NOW = new Date(Date.UTC(2026, 11, 13, 19, 30, 5));
const unfold = (ics) => ics.replace(/\r\n /g, '');
const prop = (ics, name) => { const m = unfold(ics).match(new RegExp('\\r\\n' + name + '[:;]([^\\r\\n]*)')); return m ? m[1] : null; };

test('the .ics file: a timed event in UTC from B.C.\'s fixed UTC-7, with the temple\'s address and a link back', () => {
  const e = { title: 'Vaikuntha Ekadashi', date: '2026-12-20', end: '', time: '6 pm', venue: '', note: 'A sacred Ekadashi.' };
  const ics = ev.icsFor(e, PAGE, NOW);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Sri Yoga Hanuman Temple//Events//EN\r\n'));
  assert.ok(ics.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'));
  assert.doesNotMatch(ics.replace(/\r\n/g, ''), /[\r\n]/, 'every line ends in CRLF');
  assert.strictEqual(prop(ics, 'DTSTART'), '20261221T010000Z', '6 pm on 20 December is 1 am UTC on the 21st');
  assert.strictEqual(prop(ics, 'DTEND'), '20261221T020000Z');
  assert.doesNotMatch(ics, /TZID|VTIMEZONE/, 'no time zone name');
  assert.strictEqual(prop(ics, 'DTSTAMP'), '20261213T193005Z');
  assert.strictEqual(prop(ics, 'SUMMARY'), 'Vaikuntha Ekadashi');
  assert.strictEqual(prop(ics, 'LOCATION'), 'Sri Yoga Hanuman Temple\\, #4\\, 13415 Comber Way\\, Surrey\\, BC V3W 5V8');
  assert.strictEqual(prop(ics, 'DESCRIPTION'), 'A sacred Ekadashi.\\n\\nOn the temple website: ' + PAGE);
  assert.strictEqual(prop(ics, 'URL'), PAGE);
  assert.match(prop(ics, 'UID'), /^ev-2026-12-20-[0-9a-f]{8}@yogahanuman\.org$/);
  // an evening that runs past midnight ends the next day
  const late = ev.icsFor({ title: 'Jagran', date: '2027-03-05', time: '9 pm to 1 am' }, '', NOW);
  assert.strictEqual(prop(late, 'DTSTART'), '20270306T040000Z');
  assert.strictEqual(prop(late, 'DTEND'), '20270306T080000Z');
});

test('the .ics file: all day when the time is unclear, whole days for a festival over several days', () => {
  const vague = ev.icsFor({ title: 'Aarti', date: '2027-01-14', end: '', time: 'After the evening aarti', note: '' }, PAGE, NOW);
  assert.strictEqual(prop(vague, 'DTSTART'), 'VALUE=DATE:20270114');
  assert.strictEqual(prop(vague, 'DTEND'), 'VALUE=DATE:20270115', 'the day after: calendars count the end out');
  assert.strictEqual(prop(vague, 'DESCRIPTION'), 'Time: After the evening aarti\\n\\nOn the temple website: ' + PAGE, 'the time as written');
  const none = ev.icsFor({ title: 'Ugadi', date: '2027-04-07' }, '', NOW);
  assert.strictEqual(prop(none, 'DTSTART'), 'VALUE=DATE:20270407');
  assert.strictEqual(prop(none, 'DESCRIPTION'), null);
  assert.strictEqual(prop(none, 'URL'), null);
  const span = ev.icsFor({ title: 'Utsavam', date: '2027-03-31', end: '2027-04-02', time: '6 pm', venue: 'Main hall' }, '', NOW);
  assert.strictEqual(prop(span, 'DTSTART'), 'VALUE=DATE:20270331');
  assert.strictEqual(prop(span, 'DTEND'), 'VALUE=DATE:20270403', 'through 2 April, into the next month');
  assert.strictEqual(prop(span, 'LOCATION'), 'Main hall');
  assert.strictEqual(prop(span, 'DESCRIPTION'), 'Time: 6 pm', 'a time over several days goes in the words');
  const year = ev.icsFor({ title: 'x', date: '2026-12-31', end: '2027-01-01' }, '', NOW);
  assert.strictEqual(prop(year, 'DTEND'), 'VALUE=DATE:20270102');
});

test('the .ics file: text is escaped, links are https only, and a community activity is not put at the temple', () => {
  const e = { title: 'Pooja; homam, and\\ bhajans', date: '2027-02-06', time: '', venue: '', link: 'https://example.com/register',
    note: 'Line one, with a comma;\nline two\r\nline three' };
  const ics = ev.icsFor(e, 'javascript:alert(1)', NOW);
  assert.strictEqual(prop(ics, 'SUMMARY'), 'Pooja\\; homam\\, and\\\\ bhajans');
  assert.strictEqual(prop(ics, 'DESCRIPTION'), 'Line one\\, with a comma\\;\\nline two\\nline three\\n\\nDetails or registration: https://example.com/register');
  assert.strictEqual(prop(ics, 'URL'), null, 'a page address that is not https is left out');
  assert.strictEqual(ev.icsText('a\u0007b\tc'), 'abc', 'control characters dropped');
  const [c] = ev.merge([], ev.readEvents('Title,Date\nBlood drive,2027-01-09\n'));
  assert.strictEqual(prop(ev.icsFor(c, '', NOW), 'LOCATION'), null);
  const html = ev.readEvents('Title,Date,Note,Link\n<b>Puja</b>,2027-01-09,<script>x</script>,javascript:alert(1)\n')[0];
  const raw = ev.icsFor(html, '', NOW);
  assert.strictEqual(prop(raw, 'SUMMARY'), '<b>Puja</b>', 'sheet text goes in as text');
  assert.doesNotMatch(raw, /javascript:/, 'a link that is not https never reaches the file');
});

test('the .ics file: long lines fold at 75 octets without splitting a character, and unfold to the same text', () => {
  const note = 'Śrī Rāma Navamī 🙏 '.repeat(12) + 'ॐ नमो हनुमते नमः, ' + 'x'.repeat(90);
  const ics = ev.icsFor({ title: 'Sri Rama Navami', date: '2027-04-14', time: '10 am to 1 pm', note }, PAGE, NOW);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `${Buffer.byteLength(line, 'utf8')} octets: ${line}`);
  assert.ok(!/�/.test(Buffer.from(ics, 'utf8').toString('utf8')), 'no broken characters');
  assert.ok(ics.split('\r\n').some((l) => l.startsWith(' ')), 'continuation lines start with a space');
  assert.strictEqual(prop(ics, 'DESCRIPTION'), ev.icsText(note + '\n\nOn the temple website: ' + PAGE), 'unfolds to the same text');
  assert.ok(!/\\\r\n /.test(ics), 'an escape such as \\n is never split across lines');
  const fold = ev.icsFold('A'.repeat(74) + '😀' + 'B'.repeat(80));
  assert.deepStrictEqual(fold.split('\r\n').map((l) => Buffer.byteLength(l, 'utf8')), [74, 75, 11], 'the emoji moves to the next line whole (a space, the emoji, 70 B; then a space and 10 B)');
});

test('the .ics file: the same event keeps the same UID, and gets a sensible file name', () => {
  const a = { title: 'Hanuman Jayanthi', date: '2027-04-20' };
  assert.strictEqual(ev.icsUid(a), ev.icsUid({ ...a, note: 'changed', time: '6 pm' }), 'the note and time can change');
  assert.notStrictEqual(ev.icsUid(a), ev.icsUid({ ...a, date: '2027-04-21' }));
  assert.notStrictEqual(ev.icsUid(a), ev.icsUid({ ...a, title: 'Rama Navami' }));
  assert.strictEqual(prop(ev.icsFor(a, '', NOW), 'UID'), prop(ev.icsFor(a, '', new Date()), 'UID'));
  assert.strictEqual(ev.icsName({ title: 'Vaikuntha Ekadashi', date: '2026-12-20' }), 'vaikuntha-ekadashi-2026-12-20.ics');
  assert.strictEqual(ev.icsName({ title: 'Śrī Rāma Navamī & Kalyāṇam!', date: '2027-04-14' }), 'sri-rama-navami-kalyanam-2027-04-14.ics');
  assert.strictEqual(ev.icsName({ title: 'ॐ', date: '2027-01-01' }), 'event-2027-01-01.ics');
});
