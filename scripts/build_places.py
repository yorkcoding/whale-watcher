"""Make the city list for Personal Tracking.

    python scripts/build_places.py

World cities are Natural Earth populated places (public domain). The coastal towns of
San Luis Obispo County come from the U.S. Geological Survey's Geographic Names
Information System (public domain) and are listed first in the app.
"""
import collections
import io
import json
import zipfile

import geo
from build_global import natural_earth

TOWNS = ["San Simeon", "Cambria", "Cayucos", "Morro Bay", "Los Osos", "Avila Beach", "Shell Beach", "Pismo Beach", "Grover Beach", "Oceano"]
STATES = {"United States of America", "Canada", "Australia"}


def towns():
    found = {}
    with zipfile.ZipFile(geo.RAW / "census" / "gnis_ca.zip") as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".txt"))
        lines = io.TextIOWrapper(z.open(name), encoding="utf-8-sig")
        head = next(lines).rstrip("\r\n").split("|")
        col = {h: i for i, h in enumerate(head)}
        for line in lines:
            row = line.rstrip("\r\n").split("|")
            if row[col["feature_class"]] == "Populated Place" and row[col["county_name"]] == "San Luis Obispo" and row[col["feature_name"]] in TOWNS:
                found[row[col["feature_name"]]] = [round(float(row[col["prim_lat_dec"]]), 4), round(float(row[col["prim_long_dec"]]), 4)]
    missing = set(TOWNS) - set(found)
    if missing:
        raise SystemExit(f"Not in the names file: {missing}")
    return [[t, "California, United States", *found[t]] for t in TOWNS]


def cities():
    rows = []
    for point, a in natural_earth("ne_10m_populated_places", "10m", "cultural"):
        country = {"United States of America": "United States"}.get(a["ADM0NAME"], a["ADM0NAME"])
        rows.append((a["NAME"].strip(), (a["ADM1NAME"] or "").strip(), country.strip(), a["ADM0NAME"], a["POP_MAX"], point.y, point.x))
    twins = collections.Counter((r[0], r[2]) for r in rows)
    rows.sort(key=lambda r: -r[4])
    out = []
    for name, state, country, raw, _, lat, lon in rows:
        where = f"{state}, {country}" if state and state != name and (raw in STATES or twins[name, country] > 1) else country
        out.append([name, where, round(lat, 3), round(lon, 3)])
    return out


def main():
    data = {"about": "Name, state or country, latitude, longitude. Cities are Natural Earth populated places (public domain), largest first.",
            "towns": towns(), "cities": cities()}
    path = geo.DATA / "places.json"
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(data['towns'])} towns, {len(data['cities']):,} cities, {path.stat().st_size // 1000} KB")
    print(data["towns"], data["cities"][:3], [c for c in data["cities"] if c[0] in ("Portland", "Santa Barbara", "San Luis Obispo")])


if __name__ == "__main__":
    main()
