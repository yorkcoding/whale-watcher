"""Build the map artwork data (docs/data/coast.json) from the Census shoreline.

Land is cropped with a margin around the sightings area so it fills any screen
shape. The offshore bands are decoration only: they are distances from shore,
not measured depths.
"""
import json
import zipfile

import requests
from shapely.geometry import MultiPolygon, Point, Polygon, box
from shapely.ops import linemerge, unary_union

import geo

VIEW = (-124.6, 33.4, -117.8, 37.1)          # west, south, east, north
SIMPLIFY_METRES = 90
BANDS_KM = [2.5, 6, 11, 18, 28, 42, 60, 85]

# USGS Geographic Names Information System, class "Populated Place".
GNIS_URL = ("https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/"
            "DomesticNames/DomesticNames_CA_Text.zip")
TOWNS = ["San Simeon", "Cambria", "Cayucos", "Morro Bay", "Avila Beach", "Pismo Beach"]


def rings(geom, places=4):
    polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    out = []
    for p in polys:
        if isinstance(p, Polygon) and not p.is_empty:
            for ring in (p.exterior, *p.interiors):
                out.append([[round(x, places), round(y, places)] for x, y in ring.coords[:-1]])
    return out


def towns():
    path = geo.RAW / "census" / "gnis_ca.zip"
    if not path.exists():
        path.write_bytes(requests.get(GNIS_URL, headers={"User-Agent": geo.USER_AGENT}, timeout=120).content)
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.endswith(".txt"))
        lines = z.read(name).decode("utf-8-sig").splitlines()
    col = {c: i for i, c in enumerate(lines[0].split("|"))}
    found = {}
    for line in lines[1:]:
        f = line.split("|")
        if (f[col["feature_class"]] == "Populated Place" and f[col["feature_name"]] in TOWNS
                and f[col["county_name"]] == "San Luis Obispo"):
            found[f[col["feature_name"]]] = (float(f[col["prim_lat_dec"]]), float(f[col["prim_long_dec"]]))
    missing = set(TOWNS) - set(found)
    if missing:
        raise RuntimeError(f"Towns not found in GNIS: {missing}")
    return found


def main():
    frame = geo.to_metres(box(*VIEW))
    land = geo.to_metres(geo.crop(geo.california(), *VIEW))
    # The frame stops short of Nevada, so its whole eastern side is California
    # and never gets drawn as sea.
    smooth = land.simplify(SIMPLIFY_METRES).buffer(0)
    parts = [p for p in getattr(smooth, "geoms", [smooth]) if p.area > 1.5e6]
    smooth = MultiPolygon(parts)
    shore = linemerge(smooth.boundary.difference(frame.boundary.buffer(5)))
    lines = [l for l in getattr(shore, "geoms", [shore]) if l.length > 500]

    bands = []
    for km in BANDS_KM:
        grown = unary_union(smooth.buffer(km * 1000, quad_segs=6)).simplify(150 + km * 25)
        bands.append({"km": km, "rings": rings(geo.to_degrees(grown.intersection(frame.buffer(1000))), 3)})

    places = []
    full = land.boundary
    for name, (lat, lon) in sorted(towns().items(), key=lambda t: -t[1][0]):
        here = geo.to_metres(Point(lon, lat))
        side = "on land" if land.contains(here) else "in water"
        print(f"{name:<12} {lat:.4f} {lon:.4f}  {full.distance(here)/1000:.2f} km from shoreline, {side}")
        places.append({"name": name, "lat": round(lat, 4), "lon": round(lon, 4)})

    data = {
        "source": f"US Census Bureau {geo.CENSUS_YEAR} cartographic boundary file, states, 1:500,000 (public domain)",
        "towns_source": "USGS Geographic Names Information System (public domain)",
        "frame": VIEW,
        "note": "Offshore bands are decorative distances from shore, not depths.",
        "land": rings(geo.to_degrees(smooth)),
        "shore": [[[round(x, 4), round(y, 4)] for x, y in geo.to_degrees(l).coords] for l in lines],
        "bands": bands, "towns": places,
    }
    path = geo.DATA / "coast.json"
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"coast.json {path.stat().st_size/1024:.0f} KB, {sum(map(len, data['land']))} land points, {len(lines)} shore lines")


if __name__ == "__main__":
    main()
