#!/usr/bin/env python3
"""Rasterize brand/tidygpt-icon.svg into the packaged PNGs under icons/.

    python3 brand/render-icons.py

Writes icons/icon{16,32,48,128}.png plus brand/tidygpt-icon-1024.png (the
high-res master, kept for the Chrome Web Store listing and not shipped in
the extension zip).

Requires only the macOS QuickLook rasterizer (qlmanage) plus Pillow/NumPy:
    python3 -m pip install pillow numpy

QuickLook flattens onto white, so alpha is recovered by rendering the same
artwork over white and over black and solving the compositing equation per
pixel. The master is rendered at 1536px (16 x 96) so every target size is an
exact integer downscale and can use box averaging, which keeps the edges
sharp at 16px.
"""
import os
import re
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVG = os.path.join(ROOT, "brand", "tidygpt-icon.svg")
ICON_DIR = os.path.join(ROOT, "icons")
MASTER = os.path.join(ROOT, "brand", "tidygpt-icon-1024.png")
SIZES = [16, 32, 48, 128]
SRC_PX = 1536

tmp = os.path.join(ROOT, "brand", ".render-tmp")
shutil.rmtree(tmp, ignore_errors=True)
os.makedirs(tmp)
os.makedirs(ICON_DIR, exist_ok=True)

markup = open(SVG).read()
# QuickLook honours width/height literally, so hand it a copy sized to SRC_PX.
markup = re.sub(r'\swidth="[^"]*"\s+height="[^"]*"',
                f' width="{SRC_PX}" height="{SRC_PX}"', markup, count=1)
open_tag = re.match(r"\s*<svg[^>]*>", markup).group(0)


def render_over(color, name):
    backed = markup.replace(
        open_tag,
        open_tag + f'<rect x="-1" y="-1" width="120%" height="120%" fill="{color}"/>',
        1)
    path = os.path.join(tmp, name + ".svg")
    open(path, "w").write(backed)
    subprocess.run(["qlmanage", "-t", "-s", str(SRC_PX), "-o", tmp, path],
                   check=True, capture_output=True)
    im = Image.open(path + ".png").convert("RGB")
    if im.size != (SRC_PX, SRC_PX):
        im = im.resize((SRC_PX, SRC_PX), Image.LANCZOS)
    return np.asarray(im).astype(np.float64) / 255.0


over_white = render_over("#ffffff", "on-white")
over_black = render_over("#000000", "on-black")

alpha = np.clip(1.0 - (over_white - over_black).mean(axis=2), 0.0, 1.0)
rgb = np.clip(over_black / np.where(alpha > 1e-4, alpha, 1.0)[..., None], 0.0, 1.0)
master = Image.fromarray(
    (np.dstack([rgb, alpha[..., None]]) * 255).round().astype(np.uint8), "RGBA")

master.resize((1024, 1024), Image.LANCZOS).save(MASTER)
for size in SIZES:
    out = os.path.join(ICON_DIR, f"icon{size}.png")
    master.resize((size, size), Image.BOX).save(out, optimize=True)
    print(f"{out}  {os.path.getsize(out)} bytes")

shutil.rmtree(tmp, ignore_errors=True)
print(f"{MASTER}  {os.path.getsize(MASTER)} bytes")
