"""Prepare an update: list every file for offline use and raise the version in docs/sw.js.

Run this after any change inside /docs and before publishing.
Use --check to confirm the last run is still up to date.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"
SW = DOCS / "sw.js"
SKIP = {"sw.js", ".nojekyll", "icons/icon.svg", "data/monthly.json"}   # not used by the app itself


def main():
    names = sorted(p.relative_to(DOCS).as_posix() for p in DOCS.rglob("*") if p.is_file())
    names = [n for n in names if n not in SKIP and not n.endswith((".txt", ".DS_Store", "Thumbs.db"))]
    digest = hashlib.sha256()
    for n in names:
        data = (DOCS / n).read_bytes()
        if not n.endswith((".jpg", ".png", ".woff2")):
            data = data.replace(b"\r\n", b"\n")
        digest.update(n.encode() + b"\0" + data)
    listing = json.dumps(["./"] + [n for n in names if n != "index.html"], indent=2)
    stamp = digest.hexdigest()[:12]
    text = SW.read_text(encoding="utf-8")
    version = int(re.search(r"const VERSION = (\d+);", text)[1])
    current = f"contents {stamp}" in text
    if "--check" in sys.argv:
        print("Up to date." if current else "Files have changed. Run: python scripts/bump_version.py")
        sys.exit(0 if current else 1)
    if current:
        print(f"Nothing has changed since version {version}.")
        return
    text = re.sub(r"const VERSION = \d+;.*", f"const VERSION = {version + 1}; // contents {stamp}", text)
    text = re.sub(r"const FILES = \[.*?\];", lambda _: f"const FILES = {listing};", text, flags=re.S)
    SW.write_text(text, encoding="utf-8", newline="\n")
    size = sum((DOCS / n).stat().st_size for n in names)
    print(f"Version {version + 1}: {len(names)} files, {size / 1e6:.1f} MB saved for offline use.")


if __name__ == "__main__":
    main()
