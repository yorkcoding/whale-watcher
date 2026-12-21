"""Make the PNG icons from docs/icons/icon.svg, with no transparency."""
import subprocess

from PIL import Image

import geo

subprocess.run(["node", str(geo.ROOT / "scripts" / "build_icons.mjs")], check=True)
for name in ("apple-touch-icon", "icon-192", "icon-512"):
    path = geo.ROOT / "docs" / "icons" / f"{name}.png"
    Image.open(path).convert("RGB").save(path, optimize=True)
    print(path.name, path.stat().st_size // 1024, "KB")
