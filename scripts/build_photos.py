"""Download the site's photos from Wikimedia Commons, compress them and record credits.

    python scripts/build_photos.py

Author and licence are read from each file's Commons page, never typed in here.
Focal points say which part of the photo to keep when it is cropped.
"""
import html
import io
import json
import re
import time

import requests
from PIL import Image, ImageOps

import geo

UA = {"User-Agent": "CoastalFieldGuideBuild/1.0 (static educational site; downloads a few photos slowly)"}
API = "https://commons.wikimedia.org/w/api.php"
OUT = geo.ROOT / "docs" / "img"
CACHE = geo.RAW / "photos"
MAX_SIDE, MAX_BYTES = 2000, 400_000
ALLOWED = re.compile(r"^(Public domain|CC0.*|CC BY(-SA)? [\d.]+.*)$")

PHOTOS = [
    {"id": "opening", "species": "orca", "title": "Killerwhales jumping.jpg", "focus": [32, 45],
     "alt": "Two orcas leaping from the sea side by side"},
    {"id": "gray", "species": "gray", "focus": [50, 14],
     "title": "CINMS and MBNMS gray whale and calf (48770472308).jpg",
     "alt": "A gray whale and her calf swimming north along the California coast, seen from above"},
    {"id": "humpback", "species": "humpback", "focus": [50, 45],
     "title": "001 Humpback whale breaching in Ballena Marine National Park Photo by Giles Laurent.jpg",
     "alt": "A humpback whale leaping out of the sea with one long flipper raised"},
    {"id": "blue", "species": "blue", "title": "CINMS blue whales (48765952588).jpg", "focus": [50, 55],
     "alt": "Two blue whales swimming side by side, seen from above, one blowing a tall spout"},
    {"id": "fin", "species": "fin", "title": "Finhval (1).jpg", "focus": [55, 50],
     "alt": "A long, slender fin whale at the surface with its spout hanging in the air"},
    {"id": "minke", "species": "minke", "title": "Minke whale near Tadoussac.jpg", "focus": [45, 50],
     "alt": "The dark back and curved fin of a minke whale rolling at the surface"},
    {"id": "orca", "species": "orca", "focus": [38, 45],
     "title": "Killer whale (Orcinus orca) - Flickr - S. Rae.jpg",
     "alt": "An orca with a very tall black fin crossing bright blue water in Monterey Bay"},
    {"id": "sperm", "species": "sperm", "focus": [42, 40], "title": "Anim1753 - Flickr - NOAA Photo Library.jpg",
     "alt": "A sperm whale seen from above, with its long square head and wrinkled back at the surface"},
    {"id": "sei", "species": "sei", "focus": [62, 58], "title": "Balaenoptera borealis 620729484.jpg",
     "alt": "A sei whale just below the surface, seen from above"},
    {"id": "brydes", "species": "brydes", "focus": [62, 50], "title": "Bryde's whale 2.jpg",
     "alt": "A Bryde's whale feeding with its mouth open above the water, with terns flying around it"},
    {"id": "bowhead", "species": "bowhead", "focus": [38, 55], "title": "Bowhead Whale NOAA (cropped).jpg",
     "alt": "A bowhead whale in calm blue water, seen from above, with a white chin"},
    {"id": "north-atlantic-right", "species": "north-atlantic-right", "focus": [52, 50],
     "title": "Anim1751 - Flickr - NOAA Photo Library.jpg",
     "alt": "A North Atlantic right whale and calf swimming side by side, seen from above"},
    {"id": "southern-right", "species": "southern-right", "focus": [36, 50], "title": "Ballenas-10 (2568166678).jpg",
     "alt": "The head of a southern right whale above the water, with large pale patches of rough skin"},
    {"id": "beluga", "species": "beluga", "ask": 1280, "focus": [50, 50], "title": "St. Lawrence beluga and calf.jpg",
     "alt": "A white adult beluga beside its smaller gray calf in dark water, seen from above"},
    {"id": "narwhal", "species": "narwhal", "ask": 1280, "focus": [50, 50], "title": "Pod Monodon monoceros.jpg",
     "alt": "Three mottled narwhals at the surface, one with its long tusk raised"},
]


def get(url, **params):
    for attempt in range(6):
        reply = requests.get(url, params=params or None, headers=UA, timeout=90)
        if reply.status_code == 200:
            return reply
        time.sleep(max(int(reply.headers.get("Retry-After") or 0), 10 * (attempt + 1)))
    reply.raise_for_status()


def plain(text):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    credits = []
    for p in PHOTOS:
        page = next(iter(get(API, action="query", format="json", prop="imageinfo", titles="File:" + p["title"],
                             iiprop="url|size|extmetadata", iiurlwidth=p.get("ask", 1280 if p["id"] == "gray" else 1920)).json()["query"]["pages"].values()))
        info = page["imageinfo"][0]
        meta = {k: plain(str(v.get("value"))) for k, v in info["extmetadata"].items()}
        licence = meta["LicenseShortName"]
        if not ALLOWED.match(licence):
            raise SystemExit(f"{p['title']}: licence {licence!r} is not allowed")
        raw = CACHE / f"{p['id']}.orig"
        if not raw.exists():
            raw.write_bytes(get(info.get("thumburl") or info["url"]).content)   # 1920 px is a size Commons keeps ready
            time.sleep(5)
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw.read_bytes()))).convert("RGB")
        im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        for quality in range(86, 40, -3):
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=quality, optimize=True, progressive=True)
            if buf.tell() <= MAX_BYTES:
                break
        (OUT / f"{p['id']}.jpg").write_bytes(buf.getvalue())
        small = im.copy()
        small.thumbnail((900, 900), Image.LANCZOS)
        small.save(OUT / f"{p['id']}-small.jpg", "JPEG", quality=80, optimize=True, progressive=True)

        credits.append({
            "id": p["id"], "species": p["species"], "file": f"img/{p['id']}.jpg", "small": f"img/{p['id']}-small.jpg",
            "width": im.width, "height": im.height, "focus": p["focus"], "alt": p["alt"],
            "author": meta.get("Artist") or meta.get("Credit"), "license": licence,
            "license_url": meta.get("LicenseUrl", ""), "source": info["descriptionurl"],
            "original_title": p["title"], "changes": "Resized and compressed",
        })
        print(f"{p['id']:<9} {im.width}x{im.height} q{quality} {buf.tell()//1000} KB | {licence} | {credits[-1]['author']}")
        print("          ", meta.get("ImageDescription", "")[:420])
        print("           credit:", meta.get("Credit", "")[:160], "| attribution:", meta.get("Attribution", "")[:120], "| cats:", meta.get("Categories", "")[:260])
    (geo.DATA / "credits.json").write_text(json.dumps({"photos": credits}, indent=1, ensure_ascii=False) + "\n",
                                           encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
