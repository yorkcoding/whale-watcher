"""Draw the world map behind the Global and Personal Tracking tabs.

    python scripts/build_world.py

Everything comes from Natural Earth (public domain): the 1:50m land and the shaded relief
with ocean floor. Each view is projected here once, so the app never has to join land across the 180-degree meridian.

Writes docs/data/world.json (shorelines) and docs/img/world/*.jpg (relief).
The projections are repeated in docs/js/worldmap.js. Keep the two the same.
"""
import io
import json
import math
import zipfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import requests
import shapely
from PIL import Image
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

import geo
from build_global import natural_earth

RELIEF = "https://naciscdn.org/naturalearth/50m/raster/GRAY_50M_SR_OB.zip"
Image.MAX_IMAGE_PIXELS = None

# kind, center longitude, center latitude, and the rectangle drawn: x0, y0, x1, y1 with y up, in earth radii.
VIEWS = {
    "world": {"kind": "equal-earth", "lon": -150, "lat": 0, "rect": [-2.72, -1.40, 2.72, 1.40], "width": 2000},
    "north-pacific": {"kind": "azimuthal", "lon": -172, "lat": 43, "rect": [-0.93, -0.60, 0.93, 0.64], "width": 1700},
    "north-atlantic": {"kind": "azimuthal", "lon": -38, "lat": 50, "rect": [-0.93, -0.62, 0.93, 0.62], "width": 1700},
    "southern-ocean": {"kind": "azimuthal", "lon": 0, "lat": -90, "rect": [-1.38, -0.92, 1.38, 0.92], "width": 1700},
    "australia-nz": {"kind": "azimuthal", "lon": 151, "lat": -28, "rect": [-0.66, -0.42, 0.66, 0.46], "width": 1700},
}
A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796
ROOT3 = math.sqrt(3)
CORNERS = {"quad_segs": 1, "join_style": "mitre"}
DEEP, SHALLOW = np.array([6, 34, 66]), np.array([30, 122, 150])
LOW, HIGH = np.array([22, 66, 74]), np.array([150, 172, 150])


def forward(view):
    lon0, lat0 = math.radians(view["lon"]), math.radians(view["lat"])

    def equal_earth(lon, lat):
        """lon here is measured from the view's center, already between -180 and 180."""
        lam, phi = np.radians(lon), np.radians(lat)
        t = np.arcsin(ROOT3 / 2 * np.sin(phi))
        slope = A1 + 3 * A2 * t**2 + t**6 * (7 * A3 + 9 * A4 * t**2)
        return 2 * ROOT3 * lam * np.cos(t) / (3 * slope), t * (A1 + A2 * t**2 + t**6 * (A3 + A4 * t**2))

    def azimuthal(lon, lat):
        lam, phi = np.radians(lon) - lon0, np.radians(lat)
        c = math.sin(lat0) * np.sin(phi) + math.cos(lat0) * np.cos(phi) * np.cos(lam)
        k = np.sqrt(2 / np.maximum(1 + c, 1e-9))
        return k * np.cos(phi) * np.sin(lam), k * (math.cos(lat0) * np.sin(phi) - math.sin(lat0) * np.cos(phi) * np.cos(lam))

    return equal_earth if view["kind"] == "equal-earth" else azimuthal


def inverse(view, x, y):
    lon0, lat0 = math.radians(view["lon"]), math.radians(view["lat"])
    if view["kind"] == "equal-earth":
        t = y / A1
        for _ in range(12):
            t = t - (t * (A1 + A2 * t**2 + t**6 * (A3 + A4 * t**2)) - y) / (A1 + 3 * A2 * t**2 + t**6 * (7 * A3 + 9 * A4 * t**2))
        s = 2 * np.sin(t) / ROOT3
        slope = A1 + 3 * A2 * t**2 + t**6 * (7 * A3 + 9 * A4 * t**2)
        lam = 3 * x * slope / (2 * ROOT3 * np.cos(t))
        inside = (np.abs(s) <= 1) & (np.abs(lam) <= math.pi)
        return lam + lon0, np.arcsin(np.clip(s, -1, 1)), inside
    rho = np.maximum(np.hypot(x, y), 1e-12)
    c = 2 * np.arcsin(np.clip(rho / 2, 0, 1))
    phi = np.arcsin(np.clip(np.cos(c) * math.sin(lat0) + y * np.sin(c) * math.cos(lat0) / rho, -1, 1))
    lam = lon0 + np.arctan2(x * np.sin(c), rho * math.cos(lat0) * np.cos(c) - y * math.sin(lat0) * np.sin(c))
    return lam, phi, rho < 2


def shoreline(view, land):
    """Land in this view's own flat units, joined where the source is split."""
    x0, y0, x1, y1 = view["rect"]
    frame = box(x0 - .02, y0 - .02, x1 + .02, y1 + .02)
    place = forward(view)
    flat = lambda xy: np.column_stack(place(xy[:, 0], xy[:, 1]))
    parts = []
    if view["kind"] == "equal-earth":
        shifted = []
        for turn in (-360, 0, 360):
            moved = shapely.transform(land, lambda xy: xy + [turn - view["lon"], 0])
            shifted.append(shapely.clip_by_rect(moved, -180, -90, 180, 90))
        # Joining before projecting removes the source's cut at 180 degrees.
        whole = unary_union([s.buffer(1e-6) for s in shifted if not s.is_empty])
        parts = [shapely.transform(whole.segmentize(1), flat)]
    else:
        # Tile by tile, leaving out the far side of the world, which an azimuthal view cannot show.
        s0, c0 = math.sin(math.radians(view["lat"])), math.cos(math.radians(view["lat"]))
        for south in range(-90, 90, 10):
            band = shapely.clip_by_rect(land, -180, south, 180, south + 10)
            for west in range(-180, 180, 10):
                lam, phi = math.radians(west + 5 - view["lon"]), math.radians(south + 5)
                if s0 * math.sin(phi) + c0 * math.cos(phi) * math.cos(lam) < math.cos(math.radians(112)):
                    continue
                bit = shapely.clip_by_rect(band, west, south, west + 10, south + 10)
                if not bit.is_empty:
                    bit = shapely.make_valid(shapely.transform(bit.segmentize(1), flat))
                    if bit.intersects(frame):
                        parts.append(bit.buffer(2e-5, **CORNERS))
    joined = unary_union(parts).buffer(1e-4, **CORNERS).buffer(-1e-4, **CORNERS).intersection(frame)
    grain = (x1 - x0) / 4200
    joined = joined.simplify(grain)
    smallest = (grain * 2.2) ** 2
    rings = []
    for poly in shapely.get_parts(joined):
        if poly.geom_type != "Polygon" or poly.area < smallest:
            continue
        rings += [poly.exterior] + [r for r in poly.interiors if Polygon(r).area > smallest * 6]
    unit = (x1 - x0) / 10000                       # whole numbers, 10,000 across the picture
    out = []
    for ring in rings:
        line = []
        for x, y in list(ring.coords)[:-1]:
            point = [round((x - x0) / unit), round((y1 - y) / unit)]
            if line[-2:] != point:
                line += point
        if len(line) >= 6:
            out.append(line)
    return out


def paint(view, relief, land_mask, SEA, DRY):
    x0, y0, x1, y1 = view["rect"]
    w = view["width"]
    h = round(w * (y1 - y0) / (x1 - x0))
    x, y = np.meshgrid(x0 + (np.arange(w) + .5) / w * (x1 - x0), y1 - (np.arange(h) + .5) / h * (y1 - y0))
    lam, phi, inside = inverse(view, x, y)
    rows, cols = relief.shape
    u = (np.degrees(lam) + 180) % 360 / 360 * cols - .5
    v = np.clip((90 - np.degrees(phi)) / 180 * rows - .5, 0, rows - 1.001)
    c0, r0 = np.floor(u).astype(int), np.floor(v).astype(int)
    fu, fv = u - c0, v - r0

    def sample(grid):
        a, b = grid[r0, c0 % cols], grid[r0, (c0 + 1) % cols]
        c, d = grid[np.minimum(r0 + 1, rows - 1), c0 % cols], grid[np.minimum(r0 + 1, rows - 1), (c0 + 1) % cols]
        return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv

    tone, dry = sample(relief), sample(land_mask)[..., None]
    sea_t = np.clip((tone - SEA[0]) / (SEA[1] - SEA[0]), 0, 1)[..., None] ** 1.25
    dry_t = np.clip((tone - DRY[0]) / (DRY[1] - DRY[0]), 0, 1)[..., None]
    color = (DEEP + (SHALLOW - DEEP) * sea_t) * (1 - dry) + (LOW + (HIGH - LOW) * dry_t) * dry
    edge = np.clip(np.hypot(x / (x1 - x0), y / (y1 - y0)) * 1.5 - .45, 0, 1)[..., None] * .3
    color = color * (1 - edge) + np.array([3, 20, 40]) * edge
    if view["kind"] == "equal-earth":
        color = np.where(inside[..., None], color, np.array([5, 33, 60]))
    return Image.fromarray(np.clip(color, 0, 255).astype("uint8"))


def rasterize(land, cols, rows):
    from PIL import ImageDraw
    mask = Image.new("L", (cols, rows), 0)
    pen = ImageDraw.Draw(mask)
    for poly in shapely.get_parts(land):
        for ring, fill in [(poly.exterior, 255)] + [(r, 0) for r in poly.interiors]:
            pen.polygon([((x + 180) / 360 * cols, (90 - y) / 180 * rows) for x, y in ring.coords], fill=fill)
    return np.asarray(mask, float) / 255


def build(job):
    name, land, sea, dry = job
    view = VIEWS[name]
    relief, mask = (np.load(geo.RAW / "naturalearth" / f"{n}.npy") for n in ("relief", "mask"))
    rings = shoreline(view, shapely.from_wkb(land))
    image = paint(view, relief, mask, sea, dry)
    file = geo.ROOT / "docs" / "img" / "world" / f"{name}.jpg"
    image.save(file, quality=80, optimize=True, progressive=True)
    return name, rings, image.size, file.stat().st_size // 1000


def main():
    path = geo.RAW / "naturalearth" / "GRAY_50M_SR_OB.zip"
    if not path.exists():
        reply = requests.get(RELIEF, headers={"User-Agent": geo.USER_AGENT}, timeout=300)
        reply.raise_for_status()
        path.write_bytes(reply.content)
    with zipfile.ZipFile(path) as z:
        picture = Image.open(io.BytesIO(z.read(next(n for n in z.namelist() if n.endswith(".tif"))))).convert("L")
    picture = picture.resize((5400, 2700), Image.LANCZOS)
    relief = np.asarray(picture, float)
    land = unary_union([g for g, _ in natural_earth("ne_50m_land", "50m")])
    mask = rasterize(land, *picture.size)
    SEA = np.percentile(relief[mask == 0], [2, 98])
    DRY = np.percentile(relief[mask == 1], [2, 98])
    out = geo.ROOT / "docs" / "img" / "world"
    out.mkdir(parents=True, exist_ok=True)
    np.save(geo.RAW / "naturalearth" / "relief.npy", relief)
    np.save(geo.RAW / "naturalearth" / "mask.npy", mask)
    views = {}
    with ProcessPoolExecutor(3) as pool:
        jobs = [(name, land.wkb, SEA, DRY) for name in VIEWS]
        for name, rings, size, kb in pool.map(build, jobs):
            view = VIEWS[name]
            views[name] = {"kind": view["kind"], "lon": view["lon"], "lat": view["lat"], "rect": view["rect"],
                           "image": f"img/world/{name}.jpg", "land": rings}
            print(f"{name:<16}{size} {kb} KB, {len(rings)} shapes, {sum(map(len, rings)) // 2:,} points", flush=True)
    path = geo.DATA / "world.json"
    path.write_text(json.dumps({"source": "Natural Earth 1:50m land and shaded relief with ocean floor, public domain",
                                "note": "Land is in whole units, 10,000 across each picture, x then y.", "views": views},
                               separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"world.json {path.stat().st_size // 1000} KB")


if __name__ == "__main__":
    main()
