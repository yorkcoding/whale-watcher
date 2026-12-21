"""Build the sightings data for the site from GBIF.

    python scripts/build_data.py            use cached GBIF replies if present
    python scripts/build_data.py --refresh  download everything again

Writes sightings.json, monthly.json, sources.json and report.json to docs/data.
"""
import argparse
import collections
import datetime as dt
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor

import requests
from shapely.geometry import Point
from shapely.prepared import prep

import geo

API = "https://api.gbif.org/v1"
CACHE = geo.RAW / "gbif"
PAGE = 300

# key, common name, scientific name, raw total seen on 2026-12-21
SPECIES = [
    ("gray", "Gray whale", "Eschrichtius robustus", 298),
    ("humpback", "Humpback whale", "Megaptera novaeangliae", 1950),
    ("blue", "Blue whale", "Balaenoptera musculus", 257),
    ("fin", "Fin whale", "Balaenoptera physalus", 97),
    ("minke", "Minke whale", "Balaenoptera acutorostrata", 19),
    ("orca", "Orca", "Orcinus orca", 30),
]

MERGE_METRES = 1000
INLAND_METRES = 1000
MAX_UNCERTAINTY = 10_000

# GBIF's API reports presence as DETECTED; older replies said PRESENT. Its own
# filter treats the two as the same thing.
PRESENT = {"PRESENT", "DETECTED"}

# Datasets whose rows are labelled HUMAN_OBSERVATION but are not live sightings.
MUSEUM = "821cc27a-e3bb-4bc5-ac34-89ada245069d"   # Smithsonian specimen catalogue: whales found on beaches
TAG_GRID = "50914b57-6c66-4432-91c7-edbc7a296a9f"  # satellite-tag tracks summarised on a one-degree grid

# Only fields about this encounter are searched. organismRemarks is a whale's
# life story and may mention a death or entanglement from another day.
DEAD_FIELDS = ("occurrenceRemarks", "identificationRemarks", "preparations", "habitat",
               "locality", "verbatimLocality", "fieldNotes", "lifeStage")
DEAD_WORDS = re.compile(
    r"\b(dead|deceased|carcass|corpse|stranded|stranding|beached|necrops\w*|decompos\w*|rotting|"
    r"washed (up|ashore|in)|skeleton|skull|cranium|vertebra\w*|bones?|remains of)\b", re.I)

SHORT_SOURCES = [
    (re.compile(r"^Happywhale"), "Happywhale"),
    (re.compile(r"^iNaturalist"), "iNaturalist"),
    (re.compile(r"^Observation\.org"), "Observation.org"),
    (re.compile(r"naturgucker", re.I), "naturgucker"),
    (re.compile(r"^SWFSC"), "NOAA ship survey"),
    (re.compile(r"^CalCOFI"), "CalCOFI ship survey"),
    (re.compile(r"^MMS"), "Aerial survey (MMS)"),
    (re.compile(r"^Cascadia"), "Cascadia Research"),
    (re.compile(r"^PIROP"), "PIROP ship survey"),
    (re.compile(r"^Lamont"), "Research cruise (Lamont-Doherty)"),
]


# ---------------------------------------------------------------- download

def get_json(url, params=None):
    """GET with polite retries."""
    for attempt in range(6):
        try:
            reply = requests.get(url, params=params, timeout=60,
                                 headers={"User-Agent": geo.USER_AGENT})
            if reply.status_code == 200:
                return reply.json()
            if reply.status_code not in (429, 500, 502, 503, 504):
                reply.raise_for_status()
            wait = float(reply.headers.get("Retry-After") or 2 ** attempt)
        except (requests.ConnectionError, requests.Timeout):
            wait = 2 ** attempt
        time.sleep(min(wait, 60))
    raise RuntimeError(f"No reply from {url}")


def fetch_species(key, name, refresh):
    """All raw records for one species, paging until GBIF says it is done."""
    records, offset = [], 0
    while True:
        path = CACHE / f"{key}-{offset:05d}.json"
        if path.exists() and not refresh:
            page = json.loads(path.read_text(encoding="utf-8"))
        else:
            page = get_json(f"{API}/occurrence/search", {
                "scientificName": name,
                "decimalLatitude": f"{geo.LAT_MIN},{geo.LAT_MAX:g}",
                "decimalLongitude": f"{geo.LON_MIN:g},{geo.LON_MAX}",
                "limit": PAGE, "offset": offset,
            })
            path.write_text(json.dumps(page), encoding="utf-8")
            time.sleep(0.3)
        records += page["results"]
        if page["endOfRecords"]:
            return records
        offset += PAGE


# ---------------------------------------------------------------- cleaning

def is_dead(rec):
    if str(rec.get("vitality", "")).lower() == "dead":
        return True
    if '"bone"' in str(rec.get("dynamicProperties", "")):
        return True
    return any(DEAD_WORDS.search(str(rec.get(f, ""))) for f in DEAD_FIELDS)


def parse_date(text):
    """Return (year, month, day) as written; day None if only a month is known.

    Returns None when there is no reliable month. No time zone is applied.
    """
    def one(part):
        m = re.match(r"^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:T.*)?$", part.strip())
        if not m:
            return None
        y, mo, d = (int(g) if g else None for g in m.groups())
        try:
            dt.date(y, mo or 1, d or 1)
        except ValueError:
            return None
        return y, mo, d

    if not text:
        return None
    parts = text.split("/")
    first = one(parts[0])
    if not first or not first[1]:
        return None
    if len(parts) == 1:
        return first
    # The end of a range may be shortened, as in 2004-05-01/03.
    end = parts[1]
    if re.match(r"^\d{2}(-\d{2})?(T.*)?$", end):
        keep = parts[0].split("T")[0].split("-")
        tail = end.split("T")[0].split("-")
        end = "-".join(keep[: len(keep) - len(tail)] + tail)
    last = one(end)
    if not last or last[:2] != first[:2]:
        return None                       # spans months, so no reliable month
    return first if last == first else (first[0], first[1], None)


def merge(records):
    """Same species, same date, within 1 km becomes one sighting.

    The most precisely placed record anchors each sighting, so every kept
    sighting on a day is more than 1 km from the others.
    """
    def precision(r):
        u = r.get("coordinateUncertaintyInMeters")
        return (u if u is not None else MAX_UNCERTAINTY, r["key"])

    out, by_date = [], collections.defaultdict(list)
    for r in records:
        if r["_date"][2] is None:
            out.append([r])               # month only: counted, never merged
        else:
            by_date[r["_date"]].append(r)
    for date in sorted(by_date):
        groups = []
        for r in sorted(by_date[date], key=precision):
            near = [(geo.metres_between(r["decimalLatitude"], r["decimalLongitude"],
                                        g[0]["decimalLatitude"], g[0]["decimalLongitude"]), i)
                    for i, g in enumerate(groups)]
            best = min(near, default=None)
            if best and best[0] <= MERGE_METRES:
                groups[best[1]].append(r)
            else:
                groups.append([r])
        out += groups
    return out


def decimals(value):
    text = repr(float(value)).rstrip("0")
    return len(text.split(".")[1]) if "." in text else 0


# ---------------------------------------------------------------- output

def short_source(title):
    for pattern, name in SHORT_SOURCES:
        if pattern.search(title):
            return name
    return title


def short_license(url):
    m = re.search(r"licenses/([a-z-]+)/([\d.]+)", url or "")
    if m:
        return f"CC {m[1].upper()} {m[2]}"
    return "CC0 1.0" if "zero" in (url or "") else (url or "Not stated")


def fetch_dataset(key, refresh):
    path = CACHE / f"dataset-{key}.json"
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    data = get_json(f"{API}/dataset/{key}")
    path.write_text(json.dumps(data), encoding="utf-8")
    return data


def tidy_citation(text):
    """GBIF repeats 'accessed via GBIF.org on ...'; keep only the last one."""
    phrase = re.compile(r"\s*accessed via GBIF\.org on \d{4}-\d{2}-\d{2}\.?")
    found = phrase.findall(text)
    return (phrase.sub("", text).strip() + " " + found[-1].strip()) if found else text.strip()


def write(name, data, **kw):
    path = geo.DATA / name
    path.write_text(json.dumps(data, ensure_ascii=False, **kw) + "\n", encoding="utf-8", newline="\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--refresh", action="store_true", help="ignore cached GBIF replies")
    refresh = ap.parse_args().refresh
    CACHE.mkdir(parents=True, exist_ok=True)
    geo.DATA.mkdir(parents=True, exist_ok=True)

    with ThreadPoolExecutor(3) as pool:
        raw = dict(zip([s[0] for s in SPECIES],
                       pool.map(lambda s: fetch_species(s[0], s[2], refresh), SPECIES)))

    land = geo.to_metres(geo.crop(geo.california(), -123, 33.5, -119, 37))
    land_test, shore = prep(land), land.boundary

    def inland_metres(lat, lon):
        p = geo.to_metres(Point(lon, lat))
        return shore.distance(p) if land_test.contains(p) else 0.0

    # How many different days each exact position was used on, over every record.
    days_at = collections.defaultdict(set)
    for recs in raw.values():
        for r in recs:
            days_at[(r["decimalLatitude"], r["decimalLongitude"])].add(str(r.get("eventDate", ""))[:10])

    report, sightings, monthly, used = [], [], {}, collections.Counter()
    for key, common, sci, expected in SPECIES:
        recs = raw[key]
        row = {"species": key, "name": common, "raw": len(recs), "expected_raw": expected}
        if abs(len(recs) - expected) > 0.15 * expected:
            print(f"WARNING: {common} total {len(recs)} differs from {expected} by more than 15%. Check the query.")

        recs = [r for r in recs if r.get("basisOfRecord") == "HUMAN_OBSERVATION"
                and r.get("occurrenceStatus") in PRESENT]
        row["human_observation"] = len(recs)
        recs = [r for r in recs if not is_dead(r) and r["datasetKey"] != MUSEUM]
        row["alive"] = len(recs)
        recs = [r for r in recs if r["datasetKey"] != TAG_GRID]
        row["not_tag_summary"] = len(recs)

        for r in recs:
            r["_date"] = parse_date(r.get("eventDate"))
        recs = [r for r in recs if r["_date"]]
        row["dated"] = len(recs)
        row["month_only"] = sum(r["_date"][2] is None for r in recs)

        groups = merge(recs)
        row["sightings"] = len(groups)

        counts = {"sightings": [0] * 12, "mapped": [0] * 12}
        vague = inland = 0
        for g in groups:
            r = g[0]
            y, m, d = r["_date"]
            counts["sightings"][m - 1] += 1
            used.update(x["datasetKey"] for x in g)
            lat, lon = r["decimalLatitude"], r["decimalLongitude"]
            unc = r.get("coordinateUncertaintyInMeters")
            if unc is not None and unc > MAX_UNCERTAINTY:
                vague += 1
                continue
            if inland_metres(lat, lon) > INLAND_METRES:
                inland += 1
                continue
            counts["mapped"][m - 1] += 1
            approx = (len(days_at[(lat, lon)]) > 1
                      or max(decimals(lat), decimals(lon)) <= 1
                      or (unc or 0) > MERGE_METRES)
            sightings.append({
                "id": r["key"], "species": key,
                "date": f"{y}-{m:02d}" + (f"-{d:02d}" if d else ""),
                "lat": round(lat, 5), "lon": round(lon, 5), "approx": approx,
                "dataset": r["datasetKey"], "records": len(g),
                "url": f"https://www.gbif.org/occurrence/{r['key']}",
                "license": short_license(r.get("license")),
            })
        row["left_off_vague"], row["left_off_inland"] = vague, inland
        row["mapped"] = sum(counts["mapped"])
        monthly[key] = counts
        report.append(row)

    with ThreadPoolExecutor(3) as pool:
        details = list(pool.map(lambda k: fetch_dataset(k, refresh), sorted(used)))
    sources = []
    for d in details:
        sources.append({
            "key": d["key"], "title": d["title"].strip(), "short": short_source(d["title"]),
            "citation": tidy_citation(d["citation"]["text"]),
            "license": short_license(d.get("license")),
            "url": f"https://www.gbif.org/dataset/{d['key']}", "records": used[d["key"]],
        })
    sources.sort(key=lambda s: -s["records"])
    names = {s["key"]: s["short"] for s in sources}
    for s in sightings:
        s["source"] = names[s.pop("dataset")]
    sightings.sort(key=lambda s: (s["date"], s["species"], s["id"]), reverse=True)

    newest = max(p.stat().st_mtime for p in CACHE.glob("*-*.json"))
    fetched = dt.datetime.fromtimestamp(newest).date()
    total = {k: sum(r[k] for r in report) for k in report[0] if k not in ("species", "name")}
    steps = [
        ["raw", "Raw GBIF records"],
        ["human_observation", "Human observation, present"],
        ["alive", "Not dead, stranded or a museum beach record"],
        ["not_tag_summary", "Not a satellite-tag grid summary"],
        ["dated", "Has a reliable month"],
        ["sightings", "Sightings after merging duplicates"],
        ["left_off_vague", "Left off map: position too vague"],
        ["left_off_inland", "Left off map: more than 1 km inland"],
        ["mapped", "Shown on the map"],
    ]
    area = {"south": geo.LAT_MIN, "north": geo.LAT_MAX, "west": geo.LON_MIN, "east": geo.LON_MAX}

    # One sighting per line keeps the file small and its changes readable.
    lines = ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in sightings)
    head = json.dumps({"built": fetched.isoformat(), "area": area})[:-1]
    (geo.DATA / "sightings.json").write_text(f'{head}, "sightings": [\n{lines}\n]}}\n',
                                             encoding="utf-8", newline="\n")
    write("monthly.json", {
        "built": fetched.isoformat(),
        "note": "January to December, all years combined. 'sightings' counts every merged sighting; "
                "'mapped' counts those placed well enough to draw.",
        "species": monthly}, indent=1)
    write("sources.json", {
        "built": fetched.isoformat(),
        "gbif": {
            "citation": f"GBIF.org ({fetched.day} {fetched:%B %Y}) GBIF occurrence search.",
            "url": "https://www.gbif.org/occurrence/search?" + "&".join(
                f"scientificName={s[2].replace(' ', '%20')}" for s in SPECIES)
                + "&decimalLatitude=34.5,36&decimalLongitude=-122,-120.4"},
        "shoreline": {
            "title": f"US Census Bureau, {geo.CENSUS_YEAR} cartographic boundary file, states, 1:500,000",
            "license": "Public domain", "url": geo.CENSUS_URL},
        "datasets": sources}, indent=1)
    write("report.json", {"built": fetched.isoformat(), "steps": steps, "species": report, "total": total}, indent=1)

    print(f"\nGBIF data fetched {fetched}\n")
    print(f"{'Step':<46}" + "".join(f"{r['species']:>10}" for r in report) + f"{'total':>10}")
    for k, label in steps:
        print(f"{label:<46}" + "".join(f"{r[k]:>10}" for r in report) + f"{total[k]:>10}")
    print("\nMapped sightings by month\n" + " " * 10 + "".join(f"{dt.date(2000, i, 1):%b}".rjust(6) for i in range(1, 13)))
    for k, c in monthly.items():
        print(f"{k:<10}" + "".join(f"{n:>6}" for n in c["mapped"]))
    print("\nAll merged sightings by month")
    for k, c in monthly.items():
        print(f"{k:<10}" + "".join(f"{n:>6}" for n in c["sightings"]))
    print(f"\nApproximate: {sum(s['approx'] for s in sightings)} of {len(sightings)} mapped")


if __name__ == "__main__":
    main()
