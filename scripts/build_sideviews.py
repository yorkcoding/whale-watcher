"""Cut the six side-view whales for the "Most likely this week" chart out of one 1874 book.

    python scripts/build_sideviews.py

All six come from Charles M. Scammon, "The marine mammals of the north-western coast of
North America" (1874), scanned by the Biodiversity Heritage Library and held on Wikimedia
Commons. One artist, one style, and every whale faces the same way. The licence is read from
Commons, never typed in here. Each whale is lifted off the page, mirrored to face right and
tinted; the drawing itself is not altered.
"""
import json
import time
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import geo
from build_photos import ALLOWED, API, get, plain

CACHE = geo.RAW / "sideviews"
OUT = geo.ROOT / "docs" / "img" / "side"
BOOK = "The marine mammals of the north-western coast of North America"
PAGE, WIDTH = 1920, 640

# box: left, top, right, bottom as fractions of the plate. clear: boxes to blank (the drawn blow, stray marks).
# trace: points along a belly line that the artist drew too faintly to detect. They only close the mask.
WHALES = [
    ("gray", "Plate II) BHL16226089", (.115, .135, .825, .385), [(.0, .0, .30, .173)]),
    ("fin", "Plate II) BHL16226089", (.095, .455, .845, .835), [(.18, .0, .30, .567)]),
    ("humpback", "Plate VII) BHL16226136", (.095, .185, .885, .505), [(.0, .0, .29, .196), (.452, .456, .482, .485)]),
    ("minke", "Plate VII) BHL16226136", (.135, .575, .82, .83), [(.0, .0, .29, .610)],
     [(.56, .7577), (.60, .743), (.65, .7265), (.69, .7155), (.735, .7085)]),
    ("blue", "Plate XIII) BHL16226192", (.065, .27, .925, .68), [(.18, .0, .28, .403)]),
    ("orca", "Plate XVII) BHL16226220", (.18, .605, .79, .785), [(.0, .0, .28, .6765), (.445, .0, .452, .6745)],
     [(.20, .7265), (.225, .7375), (.25, .7475), (.30, .757), (.35, .7635), (.378, .7655), (.405, .7655), (.45, .762),
      (.493, .757), (.545, .7457), (.597, .7317), (.649, .723), (.70, .715), (.72, .7134)]),
]
DARK, LIGHT = np.array([38, 62, 78]), np.array([247, 243, 231])     # ink and paper after tinting


def outside(solid):
    """Everything reachable from the edge without crossing the whale."""
    h, w = solid.shape
    seen = np.zeros_like(solid)
    queue = deque([(y, x) for y in range(h) for x in (0, w - 1)] + [(y, x) for x in range(w) for y in (0, h - 1)])
    while queue:
        y, x = queue.popleft()
        if 0 <= y < h and 0 <= x < w and not seen[y, x] and not solid[y, x]:
            seen[y, x] = True
            queue.extend(((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)))
    return seen


def largest(mask):
    best, seen = [], np.zeros_like(mask)
    for start in zip(*np.nonzero(mask)):
        if seen[start]:
            continue
        seen[start], piece, queue = True, [start], deque([start])
        while queue:
            y, x = queue.popleft()
            for n in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= n[0] < mask.shape[0] and 0 <= n[1] < mask.shape[1] and mask[n] and not seen[n]:
                    seen[n] = True
                    piece.append(n)
                    queue.append(n)
        if len(piece) > len(best):
            best = piece
    out = np.zeros_like(mask)
    out[tuple(np.array(best).T)] = True
    return out


def grow(mask, by):
    image = Image.fromarray((mask * 255).astype("uint8"))
    return np.array(image.filter(ImageFilter.MaxFilter(2 * by + 1) if by > 0 else ImageFilter.MinFilter(-2 * by + 1))) > 127


def soften(mask, by):
    image = Image.fromarray((mask * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(by))
    return np.asarray(image) > 127


def mend_fold(tone, body):
    """The plates were folded once. Where that left a thin upright line, use the tone on either side."""
    image = Image.fromarray((tone * 255).astype("uint8"))
    wide = np.pad(np.asarray(image, float) / 255, ((0, 0), (7, 7)), mode="edge")
    smooth = np.median(np.stack([wide[:, k:k + tone.shape[1]] for k in range(15)]), axis=0)
    gap = np.where(body, tone - smooth, np.nan)
    full = body.sum(axis=0) > 40
    for x in np.nonzero(full)[0]:
        if abs(np.nanmean(gap[:, x])) > .045:
            tone[:, x] = np.where(body[:, x], smooth[:, x], tone[:, x])
    return tone


def cut(plate, box, clear, trace=()):
    w, h = plate.size
    gray = np.asarray(plate.convert("L").filter(ImageFilter.GaussianBlur(.6)), float)
    for l, t, r, b in clear:
        gray[int(t * h):int(b * h), int(l * w):int(r * w)] = np.nan
    l, t, r, b = int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)
    part = gray[t:b, l:r]
    # Paper tone, column by column, evens out the stain along the fold.
    paper = np.nanpercentile(part, 92, axis=0)
    paper = np.convolve(np.pad(paper, 6, mode="edge"), np.ones(13) / 13, "valid")
    tone = np.clip(np.nan_to_num(part / paper, nan=1.0), 0, 1)
    ink = tone < .86
    if trace:
        line = Image.new("L", (r - l, b - t))
        ImageDraw.Draw(line).line([(x * w - l, y * h - t) for x, y in trace], fill=255, width=3)
        ink |= np.asarray(line) > 0
    body = grow(grow(ink, 4), -4)                       # close gaps in the outline
    body = ~outside(body)
    drawn = grow(grow(ink, 2), -2)                      # fine tips of fins and flukes
    body = soften(body, 5) | (soften(drawn, 1.5) & body)
    body = largest(grow(grow(body, -2), 2))             # drop specks, keep the whale
    tone = mend_fold(tone, body)
    alpha = Image.fromarray((body * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(1.1))
    alpha = np.clip((np.asarray(alpha, float) - 70) * 1.6, 0, 255)
    lo, hi = np.percentile(tone[body], [1, 99])
    level = np.clip((tone - lo) / (hi - lo), 0, 1)[..., None] ** .8
    rgba = np.dstack([DARK + (LIGHT - DARK) * level, alpha]).astype("uint8")
    image = Image.fromarray(rgba, "RGBA").transpose(Image.FLIP_LEFT_RIGHT)
    image = image.crop(image.getchannel("A").getbbox())
    return image.resize((WIDTH, round(image.height * WIDTH / image.width)), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    whales, plates = {}, {}
    for name, plate, box, clear, *trace in WHALES:
        title = f"{BOOK} ({plate}.jpg"
        path = CACHE / f"{plate.split()[-1]}.json"
        if not path.exists():
            page = next(iter(get(API, action="query", format="json", prop="imageinfo", titles="File:" + title,
                                 iiprop="url|size|extmetadata", iiurlwidth=PAGE).json()["query"]["pages"].values()))
            info = page["imageinfo"][0]
            path.with_suffix(".jpg").write_bytes(get(info["thumburl"]).content)
            path.write_text(json.dumps(info), encoding="utf-8")
            time.sleep(2)
        info = json.loads(path.read_text(encoding="utf-8"))
        meta = {k: plain(str(v.get("value"))) for k, v in info["extmetadata"].items()}
        if not ALLOWED.match(meta["LicenseShortName"]):
            raise SystemExit(f"{title}: licence {meta['LicenseShortName']!r} is not allowed")
        image = cut(Image.open(path.with_suffix(".jpg")).convert("RGB"), box, clear, *trace)
        image.quantize(192, method=Image.Quantize.FASTOCTREE).save(OUT / f"{name}.png", optimize=True)
        whales[name] = {"file": f"img/side/{name}.png", "width": image.width, "height": image.height}
        plates[title] = {"title": title, "source": info["descriptionurl"], "license": meta["LicenseShortName"]}
        print(f"{name:<9}{image.size} {(OUT / f'{name}.png').stat().st_size // 1000} KB  {meta['LicenseShortName']}  {meta.get('Artist')}")
    credit = {"author": "Charles M. Scammon", "work": BOOK + " (1874)", "scan": "Biodiversity Heritage Library, via Wikimedia Commons",
              "changes": "Cut out, mirrored to face right and tinted", "plates": list(plates.values()), "whales": whales}
    (geo.DATA / "sideviews.json").write_text(json.dumps(credit, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
