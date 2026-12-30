// The search setup in build.py: the noindex switch, canonical links, schema.org JSON-LD, and the files written
// only for a build that search engines may list (docs/seo.md). Every build here goes to its own temporary folder,
// never to dist/, and the folders are removed at the end.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const NOINDEX = '<meta name="robots" content="noindex, nofollow">';
const SEARCH_FILES = ['sitemap.xml', 'robots.txt', 'llms.txt'];
const ADDRESS = '#4, 13415 Comber Way, Surrey, BC V3W 5V8';
const PAGE_COUNT = fs.readdirSync(path.join(ROOT, 'src', 'pages')).filter(f => f.endsWith('.html')).length;
const HOURS = {   // from assets/js/site.js; Wednesday closed
  Sunday: ['08:30-13:00', '15:00-20:30'], Monday: ['08:30-13:00', '15:00-20:30'],
  Thursday: ['08:30-13:00', '15:00-20:30'], Friday: ['08:30-13:00', '15:00-20:30'],
  Tuesday: ['08:30-20:30'], Saturday: ['08:30-20:30']
};

const temps = [];
after(() => temps.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));

function build(env, dir) {
  if (!dir) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'temple-seo-'));
    temps.push(dir);
  }
  const base = { ...process.env };
  for (const k of ['INDEX', 'SITE_URL', 'GIVE_VARIANT', 'SAMPLE_REVIEWS']) delete base[k];
  const r = spawnSync('python3', ['build.py'], { cwd: ROOT, env: { ...base, ...env, DIST_DIR: dir }, encoding: 'utf8' });
  return { dir, status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const head = html => html.slice(0, html.indexOf('</head>'));
const types = node => [].concat(node['@type']);
const text = s => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

function pagesIn(dir) {
  return fs.readdirSync(dir, { recursive: true })
    .map(f => f.split(path.sep).join('/'))
    .filter(f => /(^|\/)index\.html$/.test(f) && !f.startsWith('assets/'))
    .sort();
}

function ldBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
}

describe('default build (a demo copy)', () => {
  let dir, pages;
  before(() => {
    const r = build({});
    assert.strictEqual(r.status, 0, r.out);
    dir = r.dir;
    pages = pagesIn(dir);
  });

  it('builds every page', () => {
    assert.strictEqual(pages.length, PAGE_COUNT);
  });

  it('every page has the noindex tag once, and a canonical link that matches og:url', () => {
    for (const p of pages) {
      const h = head(read(dir, p));
      assert.strictEqual(h.split(NOINDEX).length - 1, 1, p + ': the noindex tag, once');
      const canonical = h.match(/<link rel="canonical" href="([^"]+)">/);
      const ogUrl = h.match(/<meta property="og:url" content="([^"]+)">/);
      assert.ok(canonical, p + ': canonical link');
      assert.strictEqual(canonical[1], ogUrl[1], p);
      assert.match(h, /<meta property="og:image:alt" content="[^"]+">/, p);
      assert.match(h, /<meta name="twitter:image" content="https?:\/\/[^"]+">/, p);
    }
  });

  it('every JSON-LD block parses; the graph names the temple, the society and Guruji, and its links resolve', () => {
    for (const p of pages) {
      const blocks = ldBlocks(read(dir, p));   // JSON.parse throws on a bad block
      assert.ok(blocks.length >= 1, p);
      const graph = blocks[0]['@graph'];
      for (const t of ['HinduTemple', 'NGO', 'Person']) {
        assert.ok(graph.some(n => types(n).includes(t)), p + ': ' + t);
      }
      const ids = new Set(graph.map(n => n['@id']));
      const refs = JSON.stringify(graph).match(/\{"@id":\s*"[^"]+"\}/g).map(s => JSON.parse(s)['@id']);
      for (const ref of refs) assert.ok(ids.has(ref), p + ': ' + ref + ' is defined in the graph');
      const temple = graph.find(n => types(n).includes('HinduTemple'));
      assert.match(temple.image, /^https?:\/\/.+\.jpg$/);
      assert.strictEqual(temple.address.postalCode, 'V3W 5V8');
      assert.ok(!('aggregateRating' in temple) && !('geo' in temple));
      if (p !== 'donate/index.html') assert.strictEqual(blocks.length, 1, p + ': only the donate page has an FAQ block');
    }
  });

  it('opening hours match assets/js/site.js', () => {
    const graph = ldBlocks(read(dir, 'index.html'))[0]['@graph'];
    const temple = graph.find(n => types(n).includes('HinduTemple'));
    const got = {};
    for (const s of temple.openingHoursSpecification) {
      for (const d of [].concat(s.dayOfWeek)) {
        const day = d.replace(/^https?:\/\/schema\.org\//, '');
        (got[day] = got[day] || []).push(s.opens + '-' + s.closes);
      }
    }
    for (const d in got) got[d].sort();
    assert.deepStrictEqual(got, HOURS);
  });

  it('the donate page has an FAQPage with the same questions as its .faq', () => {
    const html = read(dir, 'donate/index.html');
    const start = html.indexOf('<div class="faq">');
    assert.ok(start > 0, 'the donate page has <div class="faq">');
    const faqHtml = html.slice(start, html.indexOf('</section>', start));
    const summaries = [...faqHtml.matchAll(/<summary>([\s\S]*?)<\/summary>/g)].map(m => text(m[1]));
    assert.strictEqual(summaries.length, (faqHtml.match(/<details[\s>]/g) || []).length);
    const faq = ldBlocks(html).find(b => b['@type'] === 'FAQPage');
    assert.ok(faq, 'FAQPage block');
    assert.ok(summaries.length > 0);
    assert.deepStrictEqual(faq.mainEntity.map(q => q.name), summaries);
    for (const q of faq.mainEntity) {
      assert.strictEqual(q['@type'], 'Question');
      assert.ok(q.acceptedAnswer.text.length > 0, q.name);
      assert.ok(!/[<>]/.test(q.acceptedAnswer.text), q.name + ': plain text');
    }
  });

  it('writes no sitemap.xml, robots.txt or llms.txt', () => {
    for (const f of SEARCH_FILES) assert.ok(!fs.existsSync(path.join(dir, f)), f);
  });
});

describe('INDEX=1 with the temple\'s own address', () => {
  const URL = 'https://temple.example/';
  let dir, pages;
  before(() => {
    const r = build({ INDEX: '1', SITE_URL: URL });
    assert.strictEqual(r.status, 0, r.out);
    dir = r.dir;
    pages = pagesIn(dir);
  });

  it('pages have no robots tag, and canonical links use SITE_URL', () => {
    for (const p of pages) {
      const h = head(read(dir, p));
      assert.ok(!h.includes('name="robots"'), p);
      assert.ok(h.match(/<link rel="canonical" href="([^"]+)">/)[1].startsWith(URL), p);
    }
  });

  it('sitemap.xml lists every page by its full address', () => {
    const locs = [...read(dir, 'sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    assert.strictEqual(locs.length, PAGE_COUNT);   // 7 today: the six pages and give/
    assert.ok(locs.includes(URL) && locs.includes(URL + 'donate/'));
    for (const loc of locs) assert.ok(loc.startsWith(URL), loc);
  });

  it('robots.txt welcomes AI crawlers and names the sitemap', () => {
    const robots = read(dir, 'robots.txt');
    assert.match(robots, /^User-agent: \*\nAllow: \/$/m);
    assert.match(robots, /^User-agent: GPTBot\nAllow: \/$/m);
    assert.ok(robots.includes('Sitemap: ' + URL + 'sitemap.xml'));
    assert.ok(!/Disallow/i.test(robots));
  });

  it('llms.txt holds the address and links to the site', () => {
    const llms = read(dir, 'llms.txt');
    assert.ok(llms.startsWith('# Sri Yoga Hanuman Temple\n'));
    assert.ok(llms.includes(ADDRESS));
    assert.ok(llms.includes('](' + URL + 'sevas/)'));
    assert.ok(!/[\u2013\u2014]/.test(llms), 'no en or em dashes');
  });

  it('a later demo build into the same folder removes the three files', () => {
    const r = build({}, dir);
    assert.strictEqual(r.status, 0, r.out);
    for (const f of SEARCH_FILES) assert.ok(!fs.existsSync(path.join(dir, f)), f);
    assert.ok(read(dir, 'index.html').includes(NOINDEX));
  });
});

it('INDEX=1 with a demo address stops the build before it writes anything', () => {
  const r = build({ INDEX: '1', SITE_URL: 'https://thrivelabs.ca/x/' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.out, /demo or preview/);
  assert.ok(!fs.existsSync(path.join(r.dir, 'index.html')));
});

describe('the previous website\'s addresses', () => {
  const POSTER = 'static/media/HanumanJayanthi.e4033ba5e4ee134e7182.jpg';   // the events sheet links to it
  let own;
  before(() => {
    const r = build({ INDEX: '1', SITE_URL: 'https://www.yogahanuman.org/' });
    assert.strictEqual(r.status, 0, r.out);
    own = r.dir;
  });

  it('on the temple\'s own domain every old page leads to a page that exists', () => {
    for (const name of ['FoundersPage', 'Gallery', 'OurTeam', 'PriestServices', 'TempleExpansion', 'TempleMaintainence', 'UpcomingEvents']) {
      const to = read(own, name + '.html').match(/content="0; url=\/([^"#]*)(?:#([^"]*))?"/);
      assert.ok(to, name + ' has no forward');
      const page = read(own, to[1] + 'index.html');
      if (to[2]) assert.ok(page.includes('id="' + to[2] + '"'), name + ': #' + to[2] + ' is not on ' + to[1]);
    }
    assert.ok(fs.statSync(path.join(own, POSTER)).size > 1000);
  });

  it('the not-found page works at any depth and stays out of search', () => {
    const html = read(own, '404.html');
    assert.ok(html.includes('href="/assets/css/site.css'));
    assert.ok(html.includes(NOINDEX));
    assert.ok(!read(own, 'sitemap.xml').includes('404'));
  });

  it('a demo copy has none of them', () => {
    const r = build({});
    assert.strictEqual(r.status, 0, r.out);
    for (const f of ['404.html', 'UpcomingEvents.html', 'static']) assert.ok(!fs.existsSync(path.join(r.dir, f)), f);
  });
});
