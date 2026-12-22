"""Collect worldwide whale records from GBIF, by month, for the Global map.

    python scripts/build_global.py             # uses saved downloads in /raw/global
    python scripts/build_global.py --refresh   # downloads everything again

No individual records are downloaded. GBIF's ad hoc map tiles return record counts
for a grid of cells and accept a month filter, so eight small tiles cover the world for
one species and one month. The app only reads the finished file, docs/data/global.json.

Four things learned from the first tiles (checked 2026-12-21):
  - the vector tile has one layer, "occurrence". Each feature is a cell whose property
    "total" is its number of records. Coordinates run from 0 to 4096 across the tile,
    which spans 180 degrees at zoom 0 and 90 at zoom 1, with y counted down from the north pole.
  - hexagon cells (bin=hex) count many records twice: humpback in July came to 137,160
    against a true 67,571. Square cells (bin=square) match the search count exactly,
    so squares are used here.
  - at zoom 0 the totals are right but records are lumped together first, so many land
    in the wrong cell. At zoom 1 cells agree with exact counts from the search API,
    which this script checks for the busiest cells of every species.
  - occurrenceStatus and hasGeospatialIssue filters are honored by the tiles.

Every species is compared with an ordinary GBIF count using the same filters, and the
comparison is printed and saved inside the file.
"""
import argparse
import datetime
import hashlib
import json
import struct
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor

import requests
import shapefile
from shapely import clip_by_rect
from shapely.geometry import box, shape
from shapely.ops import nearest_points
from shapely.strtree import STRtree

import geo

SPECIES = {
    "gray": "Eschrichtius robustus", "humpback": "Megaptera novaeangliae", "blue": "Balaenoptera musculus",
    "fin": "Balaenoptera physalus", "minke": "Balaenoptera acutorostrata", "orca": "Orcinus orca",
    "sperm": "Physeter macrocephalus", "sei": "Balaenoptera borealis", "brydes": "Balaenoptera edeni",
    "bowhead": "Balaena mysticetus", "north-atlantic-right": "Eubalaena glacialis",
    "southern-right": "Eubalaena australis", "beluga": "Delphinapterus leucas", "narwhal": "Monodon monoceros",
}
API = "https://api.gbif.org"
FILTERS = {"basisOfRecord": "HUMAN_OBSERVATION", "occurrenceStatus": "PRESENT", "hasGeospatialIssue": "false"}
ZOOM = 1                             # 4 x 2 tiles of 90 degrees
SQUARE = 128                         # tile units, 4096 to a tile
PER_TILE = 4096 // SQUARE
CELL = 180 / 2 ** ZOOM / PER_TILE    # 2.8125 degrees
COLS, ROWS = round(360 / CELL), round(180 / CELL)
CACHE = geo.RAW / "global"
NE = "https://naciscdn.org/naturalearth/{scale}/{theme}/{name}.zip"
gate = threading.Semaphore(3)


# ---------- polite, cached downloads
def get(url, params=None, kind="json", refresh=False):
    request = requests.Request("GET", url, params=params).prepare().url
    path = CACHE / f"{hashlib.sha1(request.encode()).hexdigest()[:20]}.{kind}"
    if path.exists() and not refresh:
        body = path.read_bytes()
    else:
        for attempt in range(7):
            try:
                with gate:
                    reply = requests.get(request, headers={"User-Agent": geo.USER_AGENT}, timeout=90)
                    time.sleep(0.25)
                # A tile with no records at all is answered with 204, or with this 400.
                empty = reply.status_code == 204 or (reply.status_code == 400 and "missing the expected layer" in reply.text)
                if reply.status_code == 200 or empty:
                    break
                wait = int(reply.headers.get("Retry-After") or 0)
            except requests.RequestException:
                wait = 0
            time.sleep(max(wait, 3 * 2 ** attempt))
        else:
            raise RuntimeError(f"GBIF did not answer: {request}")
        body = reply.content if reply.status_code == 200 else b""
        path.write_bytes(body)
    return json.loads(body) if kind == "json" else body


def natural_earth(name, scale="10m", theme="physical"):
    """A Natural Earth layer (public domain) as (geometry, attributes) pairs."""
    path = geo.RAW / "naturalearth" / f"{name}.zip"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        reply = requests.get(NE.format(scale=scale, theme=theme, name=name), headers={"User-Agent": geo.USER_AGENT}, timeout=180)
        reply.raise_for_status()
        path.write_bytes(reply.content)
    with zipfile.ZipFile(path) as z:
        parts = {e: z.open(f"{name}.{e}") for e in ("shp", "shx", "dbf")}
        for rec in shapefile.Reader(**parts, encoding="utf-8").iterShapeRecords():
            geom = shape(rec.shape.__geo_interface__)
            yield (geom if geom.is_valid else geom.buffer(0)), rec.record.as_dict()


# ---------- the vector tile format, as far as it is needed here
def varint(b, i):
    shift = value = 0
    while True:
        byte = b[i]
        i += 1
        value |= (byte & 127) << shift
        shift += 7
        if byte < 128:
            return value, i


def fields(b):
    i = 0
    while i < len(b):
        key, i = varint(b, i)
        number, wire = key >> 3, key & 7
        if wire == 0:
            value, i = varint(b, i)
        elif wire == 2:
            size, i = varint(b, i)
            value, i = b[i:i + size], i + size
        else:
            size = {1: 8, 5: 4}[wire]
            value, i = b[i:i + size], i + size
        yield number, value


def numbers(b):
    i, out = 0, []
    while i < len(b):
        value, i = varint(b, i)
        out.append(value)
    return out


def scalar(b):
    for number, value in fields(b):
        if number == 1:
            return value.decode()
        if number in (2, 3):
            return struct.unpack("<f" if number == 2 else "<d", value)[0]
        return (value >> 1) ^ -(value & 1) if number == 6 else value


def squares(tile):
    """Yield (column, row, records) for each square cell in a tile."""
    for number, layer in fields(tile):
        if number != 3:
            continue
        name, extent, keys, values, features = None, 4096, [], [], []
        for n, v in fields(layer):
            if n == 1:
                name = v.decode()
            elif n == 2:
                features.append(v)
            elif n == 3:
                keys.append(v.decode())
            elif n == 4:
                values.append(scalar(v))
            elif n == 5:
                extent = v
        if name != "occurrence" or extent != 4096:
            raise RuntimeError(f"Unexpected tile layer {name}, extent {extent}")
        for feature in features:
            tags, shape_codes = [], []
            for n, v in fields(feature):
                if n == 2:
                    tags = numbers(v)
                elif n == 4:
                    shape_codes = numbers(v)
            props = {keys[tags[i]]: values[tags[i + 1]] for i in range(0, len(tags), 2)}
            x = y = i = 0
            xs, ys = [], []
            while i < len(shape_codes):
                command, repeat = shape_codes[i] & 7, shape_codes[i] >> 3
                i += 1
                if command in (1, 2):
                    for _ in range(repeat):
                        x += (shape_codes[i] >> 1) ^ -(shape_codes[i] & 1)
                        y += (shape_codes[i + 1] >> 1) ^ -(shape_codes[i + 1] & 1)
                        i += 2
                        xs.append(x)
                        ys.append(y)
            if min(xs) % SQUARE or max(xs) - min(xs) != SQUARE:
                raise RuntimeError(f"Cell does not fit the grid: {min(xs)}..{max(xs)}")
            if 0 <= min(xs) < 4096 and 0 <= min(ys) < 4096:
                yield min(xs) // SQUARE, min(ys) // SQUARE, int(props["total"])


def tiles_for(key, month, refresh, only=None):
    """{tile: {cell number: records}} for one species, in one month or (month None) all year."""
    found = {}
    for tile in only or [(x, y) for x in range(2 * 2 ** ZOOM) for y in range(2 ** ZOOM)]:
        x, y = tile
        params = {"srs": "EPSG:4326", "taxonKey": key, **FILTERS, "bin": "square", "squareSize": SQUARE}
        if month:
            params["month"] = month
        for col, row, n in squares(get(f"{API}/v2/map/occurrence/adhoc/{ZOOM}/{x}/{y}.mvt", params, "mvt", refresh)):
            cell = (y * PER_TILE + row) * COLS + x * PER_TILE + col
            cells = found.setdefault(tile, {})
            cells[cell] = cells.get(cell, 0) + n
    return found


def merged(tiles):
    return {cell: n for cells in tiles.values() for cell, n in cells.items()}


# ---------- which cells are sea, and what to call them
def cell_box(cell):
    row, col = divmod(cell, COLS)
    west, north = -180 + col * CELL, 90 - row * CELL
    return box(west, north - CELL, west + CELL, north)


class Places:
    # Where a state or province says more than a country would.
    BY_STATE = {"United States of America", "Canada", "Australia"}

    def __init__(self):
        self.land = [g for g, _ in natural_earth("ne_10m_land")]
        self.land_tree = STRtree(self.land)
        self.seas = []
        for g, a in natural_earth("ne_10m_geography_marine_polys"):
            low = {k.lower(): v for k, v in a.items()}
            name = " ".join((low.get("name_en") or low["name"]).replace("\0", "").split())
            self.seas.append((g, name.title() if name.isupper() else name))
        self.sea_tree = STRtree([g for g, _ in self.seas])
        self.coasts = []
        for g, a in natural_earth("ne_10m_admin_0_countries", theme="cultural"):
            if a["ADMIN"] not in self.BY_STATE:
                self.coasts.append((g.simplify(0.02), a["NAME_EN"].replace("\0", "")))
        for g, a in natural_earth("ne_10m_admin_1_states_provinces", theme="cultural"):
            if a["admin"] in self.BY_STATE and a["name_en"]:
                self.coasts.append((g.simplify(0.02), a["name_en"].replace("\0", "")))
        self.coast_tree = STRtree([g for g, _ in self.coasts])

    def water(self, cell):
        """The part of a cell that is sea; empty if the cell is entirely on land."""
        area = cell_box(cell)
        for i in self.land_tree.query(area):
            # Cutting out the cell first keeps this quick, as some coastlines have 100,000 points.
            area = area.difference(clip_by_rect(self.land[i], *cell_box(cell).bounds).buffer(0))
            if area.is_empty:
                break
        return area

    def name(self, cell, water):
        middle = water.representative_point()
        best = None
        for i in self.sea_tree.query(water):
            sea, title = self.seas[i]
            share = clip_by_rect(sea, *water.bounds).buffer(0).intersection(water).area / water.area
            # Prefer the most local name that covers a good part of the cell.
            if share > 0.35 and (best is None or sea.area < best[0]):
                best = (sea.area, title)
        sea_name = best[1] if best else None
        i = self.coast_tree.nearest(middle)
        coast, near = self.coasts[i]
        a, b = nearest_points(coast, middle)
        away = geo.metres_between(a.y, a.x, b.y, b.x) / 1000
        if not sea_name:
            return f"Coast of {near}"
        if away < 400 and near.lower() not in sea_name.lower():
            return f"{sea_name}, near {near}"
        return sea_name


# ---------- counts to compare with, licenses and datasets
def search(key, refresh, **extra):
    return get(f"{API}/v1/occurrence/search", {"taxonKey": key, **FILTERS, "limit": 0, **extra}, refresh=refresh)


def in_box(key, cell, refresh):
    """Exact number of records in one cell, from the search API."""
    west, south, east, north = cell_box(cell).bounds
    return search(key, refresh, decimalLatitude=f"{south},{north}", decimalLongitude=f"{west},{east}")["count"]


def facet(reply):
    return {c["name"]: c["count"] for f in reply["facets"] for c in f["counts"]}


def main():
    ask = argparse.ArgumentParser()
    ask.add_argument("--refresh", action="store_true", help="download again instead of using saved replies")
    refresh = ask.parse_args().refresh
    CACHE.mkdir(parents=True, exist_ok=True)
    places = Places()
    water, names, out, report, datasets, licences = {}, {}, {}, {}, {}, {}

    for name, latin in SPECIES.items():
        match = get(f"{API}/v1/species/match", {"name": latin, "rank": "SPECIES", "strict": "true"}, refresh=refresh)
        if match.get("matchType") != "EXACT" or match["canonicalName"] != latin or match["status"] != "ACCEPTED":
            raise RuntimeError(f"No exact GBIF match for {latin}: {match}")
        key = match["usageKey"]
        with ThreadPoolExecutor(3) as pool:
            tiles = tiles_for(key, None, refresh)
            year = merged(tiles)
            # Only tiles with records in the year can have any in a month.
            months = list(pool.map(lambda m: merged(tiles_for(key, m, refresh, sorted(tiles))), range(1, 13)))

        everything = search(key, refresh)["count"]
        placed = search(key, refresh, hasCoordinate="true", facet="month", facetLimit=12)
        by_month = facet(placed)
        for m in range(12):
            tile, count = sum(months[m].values()), by_month.get(str(m + 1), 0)
            if abs(tile - count) > max(5, 0.01 * count):
                print(f"  ! {name} month {m + 1}: tiles {tile:,}, search {count:,}")

        # The totals can agree while records sit in the wrong cell, so count the busiest cells exactly too.
        busiest = sorted(year, key=lambda c: -year[c])[:12]
        with ThreadPoolExecutor(3) as pool:
            exact = list(pool.map(lambda c: in_box(key, c, refresh), busiest))
        worst = max(abs(year[c] - n) / max(n, 1) for c, n in zip(busiest, exact))
        if worst > 0.02:
            print(f"  ! {name}: busiest cells {[(c, year[c], n) for c, n in zip(busiest, exact)]}")

        for cell in year:
            if cell not in water:
                water[cell] = places.water(cell)
        ashore = sorted(c for c in year if water[c].is_empty)
        kept = sorted(c for c in year if not water[c].is_empty)
        for c in kept:
            if c not in names:
                names[c] = places.name(c, water[c])
        out[name] = {"cells": kept, "year": [year[c] for c in kept],
                     "months": [[months[m].get(c, 0) for c in kept] for m in range(12)]}
        for licence, n in facet(search(key, refresh, hasCoordinate="true", facet="license")).items():
            licences[licence] = licences.get(licence, 0) + n
        for d, n in facet(search(key, refresh, hasCoordinate="true", facet="datasetKey", facetLimit=500)).items():
            datasets[d] = datasets.get(d, 0) + n
        report[name] = {
            "taxonKey": key, "records": everything, "with_position": placed["count"], "from_tiles": sum(year.values()),
            "on_land": sum(year[c] for c in ashore), "cells_on_land": len(ashore),
            "shown": sum(year[c] for c in kept), "cells": len(kept),
            "no_month": sum(year[c] for c in kept) - sum(map(sum, out[name]["months"])),
        }
        r = report[name]
        print(f"{name:<21}{key:>9} records {r['records']:>9,}  with position {r['with_position']:>9,}  tiles {r['from_tiles']:>9,} "
              f"({r['from_tiles'] - r['with_position']:+,})  on land {r['on_land']:>5,}  shown {r['shown']:>9,} in {r['cells']} cells  no month {r['no_month']:,}  busiest cells within {worst:.1%}", flush=True)

    # Name every contributing dataset, so each can be credited in About.
    def about(key):
        d = get(f"{API}/v1/dataset/{key}", refresh=refresh)
        return {"key": key, "title": " ".join(d["title"].split()), "records": datasets[key], "license": d.get("license", "").split("/licenses/")[-1].split("/legalcode")[0]}
    with ThreadPoolExecutor(3) as pool:
        listing = sorted(pool.map(about, datasets), key=lambda d: -d["records"])
    print("Licenses:", licences)

    today = datetime.date.today().isoformat()
    areas = sorted(set(names.values()))
    data = {
        "built": today, "cell": CELL, "columns": COLS,
        "note": "Cell number = row * columns + column, from 180 W and 90 N. Counts are GBIF records, not whales.",
        "filters": FILTERS, "report": report, "licenses": licences, "areas": areas,
        "names": {str(c): areas.index(n) for c, n in sorted(names.items())}, "species": out,
    }
    path = geo.DATA / "global.json"
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    listed = {"built": today, "citation": f"GBIF.org ({datetime.date.today():%d %B %Y}) GBIF occurrence search and maps.", "datasets": listing}
    (geo.DATA / "global-datasets.json").write_text(json.dumps(listed, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(f"global.json {path.stat().st_size / 1024:.0f} KB, {len(names)} different cells, {len(areas)} area names, {len(listing)} datasets")


if __name__ == "__main__":
    main()
