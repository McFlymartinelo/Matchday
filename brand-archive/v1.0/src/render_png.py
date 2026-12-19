#!/usr/bin/env python3
"""Rasterize the SVG assets with headless Edge, then derive sizes with Pillow."""
import subprocess, time, urllib.parse, os
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent
PROJ = ROOT.parent
BRAND = PROJ / "brand"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
BASE = "http://127.0.0.1:8766"
RENDER = "/brand-src/work/render.html"
TMP = ROOT / "work" / "render"
TMP.mkdir(parents=True, exist_ok=True)


def shot(src, w, h, out, transparent=True):
    url = BASE + RENDER + "?src=" + urllib.parse.quote(src)
    args = [EDGE, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
            f"--window-size={w},{h}", "--force-device-scale-factor=1",
            f"--screenshot={out}", "--virtual-time-budget=2500",
            f"--user-data-dir={TMP / 'profile'}"]
    if transparent:
        args.insert(-1, "--default-background-color=00000000")
    args.append(url)
    r = subprocess.run(args, capture_output=True, text=True, timeout=60)
    if not Path(out).exists():
        raise RuntimeError(f"render failed {src}: {r.stderr[-800:]}")
    time.sleep(0.15)
    im = Image.open(out)
    print(f"{Path(out).name}: {im.size} mode={im.mode}")


def resize(src, size, out, rgb=False):
    im = Image.open(src).convert("RGB" if rgb else "RGBA")
    im.resize(size, Image.LANCZOS).save(out, optimize=True)
    print("resized", Path(out).name, size)


# ---- app icons ----
shot("/brand/icons/matchday-app-icon.svg", 1024, 1024, BRAND / "icons/matchday-app-icon.png", transparent=False)
shot("/brand/icons/matchday-app-icon-maskable.svg", 1024, 1024, BRAND / "icons/matchday-app-icon-maskable.png", transparent=False)
for s in (512, 192, 180):
    resize(BRAND / "icons/matchday-app-icon.png", (s, s), BRAND / f"icons/matchday-app-icon-{s}.png", rgb=True)

# ---- symbols ----
for name in ("matchday-symbol", "matchday-symbol-dark", "matchday-symbol-mono-black", "matchday-symbol-mono-white"):
    shot(f"/brand/logos/{name}.svg", 1024, 1024, BRAND / "logos" / f"{name}.png", transparent=True)

# ---- horizontal / stacked PNG exports ----
def export_logo(name, width):
    # read aspect from SVG viewBox
    txt = (BRAND / "logos" / f"{name}.svg").read_text(encoding="utf-8")
    vb = txt.split('viewBox="')[1].split('"')[0].split()
    aspect = float(vb[2]) / float(vb[3])
    h = round(width / aspect)
    shot(f"/brand/logos/{name}.svg", width, h, BRAND / "logos" / f"{name}.png", transparent=True)

for name, w in (("matchday-logo-horizontal", 2400), ("matchday-logo-horizontal-dark", 2400),
                ("matchday-logo-stacked", 1200), ("matchday-logo-stacked-dark", 1200)):
    export_logo(name, w)

# ---- favicon ----
shot("/brand/icons/matchday-favicon.svg", 512, 512, TMP / "favicon-512.png", transparent=True)
for s in (48, 32, 16):
    resize(TMP / "favicon-512.png", (s, s), BRAND / "icons" / f"matchday-favicon-{s}.png")
# multi-resolution ICO
im = Image.open(TMP / "favicon-512.png").convert("RGBA")
im.save(BRAND / "icons" / "matchday-favicon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("ico written")
