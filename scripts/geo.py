"""Shared shoreline helpers.

The shoreline is the US Census Bureau cartographic boundary file for states at
1:500,000 (public domain, clipped to the shoreline).
"""
import io
import math
import pathlib
import zipfile

import requests
import shapefile
from shapely.geometry import box, shape
from shapely.ops import transform

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
DATA = ROOT / "docs" / "data"

CENSUS_YEAR = 2025
CENSUS_NAME = f"cb_{CENSUS_YEAR}_us_state_500k"
CENSUS_URL = f"https://www2.census.gov/geo/tiger/GENZ{CENSUS_YEAR}/shp/{CENSUS_NAME}.zip"
USER_AGENT = "coastal-field-guide-build/1.0 (static educational site; python-requests)"

# The area the sightings come from.
LAT_MIN, LAT_MAX = 34.5, 36.0
LON_MIN, LON_MAX = -122.0, -120.4

# Local metres, good to well under 1% over this small area.
LAT0, LON0 = 35.25, -121.2
M_PER_DEG = 111_320.0
KX = M_PER_DEG * math.cos(math.radians(LAT0))


def to_metres(geom):
    return transform(lambda x, y, z=None: ((x - LON0) * KX, (y - LAT0) * M_PER_DEG), geom)


def to_degrees(geom):
    return transform(lambda x, y, z=None: (x / KX + LON0, y / M_PER_DEG + LAT0), geom)


def metres_between(lat1, lon1, lat2, lon2):
    """Great-circle distance."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6_371_008.8 * math.asin(math.sqrt(a))


def california():
    """California as a shapely geometry in degrees, at full source detail."""
    path = RAW / "census" / f"{CENSUS_NAME}.zip"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        reply = requests.get(CENSUS_URL, headers={"User-Agent": USER_AGENT}, timeout=120)
        reply.raise_for_status()
        path.write_bytes(reply.content)
    with zipfile.ZipFile(path) as z:
        parts = {ext: io.BytesIO(z.read(f"{CENSUS_NAME}.{ext}")) for ext in ("shp", "shx", "dbf")}
    for rec in shapefile.Reader(**parts).iterShapeRecords():
        if rec.record["STUSPS"] == "CA":
            return shape(rec.shape.__geo_interface__).buffer(0)
    raise RuntimeError("California not found in the Census file")


def crop(geom, west, south, east, north):
    return geom.intersection(box(west, south, east, north))
