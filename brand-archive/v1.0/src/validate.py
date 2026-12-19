import os, re, zipfile, tempfile, shutil, xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image
import pymupdf

B = Path("brand")
errors = []

required = [
    "matchday-brand-guide.pdf", "matchday-brand-board.png", "README.md", "index.html",
    "logos/matchday-logo-horizontal.svg", "logos/matchday-logo-horizontal-dark.svg",
    "logos/matchday-logo-horizontal-mono-black.svg", "logos/matchday-logo-horizontal-mono-white.svg",
    "logos/matchday-logo-stacked.svg", "logos/matchday-logo-stacked-dark.svg",
    "logos/matchday-logo-stacked-mono-black.svg", "logos/matchday-logo-stacked-mono-white.svg",
    "logos/matchday-symbol.svg", "logos/matchday-symbol-dark.svg",
    "logos/matchday-symbol-mono-black.svg", "logos/matchday-symbol-mono-white.svg",
    "icons/matchday-app-icon.svg", "icons/matchday-app-icon.png",
    "icons/matchday-app-icon-maskable.svg", "icons/matchday-app-icon-maskable.png",
    "icons/matchday-favicon.svg", "icons/matchday-favicon.ico",
    "fonts/Archivo-ExtraBold.ttf", "fonts/Inter-Bold.ttf", "fonts/fonts.css",
]
for f in required:
    if not (B / f).is_file():
        errors.append(f"missing {f}")

for f in B.rglob("*.svg"):
    try:
        root = ET.parse(f).getroot()
        if "viewBox" not in root.attrib:
            errors.append(f"no viewBox {f}")
    except Exception as e:
        errors.append(f"bad svg {f}: {e}")

checks = {
    "icons/matchday-app-icon.png": ((1024, 1024), "RGB"),
    "icons/matchday-app-icon-maskable.png": ((1024, 1024), "RGB"),
    "icons/matchday-app-icon-512.png": ((512, 512), "RGB"),
    "icons/matchday-app-icon-192.png": ((192, 192), "RGB"),
    "icons/matchday-app-icon-180.png": ((180, 180), "RGB"),
    "logos/matchday-symbol.png": ((1024, 1024), "RGBA"),
    "logos/matchday-symbol-dark.png": ((1024, 1024), "RGBA"),
    "logos/matchday-symbol-mono-black.png": ((1024, 1024), "RGBA"),
    "logos/matchday-symbol-mono-white.png": ((1024, 1024), "RGBA"),
    "icons/matchday-favicon-48.png": ((48, 48), "RGBA"),
    "icons/matchday-favicon-32.png": ((32, 32), "RGBA"),
    "icons/matchday-favicon-16.png": ((16, 16), "RGBA"),
    "matchday-brand-board.png": ((2400, 1600), "RGB"),
}
for f, (size, mode) in checks.items():
    im = Image.open(B / f)
    if im.size != size:
        errors.append(f"{f} size {im.size} != {size}")
    if im.mode != mode:
        errors.append(f"{f} mode {im.mode} != {mode}")

doc = pymupdf.open(B / "matchday-brand-guide.pdf")
if len(doc) != 15:
    errors.append(f"pdf pages {len(doc)}")
if "Archivo" not in "".join(f[3] for f in doc[0].get_fonts()):
    errors.append("Archivo not embedded")

with zipfile.ZipFile("matchday-brand-kit.zip") as z:
    names = z.namelist()
    if len(names) != 50:
        errors.append(f"zip entries {len(names)}")
    if any(n.endswith("matchday-brand-kit.zip") for n in names):
        errors.append("zip contains itself")
    if not any(n.endswith("brand-guide.pdf") for n in names):
        errors.append("zip missing guide")

# check guide image URLs
guide = Path("brand-src/guide.html").read_text(encoding="utf-8")
urls = set(re.findall(r'src="(http://127\.0\.0\.1:8766/brand/[^"]+)"', guide))
missing = [u for u in urls if not (B / u.split("/brand/", 1)[1]).is_file()]
if missing:
    errors.append(f"guide missing images: {missing}")

print("ERRORS:", errors if errors else "none")
print("SVG count:", len(list(B.rglob("*.svg"))), "PNG count:", len(list(B.rglob("*.png"))))
