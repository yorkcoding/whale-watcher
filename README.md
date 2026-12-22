# Whale Watcher

A field guide to the whales of San Luis Obispo County, California, made for an iPad's home screen.

- **This Week** ranks six local species by how likely they are now, with a seven-day outlook for viewing conditions.
- **Coast Map** shows past local sightings, month by month.
- **Global** shows where 14 species have been recorded worldwide, and 30 whale watching destinations.
- **Whales** has viewing details and sourced facts for each of the 14 species.
- **Personal Tracking** keeps a private record of your own sightings on the device, with backup and restore.

It is plain HTML, CSS and JavaScript in `/docs`, with no build step, accounts or analytics. The only outside request is for the forecast, from Open-Meteo. After the first full visit everything else works offline, along with the last forecast.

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

Run the tests with `npm test`, or just some of them with `node run.mjs map offline`. Pictures of every screen go to `tests/screenshots`. The tests use a made-up forecast; `node run.mjs --live forecast` also checks the real one.

## Refresh the sightings

Needs Python 3.11 or later.

```
python -m venv .venv
.venv/Scripts/python -m pip install -r scripts/requirements.txt     # .venv/bin/python on a Mac
.venv/Scripts/python scripts/build_data.py --refresh
```

This downloads the latest records from GBIF, cleans them and prints a table showing how many records each step removed. The steps are explained at the top of the script. If the numbers look right, publish an update as described below.

## Refresh the global records

```
.venv/Scripts/python scripts/build_global.py --refresh
```

This reads GBIF map tiles (not individual records), one species and month at a time, and compares each total with a GBIF search. It goes slowly on purpose and keeps its downloads in `raw/`. Check the printed table before publishing.

## Other scripts

These are only needed if you change what they make:

| Script | Makes |
| --- | --- |
| `build_coast.py` | the shoreline and town positions |
| `build_relief.py` | the shaded hills |
| `build_photos.py` | the photos and their credits |
| `build_sideviews.py` | the side-view illustrations on This Week |
| `build_world.py` | the world map views (its projections are repeated in `docs/js/worldmap.js`) |
| `build_places.py` | the city list for Personal Tracking |
| `build_icons.py` | the app icons, from `docs/icons/icon.svg` |

These files are edited by hand:

| File | Holds |
| --- | --- |
| `docs/data/seasons.json` | the rating for each whale in each month, with sources |
| `docs/data/week.json` | what each local species is doing in each month, and what to look for |
| `docs/data/forecast.json` | the wind, wave, fog and rain limits behind the forecast ratings, and the three locations |
| `docs/data/whales.json` | viewing details and facts for each species, with sources |
| `docs/data/destinations.json` | the whale watching destinations, with months and sources |

## Saved sightings

Personal Tracking uses an IndexedDB database called `whale-watcher-sightings`, separate from the offline copy, so updates leave it alone. Never rename it. If the format of an entry has to change, raise `FORMAT` in `docs/js/store.js` and convert older entries in `upgradeEntry`. Backup files use the same format number.

## Publish an update

1. Make your changes in `/docs`.
2. Run `python scripts/bump_version.py`. This raises the version number in `docs/sw.js` and lists every file for offline use. Don't skip it, or saved copies will stay old.
3. Run the tests, then commit and push to `main`.

GitHub Pages serves the `/docs` folder of `main` (Settings, Pages, "Deploy from a branch"). The update appears the next time the app is opened online.

## Sources

- Sightings: [GBIF](https://www.gbif.org), from many contributors. Local sightings link to their own records, and the About page lists every dataset. Licenses are CC0, CC BY and CC BY-NC, so keep this app non-commercial.
- Forecast: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0, free for non-commercial use), which combines models from national weather services. They are named on the About page.
- World maps and cities: [Natural Earth](https://www.naturalearthdata.com/) (public domain).
- Side-view illustrations: Charles M. Scammon, 1874, from Biodiversity Heritage Library scans on Wikimedia Commons (public domain).
- Shoreline: US Census Bureau cartographic boundary file, 1:500,000 (public domain). Town positions: USGS Geographic Names Information System.
- Hills: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), using USGS 3DEP, SRTM and GMTED2010 data and NOAA ETOPO1.
- Photos: credited in the app and in `docs/data/credits.json`, each under its own license.
- Fonts: Libre Caslon and Atkinson Hyperlegible Next, SIL Open Font License (in `docs/fonts`).

The app's About page lists every dataset, photo and fact source in full. Both maps show where people recorded whales, not everywhere whales were. The forecast rates viewing conditions only and is not for boating safety. The shades of blue on the Coast Map are not real depths.
