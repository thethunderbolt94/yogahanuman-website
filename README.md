# Sri Yoga Hanuman Temple website

The website of Sri Yoga Hanuman Temple & Cultural Society in Surrey, BC: https://www.yogahanuman.org/

Every change to the `main` branch is built, tested and published by itself (Actions > Publish). A failing test stops the
publish, so the site stays as it was.

- Pages: `src/pages/`. Shared pieces (header, give card, expansion phases): `src/partials/`.
- Styles, scripts and photos: `assets/`.
- Facts used on many pages (phone, email, giving addresses, links): the `SITE` list at the top of `build.py`.
- Events are not edited here: the temple's Google Form fills them in.
- `src/old-site/` and `OLD_PAGES` in `build.py` keep the previous website's addresses working.

To see it on a computer: `python3 build.py`, then `python3 -m http.server` and open `http://localhost:8000/dist/`.
To run the tests: `node --test`.

Designed and developed by [Thrive Labs](https://thrivelabs.ca).
