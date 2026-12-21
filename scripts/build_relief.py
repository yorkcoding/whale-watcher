"""Paint the land textures for the map (relief.jpg and relief-near.jpg) from real terrain.

Elevation comes from the public Terrain Tiles dataset on AWS (over this area:
USGS 3DEP, SRTM and GMTED2010, and NOAA's ETOPO1, all public domain). Only the shape of the hills is used,
as soft shading. The sea is left blank because the map covers it.
"""
import io
import math
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
from PIL import Image, ImageFilter

import geo
from build_coast import VIEW

URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
CACHE = geo.RAW / "terrain"
NEAR = (-121.6, 34.72, -120.0, 35.75)    # finer picture for the two zoomed views


def tile_x(lon, zoom):
    return (lon + 180) / 360 * 2 ** zoom


def tile_y(lat, zoom):
    r = math.radians(lat)
    return (1 - math.asinh(math.tan(r)) / math.pi) / 2 * 2 ** zoom


def tile(zoom, x, y):
    path = CACHE / f"{zoom}-{x}-{y}.png"
    if not path.exists():
        reply = requests.get(URL.format(z=zoom, x=x, y=y), headers={"User-Agent": geo.USER_AGENT}, timeout=60)
        reply.raise_for_status()
        path.write_bytes(reply.content)
    a = np.asarray(Image.open(io.BytesIO(path.read_bytes())).convert("RGB")).astype(float)
    return (x, y), a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def paint(name, frame, zoom, width, lift, quality):
    west, south, east, north = frame
    x0, x1 = int(tile_x(west, zoom)), int(tile_x(east, zoom))
    y0, y1 = int(tile_y(north, zoom)), int(tile_y(south, zoom))
    sheet = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
    with ThreadPoolExecutor(6) as pool:
        for (x, y), h in pool.map(lambda xy: tile(zoom, *xy), [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]):
            sheet[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = h

    # Resample from Mercator to the app's projection: even steps of longitude and
    # latitude, with longitude shortened by the cosine of the middle latitude.
    height = round(width * (north - south) / ((east - west) * math.cos(math.radians(geo.LAT0))))
    cols = ((np.array([tile_x(west + (east - west) * (i + .5) / width, zoom) for i in range(width)]) - x0) * 256)
    rows = ((np.array([tile_y(north - (north - south) * (j + .5) / height, zoom) for j in range(height)]) - y0) * 256)
    c0, r0 = np.clip(cols.astype(int), 0, sheet.shape[1] - 2), np.clip(rows.astype(int), 0, sheet.shape[0] - 2)
    fc, fr = (cols - c0)[None, :], (rows - r0)[:, None]
    h = ((sheet[np.ix_(r0, c0)] * (1 - fc) + sheet[np.ix_(r0, c0 + 1)] * fc) * (1 - fr)
         + (sheet[np.ix_(r0 + 1, c0)] * (1 - fc) + sheet[np.ix_(r0 + 1, c0 + 1)] * fc) * fr)
    h = np.maximum(h, 0)

    metres = (north - south) * geo.M_PER_DEG / height
    dy, dx = np.gradient(h, metres)
    dx, dy = dx * lift, dy * lift                      # exaggerate so gentle hills still read
    light = np.array([-0.62, -0.55, 0.56])
    shade = (-dx * light[0] - dy * light[1] + light[2]) / np.sqrt(dx ** 2 + dy ** 2 + 1)
    shade = np.clip(shade, 0, 1)

    t = np.clip(h / 1500, 0, 1)[..., None] ** 0.6
    low, high = np.array([38, 92, 92.]), np.array([172, 178, 138.])   # sea-green valleys, dry-grass ridges
    rgb = (low * (1 - t) + high * t) * (0.42 + 0.95 * shade[..., None])
    im = Image.fromarray(np.clip(rgb, 0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.6))
    out = geo.ROOT / "docs" / "img" / name
    im.save(out, "JPEG", quality=quality, optimize=True, progressive=True)
    print(f"{name} {im.width}x{im.height} {out.stat().st_size // 1024} KB")


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    paint("relief.jpg", VIEW, zoom=9, width=2000, lift=3.2, quality=72)
    paint("relief-near.jpg", NEAR, zoom=11, width=2200, lift=2.3, quality=64)


if __name__ == "__main__":
    main()
