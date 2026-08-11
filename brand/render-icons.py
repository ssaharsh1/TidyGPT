#!/usr/bin/env python3
"""Regenerate icons/icon{16,32,48,128}.png from brand/icon-source.png.

    python3 brand/render-icons.py

The source is a 128px raster (not vector), so 128 is a direct copy and
everything smaller is a LANCZOS downscale from it. Requires Pillow:
    python3 -m pip install pillow
"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "brand", "icon-source.png")
ICON_DIR = os.path.join(ROOT, "icons")
SIZES = [16, 32, 48, 128]

os.makedirs(ICON_DIR, exist_ok=True)
master = Image.open(SOURCE).convert("RGBA")

for size in SIZES:
    out = os.path.join(ICON_DIR, f"icon{size}.png")
    img = master if size == master.size[0] else master.resize((size, size), Image.LANCZOS)
    img.save(out, optimize=True)
    print(f"{out}  {os.path.getsize(out)} bytes")
