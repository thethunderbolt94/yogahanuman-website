// node --test tests/*.test.js
// The home page's panchangam against Drik Panchang (Surrey, BC), and the way the page writes it.
// tests/fixtures/drik.json holds 16 days read from drikpanchang.com in December 2026 (docs/panchangam.md).
const test = require('node:test');
const assert = require('node:assert');
const P = require('../assets/js/panchang-calc.js');
const show = require('../assets/js/panchang.js');
const ev = require('../assets/js/events.js');
const drik = require('./fixtures/drik.json');

const NBSP = ' ';
const off = (ms) => show.offsetAt(ms);           // the page's rule without site.js: UTC-7 from 8 March 2026
const days = Object.entries(drik).map(([ymd, D]) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return { ymd, D, day: { y, m, d }, r: P.computeDay(y, m, d, show.SURREY, off) };
});

// Drik writes "06:45 AM, Dec 14" and marks some values with ⓘ
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const clean = (s) => s.replace(/ⓘ/g, '').trim();
function drikMinutes(str, day) {                  // minutes after midnight of `day`, Vancouver time
  const m = str.match(/(\d\d):(\d\d) (AM|PM)(?:, (\w{3}) (\d\d))?/);
  if (!m) return null;
  let min = ((+m[1] % 12) + (m[3] === 'PM' ? 12 : 0)) * 60 + +m[2];
  if (m[4]) {
    const y = day.y + (MON[m[4]] < day.m - 1 - 6 ? 1 : 0);   // "Jan 02" seen from 1 January is the same year
    min += 1440 * Math.round((Date.UTC(y, MON[m[4]], +m[5]) - Date.UTC(day.y, day.m - 1, day.d)) / 864e5);
  }
  return min;
}
const myMinutes = (date, day) => (+date + off(+date) * 6e4 - Date.UTC(day.y, day.m - 1, day.d)) / 6e4;
const LIMBS = [['tithi', 'Tithi'], ['nakshatra', 'Nakshatra'], ['yoga', 'Yoga'], ['karana', 'Karana']];
const KALAMS = [['rahuKalam', 'Rahu Kalam'], ['yamagandam', 'Yamaganda'], ['gulikaKalam', 'Gulikai Kalam'], ['abhijit', 'Abhijit']];

test('the fixture is the 16 Drik days', () => {
  assert.strictEqual(days.length, 16);
});

test('every name matches Drik on all 16 days', () => {
  for (const { ymd, D, r } of days) {
    for (const [field, key] of LIMBS) {
      const items = D[key].map(clean).filter(Boolean);
      items.forEach((it, i) => {
        assert.ok(r[field][i], `${ymd} ${field}: Drik has ${items.length}, the page has ${r[field].length}`);
        assert.strictEqual(r[field][i].name, it.split(' upto ')[0], `${ymd} ${field}[${i}]`);
      });
    }
    // Drik spells the weekday with w (Raviwara); the module with v (Ravivara)
    assert.strictEqual(r.vara, clean(D.Weekday[0]).replace(/w/g, 'v'), `${ymd} vaara`);
    const amanta = D.Chandramasa.map(clean).find((x) => x.endsWith('Amanta')).replace(' - Amanta', '');
    assert.strictEqual(r.masa, amanta.replace(/(\w+) \(Adhik\)/, 'Adhika $1'), `${ymd} month`);
    assert.strictEqual(`${r.shakaYear} ${r.samvatsara}`, clean(D['Shaka Samvat'][0]), `${ymd} samvatsara`);
    const paksha = clean(D.Paksha[0]).replace(' Paksha', '');
    assert.strictEqual(r.tithi[0].paksha, paksha, `${ymd} paksha`);
    assert.strictEqual(r.solar, clean(D.Sunsign[0]), `${ymd} solar month (Drik's sun sign)`);
  }
});

test('every time is within a minute of Drik once rounded, as the page rounds it', () => {
  let n = 0, exact = 0;
  const check = (what, date, drikStr, day) => {
    const dm = drikMinutes(drikStr, day);
    assert.notStrictEqual(dm, null, `${what}: cannot read Drik's "${drikStr}"`);
    const diff = Math.floor(myMinutes(date, day) + 0.5) - dm;   // the page adds 30 seconds, then drops the seconds
    assert.ok(Math.abs(diff) <= 1, `${what}: the page shows ${diff > 0 ? '+' : ''}${diff} min from Drik (${clean(drikStr)})`);
    n++; if (!diff) exact++;
  };
  for (const { ymd, D, day, r } of days) {
    check(`${ymd} sunrise`, r.sunrise, D.Sunrise[0], day);
    check(`${ymd} sunset`, r.sunset, D.Sunset[0], day);
    for (const [field, key] of LIMBS) {
      D[key].map(clean).filter(Boolean).forEach((it, i) => {
        const end = it.split(' upto ')[1];
        if (!end) return;                                        // the last one has no end on Drik's page
        if (end.startsWith('Full Night')) {                       // lasts past the next sunrise
          assert.ok(r[field][i].end >= r.nextSunrise, `${ymd} ${field}: Drik says Full Night`);
          return;
        }
        check(`${ymd} ${field} ${r[field][i].name} ends`, r[field][i].end, end, day);
      });
    }
    for (const [k, key] of KALAMS) {
      const v = clean(D[key][0]);
      if (k === 'abhijit' && !v.includes(' to ')) {               // "None" on Wednesdays
        assert.strictEqual(r.abhijit.observedToday, false, `${ymd} Abhijit: Drik shows none`);
        continue;
      }
      const [a, b] = v.split(' to ');
      check(`${ymd} ${key} start`, r[k].start, a, day);
      check(`${ymd} ${key} end`, r[k].end, b, day);
    }
  }
  console.log(`  ${n} times compared, ${exact} to the minute, the rest one minute out`);
  assert.ok(n >= 220, `only ${n} times compared`);
  assert.ok(exact / n >= 0.85, `only ${exact} of ${n} to the minute: a systematic shift?`);
});

test('times read the way the site writes them', () => {
  const day = { y: 2026, m: 12, d: 13 };
  const at = (d, h, mi, s = 0) => new Date(Date.UTC(2026, 11, d, h + 7, mi, s));   // Vancouver wall time, UTC-7
  assert.strictEqual(show.clock(at(13, 8, 30), day, off), `8:30${NBSP}am`);
  assert.strictEqual(show.clock(at(13, 18, 0), day, off), `6${NBSP}pm`, 'whole hours drop ":00"');
  assert.strictEqual(show.clock(at(13, 12, 0), day, off), `12${NBSP}pm`);
  assert.strictEqual(show.clock(at(13, 16, 10, 29), day, off), `4:10${NBSP}pm`, '29 seconds round down');
  assert.strictEqual(show.clock(at(13, 16, 10, 30), day, off), `4:11${NBSP}pm`, '30 seconds round up');
  assert.strictEqual(show.clock(at(14, 6, 45), day, off), `6:45${NBSP}am tomorrow`);
  assert.strictEqual(show.clock(at(13, 23, 59, 40), day, off), `12${NBSP}am tomorrow`, 'rounding can cross midnight');
  assert.strictEqual(show.clock(at(15, 1, 5), day, off), `1:05${NBSP}am on Tuesday`);
  assert.strictEqual(show.span({ start: at(13, 16, 11), end: at(13, 17, 13) }, day, off), `4:11${NBSP}pm to 5:13${NBSP}pm`);
});

const views = Object.fromEntries(days.map(({ ymd, day, r }) => [ymd, show.view(r, day, off)]));

test('13 December 2026 reads as Drik shows it', () => {
  const v = views['2026-12-13'];
  assert.strictEqual(v.tithi, 'Shukla Panchami');
  assert.deepStrictEqual(v.lines, [
    `Until 6:45${NBSP}am tomorrow, then Shashthi.`,
    `Shravana nakshatra until 8:42${NBSP}pm, then Dhanishtha.`,
    `Rahu kalam is 4:11${NBSP}pm to 5:13${NBSP}pm.`
  ]);
  assert.strictEqual(v.fields.vaara, 'Ravivara (Sunday)');
  assert.strictEqual(v.fields.sunrise, `8:58${NBSP}am`);
  assert.strictEqual(v.fields.sunset, `5:13${NBSP}pm`);
  assert.strictEqual(v.fields.abhijit, `12:49${NBSP}pm to 1:22${NBSP}pm`);
  assert.strictEqual(v.fields.masa, 'Margashirsha (amanta)');
  assert.strictEqual(v.fields.samvatsara, 'Parabhava (Shaka 1948)');
});

test('Wednesday has no Abhijit muhurtam; other days give its times', () => {
  for (const ymd of ['2027-02-10', '2027-04-07', '2027-04-14', '2027-05-19']) {
    assert.strictEqual(views[ymd].fields.abhijit, 'None on Wednesdays', ymd);
    assert.match(views[ymd].fields.vaara, /^Budhavara \(Wednesday\)$/);
  }
  assert.match(views['2027-06-08'].fields.abhijit, /^12:38 pm to 1:43 pm$/);
});

test('after Purnima comes Krishna Pratipada, with its paksha named', () => {
  const v = views['2027-03-21'];
  assert.strictEqual(v.tithi, 'Purnima', 'Purnima needs no paksha');
  assert.strictEqual(v.lines[0], `Until 3:43${NBSP}am tomorrow, then Krishna Pratipada.`);
  assert.strictEqual(v.fields.tithi, `Purnima until 3:43${NBSP}am tomorrow, then Krishna Pratipada`);
});

test('the solar month is the sun\'s rashi, with the change and its time on a Sankranti day', () => {
  assert.strictEqual(views['2026-12-13'].fields.solar, 'Vrishchika');
  // Dhanu Sankranti: Drik lists 9:59 pm on 15 December 2026
  const p = P.computeDay(2026, 12, 15, show.SURREY, off);
  assert.strictEqual(show.view(p, { y: 2026, m: 12, d: 15 }, off, []).fields.solar, `Vrishchika, then Dhanu from 9:59${NBSP}pm`);
  // Makara Sankranti at 8:44 am on 14 January 2027 comes before that day's sunrise, so it ends 13 January's day
  const q = P.computeDay(2027, 1, 13, show.SURREY, off);
  assert.strictEqual(show.view(q, { y: 2027, m: 1, d: 13 }, off, []).fields.solar, `Dhanu, then Makara from 8:44${NBSP}am tomorrow`);
  assert.strictEqual(views['2027-01-14'].fields.solar, 'Makara');
});

test('an Adhika month is named so', () => {
  assert.strictEqual(views['2026-06-01'].fields.masa, 'Adhika Jyeshtha (amanta)');
});

test('a tithi that lasts past the next sunrise gives its end, never "Full Night"', () => {
  const v = views['2026-06-01'];   // Drik: "Dwitiya upto Full Night"
  assert.match(v.lines[0], /^Until \d{1,2}(:\d\d)? [ap]m on Tuesday\.$|^Until \d{1,2}(:\d\d)? [ap]m tomorrow\.$/);
  assert.doesNotMatch(v.fields.tithi, /Full Night|then/);
});

test('nothing the page writes has an em dash, a middle dot or an empty part, on any of the 16 days', () => {
  for (const [ymd, v] of Object.entries(views)) {
    for (const s of [v.tithi, ...v.lines, ...Object.values(v.fields)]) {
      assert.ok(s && typeof s === 'string', `${ymd}: an empty value`);
      assert.doesNotMatch(s, /[—–·]|--|undefined|NaN|null/, `${ymd}: "${s}"`);
    }
  }
});

test('the Vancouver offset: UTC-7 all year from 8 March 2026, the old daylight-saving rule before', () => {
  assert.strictEqual(show.offsetAt(Date.UTC(2026, 10, 15, 12)), -420, 'November 2026');
  assert.strictEqual(show.offsetAt(Date.UTC(2027, 0, 15, 12)), -420, 'January 2027');
  assert.strictEqual(show.offsetAt(Date.UTC(2026, 0, 15, 12)), -480, 'January 2026');
  assert.strictEqual(show.offsetAt(Date.UTC(2025, 6, 15, 12)), -420, 'July 2025');
  assert.strictEqual(show.offsetAt(Date.UTC(2025, 11, 15, 12)), -480, 'December 2025');
  const fake = { SYHT: { vancouver: () => ({ offset: -123 }) } };
  assert.strictEqual(show.offsetAt(0, fake), -123, 'the page asks site.js when it is there');
});

test("events.js names today's date by the same rule, with or without site.js", () => {
  const utc7 = new Date(Date.now() - 7 * 3600000);
  const expect = `${utc7.getUTCFullYear()}-${String(utc7.getUTCMonth() + 1).padStart(2, '0')}-${String(utc7.getUTCDate()).padStart(2, '0')}`;
  assert.strictEqual(ev.vancouverToday(), expect, 'without site.js: UTC-7');
  global.window = { SYHT: { vancouver: () => ({ y: 2027, m: 3, d: 5 }) } };
  try { assert.strictEqual(ev.vancouverToday(), '2027-03-05', 'with site.js: SYHT.vancouver'); }
  finally { delete global.window; }
});

test('the moon is lit on the right while waxing and on the left while waning', () => {
  assert.match(show.moonPath(90, 11), /^M0 -11A11 11 0 0 1 0 11A0\.00 11/, 'half moon, waxing');
  assert.match(show.moonPath(270, 11), /^M0 -11A11 11 0 0 0 0 11A0\.00 11/, 'half moon, waning');
});

/* ---------- special days: Ekadashi, Purnima, Amavasya and Sankranti ----------
   tests/fixtures/drik-special.json holds Drik Panchang's lists for Surrey for 2026 and 2027 (every Ekadashi,
   Purnima, Amavasya and Sankranti), the uncommon cases from its 2028 and 2029 lists, and its 2026 Sankranti
   list for Kashgar, where the middle of the night comes long after midnight. */
const SP = require('./fixtures/drik-special.json');
const KIND = { ekadashi: 'Ekadashi', purnima: 'Purnima', amavasya: 'Amavasya' };
// The day Drik lists an observance under. Its Vrat (Purnima fast on the day before) and Darsha listings, and
// the Gauna and Vaishnava Ekadashi it gives as a second date for other traditions, are other days.
const drikDays = (lists, kind) => lists[kind]
  .filter((e) => !e.names.some((n) => /^(Gauna|Vaishnava) /.test(n)) && e.names.some((n) => n.includes(KIND[kind]) && !/Vrat|Darsha/.test(n)))
  .map((e) => e.date);
// "09:39 AM, Dec 19" (or "08:44 AM", on the entry's own date) near the date `iso`, as a UTC instant
function drikInstant(str, iso, offAt = off) {
  const m = str.match(/^(\d\d):(\d\d) (AM|PM)(?:, (\w{3}) (\d\d))?$/);
  assert.ok(m, `unreadable Drik time "${str}"`);
  const [y, mo, d] = iso.split('-').map(Number), near = Date.UTC(y, mo - 1, d);
  const date = !m[4] ? near : [y - 1, y, y + 1].map((yy) => Date.UTC(yy, MON[m[4]], +m[5]))
    .sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0];
  const wall = date + ((+m[1] % 12) + (m[3] === 'PM' ? 12 : 0)) * 36e5 + +m[2] * 6e4;
  return wall - offAt(wall) * 6e4;
}
const minuteOf = (ms) => Math.floor(ms / 6e4 + 0.5);   // to the nearest minute, as the page rounds
const ymdOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d }; };
const shift = (iso, n) => { const t = new Date(Date.UTC(...((p) => [p.y, p.m - 1, p.d + n])(ymdOf(iso)))); return t.toISOString().slice(0, 10); };
const specialOn = (iso, place = show.SURREY, offAt = off) => { const p = ymdOf(iso); return P.specialDays(p.y, p.m, p.d, place, offAt); };

// every day of 2026 and 2027, worked out once
const marked = {};
for (let t = Date.UTC(2026, 0, 1); t <= Date.UTC(2027, 11, 31); t += 864e5) {
  const iso = new Date(t).toISOString().slice(0, 10);
  marked[iso] = specialOn(iso);
}
const markedDays = (name) => Object.keys(marked).filter((iso) => marked[iso].some((s) => s.kind === 'tithi' && s.name === name));

test('the fixture is Drik\'s full lists for 2026 and 2027', () => {
  assert.strictEqual(SP.surrey.sankranti.length, 24);
  for (const kind of Object.keys(KIND)) {
    assert.ok(SP.surrey[kind][0].date < '2026-02-01' && SP.surrey[kind].slice(-1)[0].date > '2027-11-30', kind);
  }
  assert.strictEqual(drikDays(SP.surrey, 'ekadashi').length, 49, 'two Ekadashi a month, plus one');
});

test('Ekadashi, Purnima and Amavasya are marked on exactly the days Drik lists them, every day of 2026 and 2027', () => {
  for (const kind of Object.keys(KIND)) {
    assert.deepStrictEqual(markedDays(KIND[kind]), drikDays(SP.surrey, kind), kind);
  }
  // the cases that need more than "the tithi at sunrise"
  const has = (iso, name) => marked[iso].some((s) => s.name === name);
  assert.ok(has('2026-12-19', 'Ekadashi') && !has('2026-12-20', 'Ekadashi'), 'a tithi that touches no sunrise: the day it falls in');
  assert.ok(!has('2027-09-10', 'Ekadashi') && has('2027-09-11', 'Ekadashi'), 'Ekadashi at two sunrises: the second day');
  assert.ok(has('2027-09-25', 'Ekadashi') && !has('2027-09-26', 'Ekadashi'), 'Ekadashi, Dwadashi and Trayodashi on one day: the day before');
  assert.ok(has('2027-02-05', 'Amavasya') && !has('2027-02-06', 'Amavasya'), 'Amavasya at two sunrises: the first day');
  assert.ok(has('2027-01-21', 'Purnima'), 'a Purnima that touches no sunrise');
});

test('Vaikuntha Ekadashi 2026: Drik lists it on 20 December, the day after the Ekadashi tithi day', () => {
  const e = SP.surrey.ekadashi.find((x) => x.names.includes('Vaikuntha Ekadashi') && x.date.startsWith('2026'));
  assert.strictEqual(e.date, '2026-12-20', 'the example event in assets/data/events.csv is on this date');
  assert.ok(marked['2026-12-19'].some((s) => s.name === 'Ekadashi'), 'the panchangam marks the tithi day, 19 December');
  const p = P.computeDay(2026, 12, 20, show.SURREY, off);
  assert.strictEqual(show.fullTithi(p.tithi[0]), 'Shukla Dwadashi', 'on the 20th the day is Dwadashi, as on Drik');
});

test('every Ekadashi, Purnima and Amavasya tithi begins and ends within a minute of Drik', () => {
  const ours = [];
  for (const iso of Object.keys(marked)) for (const s of marked[iso]) if (s.kind === 'tithi') ours.push(s);
  let n = 0, exact = 0;
  for (const kind of Object.keys(KIND)) {
    for (const e of SP.surrey[kind].filter((x) => x.begins && x.ends)) {
      const b = drikInstant(e.begins, e.date), en = drikInstant(e.ends, e.date);
      const s = ours.find((x) => x.name === KIND[kind] && Math.abs(+x.start - b) < 5 * 6e4);
      assert.ok(s, `${kind} beginning ${e.begins} (${e.date}) is not marked on any day`);
      for (const [mine, theirs] of [[s.start, b], [s.end, en]]) {
        const diff = minuteOf(+mine) - minuteOf(theirs);
        assert.ok(Math.abs(diff) <= 1, `${kind} ${e.date}: ${new Date(+mine).toISOString()} against Drik ${theirs}`);
        n++; if (!diff) exact++;
      }
    }
  }
  assert.ok(n >= 200, `${n} times compared`);
  assert.ok(exact / n >= 0.85, `${exact} of ${n} to the minute`);
  console.log(`  special days: ${n} tithi beginnings and ends compared, ${exact} to the minute, the rest one minute out`);
});

test('every Sankranti of 2026 and 2027 is on Drik\'s day, by name, within a minute of Drik\'s moment, and on no other day', () => {
  let exact = 0;
  for (const e of SP.surrey.sankranti) {
    const s = marked[e.date].find((x) => x.kind === 'sankranti');
    assert.ok(s, `${e.date}: no Sankranti`);
    assert.ok(e.names.includes(s.name), `${e.date}: ${s.name}, Drik ${e.names.join(', ')}`);
    const diff = minuteOf(+s.time) - minuteOf(drikInstant(e.time, e.date));
    assert.ok(diff === 0 || diff === -1, `${e.date} ${s.name}: ${diff} min`);
    if (!diff) exact++;
  }
  assert.ok(exact >= 20, `${exact} of 24 to the minute`);
  console.log(`  Sankranti: ${exact} of 24 to the minute, the rest one minute early`);
  const all = Object.keys(marked).filter((iso) => marked[iso].some((x) => x.kind === 'sankranti'));
  assert.deepStrictEqual(all, SP.surrey.sankranti.map((e) => e.date));
  // Mithuna 2026 comes at 12:29 am on 15 June; Drik lists it under the 14th, and so does the page
  assert.strictEqual(SP.surrey.sankranti[5].time, '12:29 AM, Jun 15');
  assert.ok(marked['2026-06-14'].some((x) => x.name === 'Mithuna Sankranti'));
});

test('a Sankranti after midnight belongs to the evening before until the middle of the night (Drik for Kashgar)', () => {
  const K = SP.kashgar, kOff = () => K.offsetMinutes;
  for (const e of K.sankranti) {
    const s = specialOn(e.date, K.place, kOff).find((x) => x.kind === 'sankranti');
    assert.ok(s && e.names.includes(s.name), `${e.date}: ${s && s.name}`);
    assert.ok(Math.abs(minuteOf(+s.time) - minuteOf(drikInstant(e.time, e.date, kOff))) <= 1, `${e.date} time`);
    assert.ok(!specialOn(shift(e.date, 1), K.place, kOff).some((x) => x.kind === 'sankranti'), `${e.date}: the next day too`);
  }
  assert.strictEqual(K.sankranti[6].time, '02:15 AM, Jul 17', 'Karka: after midnight, before the middle of the night');
});

test('the uncommon cases of 2028 and 2029 fall where Drik puts them', () => {
  for (const kind of Object.keys(KIND)) {
    for (const iso of drikDays(SP.rare, kind)) {
      const on = (d) => specialOn(d).some((s) => s.name === KIND[kind]);
      assert.ok(on(iso), `${kind} ${iso}`);
      assert.ok(!on(shift(iso, -1)) && !on(shift(iso, 1)), `${kind} ${iso}: not the day before or after`);
    }
  }
  // which rule each one tests
  assert.deepStrictEqual(drikDays(SP.rare, 'ekadashi'), ['2028-03-06', '2028-04-20', '2028-10-13', '2028-12-27']);
  const atSunrise = (iso) => { const p = ymdOf(iso); return P.computeDay(p.y, p.m, p.d, show.SURREY, off).tithi[0].name; };
  assert.strictEqual(atSunrise('2028-04-19'), 'Ekadashi', '2028-04-20 is the second of two Ekadashi sunrises');
  assert.strictEqual(atSunrise('2028-03-07'), 'Ekadashi', '2028-03-06 is the day before an Ekadashi, Dwadashi and Trayodashi day');
  assert.strictEqual(atSunrise('2028-10-03'), 'Purnima', '2028-10-02 is the first of two Purnima sunrises');
  assert.strictEqual(atSunrise('2029-05-13'), 'Amavasya', '2029-05-12 is the first of two Amavasya sunrises');
});

test('a special day in words: the tithi and its times, or the sun and its moment, and never a fast', () => {
  const words = (iso) => { const p = ymdOf(iso); return show.view(P.computeDay(p.y, p.m, p.d, show.SURREY, off), p, off, marked[iso] || specialOn(iso)).special; };
  assert.deepStrictEqual(words('2026-12-19'), [{ mark: 'Ekadashi', short: 'Ekadashi',
    detail: `The tithi runs from 9:39${NBSP}am until 7:44${NBSP}am tomorrow.`,
    line: `Ekadashi tithi today, from 9:39${NBSP}am until 7:44${NBSP}am tomorrow.` }]);
  assert.deepStrictEqual(words('2027-01-14'), [{ mark: 'Makara Sankranti', short: 'Sankranti',
    detail: `The sun enters Makara rashi at 8:44${NBSP}am.`, line: `Makara Sankranti: the sun enters Makara rashi at 8:44${NBSP}am.` }]);
  assert.strictEqual(words('2026-06-14').find((s) => s.short === 'Sankranti').line, `Mithuna Sankranti: the sun enters Mithuna rashi at 12:29${NBSP}am tomorrow.`);
  assert.strictEqual(words('2027-09-11')[0].line, `Ekadashi tithi today, from 4:30${NBSP}am yesterday until 7:05${NBSP}am.`);
  assert.deepStrictEqual(words('2026-12-13'), [], 'an ordinary day has no mark');
  assert.deepStrictEqual(show.view(days[0].r, days[0].day, off).special, [], 'none when the special days are left out');
  for (const iso of Object.keys(marked)) {
    for (const s of words(iso)) {
      for (const text of [s.mark, s.detail, s.line]) assert.doesNotMatch(text, /fast|vrat|[—–·]|undefined|NaN/i, `${iso}: ${text}`);
    }
  }
});

test('a time on the day before says "yesterday"', () => {
  const day = { y: 2027, m: 9, d: 11 };
  assert.strictEqual(show.clock(new Date(Date.UTC(2027, 8, 10, 11, 30)), day, off), `4:30${NBSP}am yesterday`);
});

test('Share on WhatsApp: a short plain message with the tithi, nakshatra, Rahu kalam, any special day and the site', () => {
  const SITE = 'https://thrivelabs.ca/hanumantemple-demo/';
  const text = show.shareText(views['2026-12-13'], { y: 2026, m: 12, d: 13 }, SITE);
  assert.strictEqual(text, [
    'Namaste. Here is today\'s panchangam for Surrey, BC (Sunday, December 13, 2026).',
    '',
    'Tithi: Shukla Panchami until 6:45 am tomorrow, then Shashthi.',
    'Nakshatra: Shravana until 8:42 pm, then Dhanishtha.',
    'Rahu kalam: 4:11 pm to 5:13 pm.',
    '',
    'See the whole day at Sri Yoga Hanuman Temple:',
    SITE
  ].join('\n'));
  const p = P.computeDay(2026, 12, 19, show.SURREY, off), d19 = { y: 2026, m: 12, d: 19 };
  const t19 = show.shareText(show.view(p, d19, off, marked['2026-12-19']), d19, SITE);
  assert.match(t19, /\nRahu kalam: 11:05 am to 12:07 pm\.\nEkadashi tithi today, from 9:39 am until 7:44 am tomorrow\.\n\n/);
  assert.doesNotMatch(t19, / |[—–·]/, 'plain spaces, no dashes or dots');
  assert.ok(!show.shareText(views['2026-12-13'], { y: 2026, m: 12, d: 13 }, '').includes('See the whole day'), 'no address, no link line');
  const url = show.shareUrl(t19);
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.strictEqual(decodeURIComponent(url.slice('https://wa.me/?text='.length)), t19);
  assert.doesNotMatch(url.slice(20), /[\s&#]/, 'the message is fully encoded');
  assert.strictEqual(show.siteAddress(' https://example.org/preview/ '), 'https://example.org/preview/');
  for (const bad of ['http://example.org/', 'javascript:alert(1)', 'https://a/"onmouseover', '', null]) assert.strictEqual(show.siteAddress(bad), '', String(bad));
});
