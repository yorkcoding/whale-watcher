# Whale Watcher

A field guide to the whales of San Luis Obispo County, California, made for an iPad's home screen.

- **This Week** shows the whale to look for now and where to stand to see it.
- **Map** is a hand-drawn living map of real sightings, month by month.
- **Whales** has a page for each of six species: gray, humpback, blue, fin, minke and orca.

It is plain HTML, CSS and JavaScript in `/docs`, with no build step, accounts, analytics or outside requests. After the first full visit it works offline.

## Put it on an iPad

Open the site in Safari, tap Share, then **Add to Home Screen**. Open it once from the new icon while online so it can save its offline copy.

## Preview on a computer

Needs Node 20 or later.

```
cd tests
npm install
npx playwright install webkit     # only needed for the tests
npm run serve
```

Then open <http://localhost:8123/whale-watcher/>. Add a date to try another day: `?date=2027-08-15#/week`.

Run the tests with `npm test`, or just some of them with `node run.mjs map offline`. Pictures of every screen go to `tests/screenshots`.

## Refresh the sightings

Needs Python 3.11 or later.

```
python -m venv .venv
.venv/Scripts/python -m pip install -r scripts/requirements.txt     # .venv/bin/python on a Mac
.venv/Scripts/python scripts/build_data.py --refresh
```

This downloads the latest records from GBIF, cleans them and prints a table showing how many records each step removed. The steps are explained at the top of the script. If the numbers look right, publish an update as described below.

Other scripts are only needed if you change what they make:

| Script | Makes |
| --- | --- |
| `build_coast.py` | the shoreline and town positions |
| `build_relief.py` | the shaded hills |
| `build_photos.py` | the photos and their credits |
| `build_icons.py` | the app icons, from `docs/icons/icon.svg` |

These files are edited by hand:

| File | Holds |
| --- | --- |
| `docs/data/seasons.json` | the rating for each whale in each month, with sources |
| `docs/data/week.json` | the words for each half of each month, and the viewing spots |
| `docs/data/whales.json` | the facts on each whale page, with sources |

If a new rating changes which whale leads a month, change that month's words in `week.json` too. The tests check this.

## Publish an update

1. Make your changes in `/docs`.
2. Run `python scripts/bump_version.py`. This raises the version number in `docs/sw.js` and lists every file for offline use. Don't skip it, or saved copies will stay old.
3. Run the tests, then commit and push to `main`.

GitHub Pages serves the `/docs` folder of `main` (Settings, Pages, "Deploy from a branch"). The update appears the next time the app is opened online.

## Sources

- Sightings: [GBIF](https://www.gbif.org), from many contributors. Each sighting links to its own record. Many are shared for non-commercial use only, so keep this app non-commercial.
- Shoreline: US Census Bureau cartographic boundary file, 1:500,000 (public domain). Town positions: USGS Geographic Names Information System.
- Hills: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), using USGS 3DEP, SRTM and GMTED2010 data and NOAA ETOPO1.
- Photos: credited in the app and in `docs/data/credits.json`, each under its own license.
- Fonts: Libre Caslon and Atkinson Hyperlegible Next, SIL Open Font License (in `docs/fonts`).

The app's About page lists every dataset, photo and fact source in full. Dots show where people reported whales, not everywhere whales were, and the shades of blue in the sea are not real depths.
