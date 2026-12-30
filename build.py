#!/usr/bin/env python3
"""Builds the Sri Yoga Hanuman Temple site.

    python3 build.py

Reads  src/partials/*.html  and  src/pages/*.html
Writes dist/  (static site: open dist/index.html through any web server).
Every build is hidden from search engines unless built with INDEX=1 for the temple's own address (docs/seo.md).

A page file starts with a small header, then a blank line, then the page body:

    title: Donate
    description: One sentence for search results.
    slug: donate            (empty for the home page)
    nav: donate             (which menu item is current)
    css: donate             (optional: also load assets/css/donate.css)
    js: donate              (optional: also load assets/js/donate.js)
    bodyclass: page-donate  (optional)
    og: main-murti          (optional photo key for link previews)

Inside any page or partial:

    {{root}}                 path back to the site root ("" on home, "../" one level down)
    {{photo KEY w=900 sizes="(min-width: 900px) 40vw, 92vw" alt="..." class="..." eager}}
                             a temple photo, resized, with srcset. KEY is one of PHOTOS below.
    {{photo_url KEY 1200}}   just the URL of a photo at that width
    {{include NAME}}         src/partials/NAME.html
    {{scroll NAME | classes | what it is}}
                             a line of names that moves across the page. NAME is a partial of <li> lines;
                             "what it is" is read out by screen readers.
    {{reviews}}              devotees' words (REVIEWS below). Builds nothing while that list is empty.
    {{#NAME}} ... {{/NAME}}  kept only while SITE[NAME] below has a value (a link the temple has yet to supply)
"""
import html
import json
import os
import re
import shutil
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, urlsplit

HERE = Path(__file__).resolve().parent
SRC = HERE / "src"
# Where the build is written. DIST_DIR builds a copy elsewhere, so two preview versions can sit side by side.
DIST = (HERE / os.environ["DIST_DIR"]) if os.environ.get("DIST_DIR") else HERE / "dist"
# Not used since 26 Dec 2026 (one demo only; v2 and v3 were retired). GIVE_VARIANT=zeffy builds the v3 preview: Zeffy's own monthly form takes the place of the give card
# (src/partials/give-zeffy.html instead of give-card.html) on the home, Give and Donate pages.
GIVE_VARIANT = os.environ.get("GIVE_VARIANT", "card")
PARTIAL_SWAP = {"give-card": "give-zeffy"} if GIVE_VARIANT == "zeffy" else {}

# After changing a picture in photos-original/ under the same name: REMAKE=its-key python3 build.py makes its sizes again.
REMAKE = os.environ.get("REMAKE", "")

SITE = {
    "name": "Sri Yoga Hanuman Temple",
    "legal": "Sri Yoga Hanuman Cultural Society",
    "phone": "+1 778-780-1914",
    "tel": "+17787801914",
    "email": "info@yogahanuman.org",
    # Where the Sevas page sends a request: the web app address of tools/seva-requests.gs (a Google Apps Script
    # that saves the request in a sheet and emails it to the temple). Empty = the form opens the visitor's own
    # email app instead, as it did before 14 Dec 2026. How to set it up or move it: docs/seva-requests.md
    "seva_endpoint": "https://script.google.com/macros/s/AKfycbwhWs-J4D4BAQbn_XmC2B7NPgGiglYdbMuxIy_pHEM3AmVkljMcc5vz4SIVLdgpXytqQw/exec",
    "address": "#4, 13415 Comber Way, Surrey, BC V3W 5V8",
    # The same address in parts, for search engines (schema.org PostalAddress). The build stops if the two disagree.
    "address_parts": {"streetAddress": "#4, 13415 Comber Way", "addressLocality": "Surrey", "addressRegion": "BC",
                      "postalCode": "V3W 5V8", "addressCountry": "CA"},
    "maps": "https://www.google.com/maps/search/?api=1&query=Sri+Yoga+Hanuman+Temple+13415+Comber+Way+Surrey+BC",
    # The temple's Zeffy form behind the give card, "Donate to RENOVATION/CONSTRUCTION SEVA" (the temple sent it on
    # 22 Dec 2026). Checked 26 Dec 2026: it opens on Monthly with $99, $199, $499, $999 or any amount, and ?amount=199
    # on its address opens it with that amount chosen (assets/js/site.js adds it). One-time gifts there are $100, $200,
    # $500 and $1,000; no address opens it on One-time. If the temple changes the amounts on Zeffy, change the four in
    # src/partials/give-card.html too. Until 26 Dec 2026 the card opened
    #   https://www.zeffy.com/donation-form/investing-in-our-community-support-sri-yoga-hanuman-cultural-society
    "zeffy_monthly": "https://www.zeffy.com/en-CA/donation-form/donate-to-temple-development-seva",
    # The temple's one-time form on Zeffy was deleted (seen 10 Dec 2026: "The campaign ... has been deleted";
    # the temple's own site still links to it). It was:
    #   https://www.zeffy.com/donation-form/yoga-hanuman-cultural-society-contribute-towrards-temple-expansion-plan-and-assit-in-moving-from-rented-permises
    # Put the temple's new one-time link here and the "Give once on Zeffy" buttons come back by themselves.
    "zeffy_once": "",
    # The society's Zeffy form for the mortgage on the Langley land (monthly or one-time), embedded on the
    # Give page at #mortgage by assets/js/zeffy.js (15 Dec 2026). The path is Zeffy's embed address for it.
    "zeffy_mortgage_embed": "/embed/donation-form/support-mortgage-payments-with-monthly-contributions",
    "zeffy_mortgage": "https://www.zeffy.com/en-CA/donation-form/support-mortgage-payments-with-monthly-contributions",
    # Zeffy's embed address for the give card's earlier form, used only by the v3 preview (GIVE_VARIANT=zeffy).
    # Checked 15 Dec 2026: monthly only, $101, $251, $501, $1,001 or any amount, charged on the 15th.
    "zeffy_monthly_embed": "/embed/donation-form/investing-in-our-community-support-sri-yoga-hanuman-cultural-society",
    "etransfer_expansion": "yhbcca@gmail.com",
    # One-time gifts go to the same address as monthly ones since 15 Dec 2026 (the temple asked; it was
    # yogahanumantemple@gmail.com before).
    "etransfer_temple": "yhbcca@gmail.com",
    "instagram": "https://instagram.com/yogahanumantemplesurrey",
    "facebook": "https://www.facebook.com/sriyogahanumantemple",
    "youtube": "https://youtube.com/@yogahanumanculturalsociety",
    # The temple's official WhatsApp channel ("Sri Yoga Hanuman Temple Official"). Since 19 Dec 2026 it is the one
    # WhatsApp link everywhere (the temple asked); before, most links went to the community group.
    # assets/js/events.js has the same link (WHATSAPP).
    "whatsapp": "https://whatsapp.com/channel/0029VbAVSZd0lwgxDHMPMT0H",
    # WhatsApp's own chat link for the temple phone (the same number as "tel", without the +)
    "whatsapp_chat": "https://wa.me/17787801914",
}

# Words from devotees, shown on the home page as a slow scroll above "Come for darshan".
# Leave this empty until the temple sends real words and each person has agreed to be quoted:
# with nothing here the section is not built at all. One line per person, for example
#     {"words": "What they said.", "name": "First name", "note": "Surrey"},      (note is optional)
REVIEWS = []
if os.environ.get("SAMPLE_REVIEWS"):   # layout check only: python3 build.py with SAMPLE_REVIEWS=1. Never publish this.
    REVIEWS = [
        {"words": "Example only. A devotee's own words will go here, two or three sentences long, once the temple sends them.", "name": "Example name", "note": "Surrey"},
        {"words": "Example only. A shorter line sits like this.", "name": "Example name"},
        {"words": "Example only. A longer piece runs on for a few lines, the way a real review often does, and the card grows to hold it without the others changing size.", "name": "Example name", "note": "Langley"},
    ]

# Where the site is published. Only link previews (og:image) need the full address.
# A copy published somewhere else (a preview address) is built with SITE_URL set in the environment.
SITE_URL = os.environ.get("SITE_URL", "https://thrivelabs.ca/hanumantemple-demo/")

# Search engines. Every build asks search engines not to list it (a robots "noindex" tag on each page), unless it
# is built with INDEX=1 for an address that is not a demo or preview copy. Only then does it also write
# sitemap.xml, robots.txt and llms.txt. For the temple's own address, for example:
#     INDEX=1 SITE_URL=https://www.yogahanuman.org/ python3 build.py
# What is set up, and what to do after launch: docs/seo.md
INDEX = os.environ.get("INDEX", "")
DEMO_HOSTS = {"thrivelabs.ca", "www.thrivelabs.ca", "localhost", "127.0.0.1", "::1"}
SITE_HOST = (urlsplit(SITE_URL).hostname or "").lower()
IS_DEMO_HOST = not SITE_HOST or SITE_HOST in DEMO_HOSTS or SITE_HOST.endswith((".thrivelabs.ca", ".localhost"))
INDEXABLE = INDEX == "1" and not IS_DEMO_HOST
# On the temple's own domain the site also answers for the website it replaced (see write_old_site_files)
OWN_DOMAIN = not IS_DEMO_HOST and urlsplit(SITE_URL).path == "/"
OLD_PAGES = {"FoundersPage": "about/#story", "Gallery": "gallery/", "OurTeam": "about/", "PriestServices": "sevas/",
             "TempleExpansion": "donate/#expansion", "TempleMaintainence": "donate/", "UpcomingEvents": "events/"}

# The temple's own photographs. tools/fetch_photos.py copies the originals from the temple's current
# website (MEDIA) into photos-original/, and the build makes the resized copies the pages use.
MEDIA = "https://www.yogahanuman.org/static/media/"
PHOTO_SRC = HERE / "photos-original"
PHOTO_OUT = HERE / "assets" / "img" / "photos"
PHOTOS = {
    # key: (file on the temple's site, width, height, what it shows)
    "main-murti":        ("WhatsApp Image 2025-07-12 at 14.28.39.12208aeca96f082249b6.jpeg", 785, 1280, "The main murti in a silver crown, garlanded in jasmine, marigold and betel leaves"),
    "all-deities":       ("All_Dieties.19ec225a78f3fd069178.png", 975, 675, "The full sanctum: the main murti under a golden arch with shrines on either side"),
    "abhishekam":        ("11.a2c9f7370a9a9c781e9d.jpg", 4898, 3265, "A priest pours milk over a small Hanuman murti during abhishekam"),
    "chanting":          ("12.99c3cf89e01bdd0df2ed.jpg", 4032, 3024, "Devotees seated in rows, chanting before a painting of Yoga Hanuman"),
    "ganesha":           ("16.4126e33372fc368a5a58.jpg", 3265, 4898, "Sri Ganesha in orange silk beneath a golden arch"),
    "shrines-wide":      ("14.b3189e2e137b9c0feffc.jpg", 4898, 3265, "Two shrines framed by golden arches"),
    "shrines-gold":      ("10.8c4ec171a28a9657bcb2.jpg", 4898, 3265, "Murtis dressed in white and green silk in golden shrines"),
    "shrines-tall":      ("15.507417368daeb48fb0f6.jpg", 3265, 4898, "Shrines dressed in green and red silk under a red coffered ceiling"),
    "balaji-abhishekam": ("SriBalajiAbhisheka_SYHCS_2023_0519_Original.f142dee529a295a844b2.jpg", 3263, 4903, "Sri Balaji abhishekam, May 2023"),
    "siva-abirami":      ("Lord_Siva_Abirami.5267a90ed7d50ae75450.png", 852, 641, "The shrines of Lord Shiva and Abirami"),
    "pooja-wide":        ("6.3ae462e5afd574131d2d.jpg", 2731, 1537, "Priests conduct a pooja before the sanctum"),
    "utsavar-canopy":    ("7.c9da323c828d13bffdff.jpg", 1537, 2049, "Priests chant beside the festival murti under an embroidered canopy"),
    "evening-crowd":     ("13.7cd3a998e7451b904964.jpg", 4898, 3265, "The hall full of devotees on a festival evening"),
    "night-offering":    ("17.8f31b1128ab03bc7e17a.jpg", 3265, 4898, "Priests make an offering by lamplight"),
    "kalasam":           ("4.771007227cbe008e336c.jpg", 1536, 2049, "A priest bows to the decorated festival murti"),
    "utsava-murti":      ("8.35fd4c459af6a6401a5d.jpg", 2731, 1537, "The festival murti in gold, with silver bowls set out for abhishekam"),
    "aarti":             ("9.e0013bb44e136a4294b3.jpg", 2731, 1537, "A priest raises the lamp during aarti"),
    "gathering":         ("WhatsApp Image 2025-07-12 at 14.29.37 (5).db694c8320bc7006e5ad.jpeg", 1600, 900, "Devotees fill the hall, seen from above"),
    "pooja-floor":       ("19.e8892d543365d5307a2b.jpg", 3420, 1917, "Priests seated on the floor performing a pooja"),
    "venkateswara":      ("WhatsApp Image 2025-07-12 at 14.29.38 (1).2811daf11a9f32a87d13.jpeg", 915, 1600, "Sri Venkateswara in full alankaram"),
    "flower-alankaram":  ("WhatsApp Image 2025-07-12 at 14.29.37 (1).38d71dfd93f4eef16921.jpeg", 900, 1600, "The festival murti dressed in flowers and fruit"),
    "garudotsavam":      ("1Garudotsavam3.160d9b4fb985867d8876.jpg", 1080, 1080, "Sri Srinivasa Garudotsavam: the murti carried out in marigold garlands"),
    "festival-crowd":    ("WhatsApp Image 2025-07-12 at 14.29.38 (2).4f128465f29940519114.jpeg", 1600, 738, "A festival evening inside the temple"),
    "garuda-night":      ("1.b7729cca706f3d8a61c9.jpg", 1080, 1080, "Garudotsavam at night, under two ceremonial umbrellas"),
    "sanctum-night":     ("WhatsApp Image 2025-07-12 at 14.28.39 (3).c6945c161e68b678dc60.jpeg", 1280, 720, "The sanctum lit for the evening"),
    "dhoopam":           ("2.e63c9b3cbec8a0f9ad06.jpg", 768, 1024, "Incense rises during the dhoopam offering"),
    "procession":        ("5.2f88e1cecf8cdecad2de.jpg", 1080, 1080, "The Garudotsavam procession sets out along the street"),
    "procession-pair":   ("WhatsApp Image 2025-07-12 at 14.28.39 (1).9af4a5cb655512e98a76.jpeg", 1280, 720, "Two priests carry the festival murti"),
    "sparklers":         ("3.da0a8a1748fae6f59953.jpg", 1080, 764, "Families with sparklers outside the temple at night"),
    # Not on the temple's site: the temple sent it on 19 Dec 2026 (a Gemini share, "Priest Photo Transformation").
    # None tells tools/fetch_photos.py there is nothing to fetch; keep photos-original/guruji-blessing.jpeg.
    "guruji-blessing":   (None, 1054, 960, "Guruji blessing a devotee with a mala"),
    # Sent by the temple, 29 Dec 2026, on a rainbow background (photos-original/as-sent/). Only the background was
    # changed, to the site's maroon, with tools/portrait-mask.swift and tools/portrait-backdrop.py.
    "guruji-portrait":   (None, 1572, 2410, "Guruji Sri Ram Shakti, founder of the temple"),
    # Sent by the temple, 29 Dec 2026 (photos-original/as-sent/). The procession is a still from a video: the player's
    # bar at the bottom and a sign at the left were cropped off.
    "umbrella-procession": (None, 807, 1320, "A priest carries the garlanded festival murti under the ceremonial umbrella"),
    "guruji-smile":      (None, 950, 1600, "Guruji Sri Ram Shakti smiling, with the flower garlands of the shrine behind him"),
    "logo":              ("Hanuman Logo.89ad4cc0147e74c676c9.jpeg", 640, 640, "Sri Yoga Hanuman Temple emblem"),
}


# Tamil, Telugu and Kannada appear only in these few phrases, so the fonts are cut down to just these letters.
SCRIPT_TEXT = "ஸ்ரீ யோகா ஹனுமான் ஆலயம் ஸ்ரீ ராம ஜெயம் శ్రీ యోగ హనుమాన్ దేవాలయం శ్రీ రామ జయం ಶ್ರೀ ಯೋಗ ಹನುಮಾನ್ ದೇವಾಲಯ ಶ್ರೀ ರಾಮ ಜಯಂ"
SCRIPT_FONTS = ("https://fonts.googleapis.com/css2?family=Anek+Tamil:wght@500&family=Anek+Telugu:wght@500"
                "&family=Anek+Kannada:wght@500&display=swap&text=" + quote("".join(sorted(set(SCRIPT_TEXT)))))


_wanted = set()  # (key, width, ext) of every resized copy the pages ask for


def photo_file(key, width, ext="webp"):
    """Path from the site root of a photo at a given width. Remembers it so make_photos() can make it."""
    width = min(int(width), PHOTOS[key][1])
    _wanted.add((key, width, ext))
    return f"assets/img/photos/{key}-{width}.{ext}"


def photo_src(key, width, root=""):
    return root + photo_file(key, width)


def make_photos():
    """Makes any resized copy the pages ask for that is not in assets/img/photos/ yet, and removes unused ones."""
    PHOTO_OUT.mkdir(parents=True, exist_ok=True)
    wanted = {f"{k}-{w}.{e}": (k, w, e) for k, w, e in _wanted}
    for old in PHOTO_OUT.iterdir():
        if old.name not in wanted and re.fullmatch(r"[\w-]+-\d+\.(webp|jpg)", old.name):
            old.unlink()
    todo = {}
    for name, (key, width, ext) in wanted.items():
        if key == REMAKE or not (PHOTO_OUT / name).exists():
            todo.setdefault(key, []).append((width, ext, name))
    if not todo:
        return
    try:
        from PIL import Image, ImageOps
    except ImportError:
        sys.exit("build: new photo sizes are needed. Install Pillow (pip install pillow) and run again.")
    for key, sizes in sorted(todo.items()):
        source = next(iter(sorted(PHOTO_SRC.glob(key + ".*"))), None)
        if source is None:
            sys.exit(f"build: photos-original/{key}.* is missing. Run: python3 tools/fetch_photos.py")
        with Image.open(source) as opened:
            im = ImageOps.exif_transpose(opened)
            if im.size != (PHOTOS[key][1], PHOTOS[key][2]):
                sys.exit(f"build: {source.name} is {im.size[0]}x{im.size[1]}, but PHOTOS says {PHOTOS[key][1]}x{PHOTOS[key][2]}")
            see_through = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            im = im.convert("RGBA" if see_through else "RGB")
            for width, ext, name in sorted(sizes):
                small = im.resize((width, round(im.size[1] * width / im.size[0])), Image.LANCZOS)
                if ext == "jpg":
                    if see_through:
                        flat = Image.new("RGB", small.size, "white")
                        flat.paste(small, mask=small.getchannel("A"))
                        small = flat
                    small.save(PHOTO_OUT / name, quality=84, optimize=True, progressive=True)
                else:
                    # large copies are shown on dense screens, where a lower quality cannot be seen and loads much faster
                    small.save(PHOTO_OUT / name, quality=78 if width <= 600 else 66, method=6)
                print("photo", name)


def photo_tag(args, root=""):
    """{{photo KEY w=900 sizes="..." alt="..." class="..." eager}}"""
    m = re.match(r"\s*([\w-]+)(.*)$", args, re.S)
    key, rest = m.group(1), m.group(2)
    if key not in PHOTOS:
        sys.exit(f"build: unknown photo '{key}'")
    name, natural_w, natural_h, described = PHOTOS[key]
    opts = dict(re.findall(r'([\w-]+)="([^"]*)"', rest))
    opts.update({k: v for k, v in re.findall(r"([\w-]+)=([^\s\"]+)", rest) if k not in opts})
    flags = set(re.sub(r'[\w-]+=("[^"]*"|\S+)', "", rest).split())
    w = min(int(opts.get("w", 900)), natural_w)
    widths = sorted({x for x in (360, 560, 800, 1100, 1500, 2000) if x <= max(w * 2, 560) and x <= natural_w} | {w})
    srcset = ", ".join(f"{photo_src(key, x, root)} {x}w" for x in widths)
    alt = opts.get("alt", described)
    attrs = [
        f'src="{html.escape(photo_src(key, w, root))}"',
        f'srcset="{html.escape(srcset)}"',
        f'sizes="{html.escape(opts.get("sizes", "100vw"))}"',
        f'width="{natural_w}" height="{natural_h}"',
        f'alt="{html.escape(alt)}"',
        'decoding="async"',
        ('loading="eager"' if key == "logo" else 'loading="eager" fetchpriority="high"') if "eager" in flags else 'loading="lazy"',
    ]
    if "class" in opts:
        attrs.insert(0, f'class="{html.escape(opts["class"])}"')
    return "<img " + " ".join(attrs) + ">"


def parse_page(path):
    text = path.read_text(encoding="utf-8")
    head, _, body = text.partition("\n\n")
    meta = {}
    for line in head.splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta, body


def scroll_html(items, classes, label):
    """A line that moves sideways for ever: the same list three times, the second and third hidden from screen readers."""
    sets = "".join(f'\n    <ul class="scroll__set"{hid}>\n{items}\n    </ul>' for hid in ("", ' aria-hidden="true"', ' aria-hidden="true"'))
    return (f'<div class="scroll {classes}" data-scroll role="group" aria-label="{html.escape(label)}">\n'
            '  <button class="scroll__pause" type="button" data-scroll-pause aria-pressed="false">Pause the moving words</button>\n'
            f'  <div class="scroll__track">{sets}\n  </div>\n</div>')


def reviews_html():
    if not REVIEWS:
        return ""
    cards = []
    for r in REVIEWS:
        by = html.escape(r["name"]) + ((", " + html.escape(r["note"])) if r.get("note") else "")
        cards.append(f'      <li class="word"><blockquote>{html.escape(r["words"])}</blockquote><p class="word__by">{by}</p></li>')
    while len(cards) < 6:   # a short list is repeated so the line never runs out on a wide screen
        cards = cards + cards
    return ('<section class="field field--cream" id="words">\n'
            '  <div class="wrap"><div class="field__head" data-reveal><h2 class="display display--lg">In devotees\' words</h2></div></div>\n'
            + scroll_html("\n".join(cards), "scroll--words", "What devotees say about the temple") + '\n</section>\n')


def render(text, ctx, depth=0):
    if depth > 6:
        sys.exit("build: includes nested too deep")

    def include(m):
        p = SRC / "partials" / (PARTIAL_SWAP.get(m.group(1), m.group(1)) + ".html")
        if not p.exists():
            sys.exit(f"build: missing partial {p.name}")
        return render(p.read_text(encoding="utf-8"), ctx, depth + 1)

    text = re.sub(r"\{\{include\s+([\w-]+)\}\}", include, text)

    def scroll(m):
        p = SRC / "partials" / (m.group(1) + ".html")
        if not p.exists():
            sys.exit(f"build: missing partial {p.name}")
        return scroll_html(render(p.read_text(encoding="utf-8"), ctx, depth + 1).rstrip(), m.group(2).strip(), m.group(3).strip())

    text = re.sub(r"\{\{scroll\s+([\w-]+)\s*\|([^|}]*)\|([^}]*)\}\}", scroll, text)
    # {{#name}} ... {{/name}} is kept only while SITE[name] has a value
    text = re.sub(r"\{\{#(\w+)\}\}(.*?)\{\{/\1\}\}\n?", lambda m: m.group(2) if SITE.get(m.group(1)) else "", text, flags=re.S)
    text = re.sub(r"\{\{photo_url\s+([\w-]+)\s+(\d+)\}\}", lambda m: html.escape(photo_src(m.group(1), m.group(2), ctx["root"])), text)
    text = re.sub(r"\{\{photo\s+(.*?)\}\}", lambda m: photo_tag(m.group(1), ctx["root"]), text, flags=re.S)

    def var(m):
        k = m.group(1)
        if k in ctx:
            return ctx[k]
        if k in SITE:
            return html.escape(SITE[k])
        sys.exit(f"build: unknown variable {{{{{k}}}}}")

    return re.sub(r"\{\{([\w]+)\}\}", var, text)


def nav_current(ctx, key):
    return ' aria-current="page"' if ctx.get("nav") == key else ""


# ---------- search engines and AI search (docs/seo.md) ----------

ROBOTS_NOINDEX = '<meta name="robots" content="noindex, nofollow">\n'
SEARCH_FILES = ("sitemap.xml", "robots.txt", "llms.txt")
# Crawlers of AI search tools, each welcomed by name in robots.txt
AI_CRAWLERS = ("GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot",
               "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended")
FAQ_PAGES = {"donate"}   # pages whose <div class="faq"> questions are also given to search engines
DAY_NAMES = ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")


def check_search_switch():
    """Stops the build when INDEX asks for something that would put a demo copy, or a broken address, in search."""
    if INDEX not in ("", "0", "1"):
        sys.exit(f"build: INDEX={INDEX} is not understood. Use INDEX=1 to let search engines list the site, or leave it out.")
    if INDEX != "1":
        return
    if IS_DEMO_HOST:
        sys.exit(f"build: INDEX=1 is only for the temple's own address, but SITE_URL is {SITE_URL}, a demo or preview "
                 "copy, which must stay out of search. Set SITE_URL to the temple's own address, or leave INDEX out.")
    if not re.fullmatch(r"https?://[^/?#]+/([^?#]*/)?", SITE_URL):
        sys.exit(f"build: with INDEX=1, SITE_URL must be a full address ending in /, like https://www.yogahanuman.org/ (it is {SITE_URL})")
    if urlsplit(SITE_URL).path != "/":
        print("build: note: search engines read robots.txt only at the top of a domain. This site is in a folder, "
              "so submit sitemap.xml in Search Console by hand (docs/seo.md).")


def read_hours():
    """The temple hours, read from assets/js/site.js: the one place the site keeps them (the open or closed line on
    every page uses them there). Returns seven lists of (opens, closes) in minutes from midnight, Sunday first."""
    js = (HERE / "assets" / "js" / "site.js").read_text(encoding="utf-8")
    try:
        # var SPLIT = [[510, 780], [900, 1230]], FULL = [[510, 1230]];  var HOURS = [SPLIT, SPLIT, FULL, [], ...];
        named = dict(re.findall(r"\b([A-Z][A-Z_]*)\s*=\s*(\[\s*\[[\d\s,\[\]]*\]\s*\])", js))
        expr = re.search(r"\bvar\s+HOURS\s*=\s*(\[[^;]*\])\s*;", js).group(1)
        days = json.loads(re.sub(r"\b[A-Z][A-Z_]*\b", lambda m: named[m.group(0)], expr))
    except (AttributeError, KeyError, ValueError):
        days = None
    good = isinstance(days, list) and len(days) == 7 and all(
        isinstance(day, list) and all(isinstance(r, list) and len(r) == 2 and all(type(x) is int for x in r)
                                      and 0 <= r[0] < r[1] <= 1440 for r in day) for day in days)
    if not good:
        sys.exit("build: could not read the temple hours from assets/js/site.js (the line var HOURS = [...] and the "
                 "lists it names, in minutes from midnight, Sunday first). Search engines are given the hours from there.")
    return [[tuple(r) for r in day] for day in days]


def hours_groups(days):
    """Days that keep the same hours, together, in week order: [(["Tuesday", "Saturday"], [(510, 1230)]), ...]"""
    groups = {}
    for name, ranges in zip(DAY_NAMES, days):
        if ranges:
            groups.setdefault(tuple(ranges), []).append(name)
    return [(names, list(ranges)) for ranges, names in groups.items()]


def hhmm(minutes):
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def clock(minutes):
    """510 -> "8:30 am", 780 -> "1 pm" """
    h, m = divmod(minutes, 60)
    return f"{(h - 1) % 12 + 1}{f':{m:02d}' if m else ''} {'am' if h % 24 < 12 else 'pm'}"


def and_list(words):
    return ", ".join(words[:-1]) + " and " + words[-1] if len(words) > 1 else "".join(words)


def ld_script(data):
    """A schema.org JSON-LD block. "</" is written "<\\/" so nothing in it can close the <script> early."""
    text = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    return f'<script type="application/ld+json">{text}</script>\n'


def search_graph():
    """Who and what the temple is, for search engines and AI search tools: on every page, as one JSON-LD graph."""
    parts = SITE["address_parts"]
    joined = f'{parts["streetAddress"]}, {parts["addressLocality"]}, {parts["addressRegion"]} {parts["postalCode"]}'
    if joined != SITE["address"]:
        sys.exit(f'build: SITE["address_parts"] ({joined}) no longer matches SITE["address"] ({SITE["address"]}). '
                 "Change both together.")
    temple, society, guruji = SITE_URL + "#temple", SITE_URL + "#society", SITE_URL + "#guruji"
    address = {"@type": "PostalAddress", **parts}
    hours = [{"@type": "OpeningHoursSpecification", "dayOfWeek": names, "opens": hhmm(opens), "closes": hhmm(closes)}
             for names, ranges in hours_groups(read_hours()) for opens, closes in ranges]
    return {"@context": "https://schema.org", "@graph": [
        {
            # Also an Organization: a HinduTemple alone is only a place, which has no email, founder,
            # foundingDate or parentOrganization, and could not be the place Guruji "worksFor".
            "@type": ["HinduTemple", "Organization"], "@id": temple,
            "name": SITE["name"],
            "alternateName": "Shri Hanumath sametha Shiva Vishnu Temple",
            "url": SITE_URL,
            "description": "A Hindu temple in Surrey, BC, home to a thirteen-foot Hanuman seated in meditation on a lotus.",
            "image": SITE_URL + photo_file("main-murti", 1200, "jpg"),
            "telephone": SITE["tel"],
            "email": SITE["email"],
            "address": address,
            "hasMap": SITE["maps"],
            "openingHoursSpecification": hours,
            "foundingDate": "2010",
            "founder": {"@id": guruji},
            "parentOrganization": {"@id": society},
            "sameAs": [SITE["instagram"], SITE["facebook"], SITE["youtube"]],
        },
        {
            "@type": "NGO", "@id": society,
            "name": SITE["legal"],
            "url": SITE_URL,
            "logo": SITE_URL + "assets/img/society-logo.webp",
            "email": SITE["email"],
            "telephone": SITE["tel"],
            "address": address,
            "founder": {"@id": guruji},
            "potentialAction": {"@type": "DonateAction", "name": "Give monthly to Sri Yoga Hanuman Temple",
                                "target": SITE["zeffy_monthly"], "recipient": {"@id": society}},
        },
        {
            "@type": "Person", "@id": guruji,
            "name": "Sri Ram Shakti",
            "alternateName": "Guruji",
            "jobTitle": "Founder, Acharya and Kṣetrādhipati (Chief Priest)",
            "worksFor": {"@id": temple},
            "url": SITE_URL + "about/#story",
        },
    ]}


class FaqReader(HTMLParser):
    """Reads the questions and answers out of <div class="faq"><details><summary>Question</summary>Answer</details>,
    as plain text."""

    def __init__(self):
        super().__init__()
        self.depth = 0      # how many <div>s deep inside the faq we are; 0 is outside it
        self.part = None    # inside a <details>: "q" in its <summary>, "a" after it
        self.items = []     # [question, answer]

    def handle_starttag(self, tag, attrs):
        if not self.depth:
            if tag == "div" and "faq" in (dict(attrs).get("class") or "").split():
                self.depth = 1
        elif tag == "div":
            self.depth += 1
        elif tag == "details":
            self.items.append(["", ""])
            self.part = "a"
        elif tag == "summary" and self.part:
            self.part = "q"
        elif tag in ("p", "br", "li") and self.part:
            self.items[-1][1] += " "

    def handle_endtag(self, tag):
        if not self.depth:
            return
        if tag == "div":
            self.depth -= 1
        elif tag == "summary" and self.part:
            self.part = "a"
        elif tag == "details":
            self.part = None

    def handle_data(self, data):
        if self.depth and self.part:
            self.items[-1][0 if self.part == "q" else 1] += data


def faq_ld(content):
    """FAQPage JSON-LD from the questions a page shows in its <div class="faq">. Empty if it has none."""
    reader = FaqReader()
    reader.feed(content)
    reader.close()
    items = [(" ".join(q.split()), " ".join(a.split())) for q, a in reader.items]
    questions = [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in items if q and a]
    if not questions:
        return ""
    return ld_script({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": questions})


def llms_txt():
    """A short Markdown guide to the temple for AI tools (llmstxt.org). Each fact in it is on the site's own pages."""
    u, days = SITE_URL, read_hours()
    hours = " ".join(f"{and_list(names)}, {' and '.join(f'{clock(o)} to {clock(c)}' for o, c in ranges)}."
                     for names, ranges in hours_groups(days))
    closed = [name for name, ranges in zip(DAY_NAMES, days) if not ranges]
    if closed:
        hours += f" Closed on {and_list(closed)}."
    return f"""# {SITE["name"]}

> {SITE["name"]} is a Hindu temple at {SITE["address"]}, Canada, home to a thirteen-foot Hanuman seated in meditation on a lotus. Guruji Sri Ram Shakti founded it in 2010. It is run by the {SITE["legal"]}, a registered charity.

## Visit

- Address: {SITE["address"]}
- Phone: {SITE["phone"]}
- Email: {SITE["email"]}
- Hours: {hours}
- Weekly chanting at 6 pm: Hanuman Chalisa every Tuesday and Vishnu Sahasranamam every Saturday.
- Offerings: fruits and flowers may be offered. Cooked food or sweets prepared outside are not permitted.
- [Visit the temple]({u}#visit): hours, address and directions
- [Events and festivals]({u}events/)

## Services

- [Sevas and priest services]({u}sevas/): sevas at the temple and priest services at home, arranged by email, WhatsApp or phone.

## Giving

- [Give]({u}donate/): give monthly by card through Zeffy, or by Interac e-Transfer.
- The temple expansion: a permanent temple, expected to cost $11 million in three phases: the land in Langley, BC, now secured with its mortgage in progress ($4 million), renovating the old building ($2 million), and building the goshala and the Bhavya Mandir, the grand temple ($5 million).

## About

- [Our story]({u}about/): founded in 2010 by Guruji Sri Ram Shakti and run by the {SITE["legal"]}, a registered charity.
- [Gallery]({u}gallery/): photographs of the temple.
"""


def write_search_files(page_files):
    """sitemap.xml, robots.txt and llms.txt, only for a build search engines may list. Any other build removes them."""
    if not INDEXABLE:
        for name in SEARCH_FILES:
            (DIST / name).unlink(missing_ok=True)
        return
    urls = []
    for target in page_files:
        if target.name != "index.html":   # 404.html
            continue
        folder = target.parent.relative_to(DIST).as_posix()
        urls.append(SITE_URL + ("" if folder == "." else folder + "/"))
    urls.sort(key=lambda url: (url != SITE_URL, url))
    sitemap = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
               + "".join(f"  <url><loc>{html.escape(url)}</loc></url>\n" for url in urls) + "</urlset>\n")
    robots = ("# Search engines and AI search tools are welcome to read every page.\n"
              "User-agent: *\nAllow: /\n\n"
              + "".join(f"User-agent: {bot}\nAllow: /\n\n" for bot in AI_CRAWLERS)
              + f"Sitemap: {SITE_URL}sitemap.xml\n")
    for name, text in zip(SEARCH_FILES, (sitemap, robots, llms_txt())):
        (DIST / name).write_text(text, encoding="utf-8")
        print("built", os.path.relpath(DIST / name, HERE))


def write_old_site_files():
    """The website this one replaced had its own page addresses (/Gallery, /OurTeam ...), and one event poster that the
    events sheet still points to. On the temple's own domain they keep working: each old page leads to the new one, and
    the files in src/old-site/ sit at their old addresses. A file named Gallery.html answers /Gallery on GitHub Pages."""
    if not OWN_DOMAIN:
        return
    shutil.copytree(SRC / "old-site", DIST, dirs_exist_ok=True)
    for name, to in OLD_PAGES.items():
        (DIST / f"{name}.html").write_text(
            '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Sri Yoga Hanuman Temple</title>\n'
            f'<meta http-equiv="refresh" content="0; url=/{to}">\n<link rel="canonical" href="{SITE_URL}{to.split("#")[0]}">\n'
            f'</head>\n<body><p>This page has moved. <a href="/{to}">Go to the new page</a></p></body>\n</html>\n', encoding="utf-8")


def render_pages():
    """Returns {output file: html} for every page. Writes nothing."""
    layout = (SRC / "partials" / "layout.html").read_text(encoding="utf-8")
    graph = ld_script(search_graph())
    pages = {}
    not_found = SRC / "404.html"   # GitHub Pages shows it for any address that does not exist, at any depth
    for path in sorted((SRC / "pages").glob("*.html")) + ([not_found] if OWN_DOMAIN else []):
        meta, body = parse_page(path)
        slug = meta.get("slug", "").strip("/")
        root = "/" if path == not_found else "../" * (slug.count("/") + 1) if slug else ""
        ctx = {
            "root": root,
            "title": html.escape(meta.get("title", SITE["name"])),
            "description": html.escape(meta.get("description", "")),
            "canonical_path": (slug + "/") if slug else "",
            "bodyclass": meta.get("bodyclass", ""),
            "nav": meta.get("nav", ""),
            "og_url": html.escape(SITE_URL + ((slug + "/") if slug else "")),
            # "og: card" (the default) is the designed share picture; any other value is a photo key
            "og_image": html.escape(SITE_URL + ("assets/img/share-card.jpg" if meta.get("og", "card") == "card" else photo_file(meta["og"], 1200, "jpg"))),
            "og_image_alt": html.escape("Sri Yoga Hanuman Temple in Surrey, BC" if meta.get("og", "card") == "card" else PHOTOS[meta["og"]][3]),
            "robots_meta": "" if INDEXABLE and path != not_found else ROBOTS_NOINDEX,
            "script_fonts": html.escape(SCRIPT_FONTS),
            "page_css": "".join(f'<link rel="stylesheet" href="{root}assets/css/{n}.css">\n' for n in meta.get("css", "").split()),
            "page_js": "".join(f'<script src="{root}assets/js/{n}.js" defer></script>\n' for n in meta.get("js", "").split()),
        }
        # on a narrow phone an address may break before the @, never in the middle of a word
        for key in ("etransfer_temple", "etransfer_expansion"):
            ctx[key + "_soft"] = html.escape(SITE[key]).replace("@", "<wbr>@")
        for key in ("sevas", "events", "about", "gallery", "donate", "visit"):
            ctx["cur_" + key] = nav_current(ctx, key)
        ctx["reviews"] = reviews_html()
        ctx["content"] = render(body, ctx)
        # the questions are read from the finished page, so they always match what visitors see
        ctx["jsonld"] = graph + (faq_ld(ctx["content"]) if slug in FAQ_PAGES else "")
        target = DIST / "404.html" if path == not_found else DIST / slug / "index.html"
        pages[target] = render(layout, ctx)
    return pages


def build():
    check_search_switch()
    pages = render_pages()
    make_photos()
    # written in place (no wipe) so a page being viewed never disappears mid-build
    DIST.mkdir(exist_ok=True)
    shutil.copytree(HERE / "assets", DIST / "assets", dirs_exist_ok=True)
    # anything left in dist/assets from an earlier build that is no longer in assets/
    for old in sorted((DIST / "assets").rglob("*"), reverse=True):
        if not (HERE / "assets" / old.relative_to(DIST / "assets")).exists():
            old.rmdir() if old.is_dir() else old.unlink()
    for target, out in pages.items():
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(out, encoding="utf-8")
        print("built", os.path.relpath(target, HERE))
    write_search_files(pages)
    write_old_site_files()
    left =[p for p in DIST.rglob("*.html") if "{{" in p.read_text(encoding="utf-8")]
    if left:
        sys.exit("build: unreplaced {{...}} in " + ", ".join(os.path.relpath(p, HERE) for p in left))


if __name__ == "__main__":
    build()
