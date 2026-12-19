import os, re, zipfile, tempfile, shutil
from pathlib import Path
from PIL import Image

B = Path("brand")
errs = []

# 1. No live text in logo SVGs
for f in (B / "logos").glob("*.svg"):
    txt = f.read_text(encoding="utf-8")
    if "<text" in txt:
        errs.append(f"live text in {f}")

# 2. Alpha checks
for f in (B / "logos").glob("*.png"):
    im = Image.open(f)
    if im.mode != "RGBA":
        errs.append(f"{f} not RGBA")
    elif im.getchannel("A").getextrema() != (0, 255):
        errs.append(f"{f} alpha not transparent+opaque: {im.getchannel('A').getextrema()}")
for f in (B / "icons").glob("matchday-favicon-*.png"):
    im = Image.open(f)
    if im.mode != "RGBA":
        errs.append(f"{f} not RGBA")
for f in (B / "icons").glob("matchday-app-icon*.png"):
    if Image.open(f).mode != "RGB":
        errs.append(f"{f} not opaque RGB")

# 3. ICO sizes
ico = Image.open(B / "icons/matchday-favicon.ico")
print("ICO sizes:", sorted(ico.info.get("sizes", [])))

# 4. Extract zip and check gallery links + manifest
with tempfile.TemporaryDirectory() as td:
    with zipfile.ZipFile("matchday-brand-kit.zip") as z:
        z.extractall(td)
    root = Path(td) / "matchday-brand-kit"
    html = (root / "index.html").read_text(encoding="utf-8")
    links = sorted(set(re.findall(r'(?:href|src)="([^"]+)"', html)))
    for l in links:
        if l.startswith("#") or l.startswith("http"):
            continue
        if not (root / l).is_file():
            errs.append(f"zip gallery broken: {l}")
    # link target in guide is checked separately
    print("zip gallery links:", len(links), "broken:", [l for l in links if not l.startswith(('#','http')) and not (root/l).is_file()])
    print("extracted files:", sum(1 for _ in root.rglob("*") if _.is_file()))
    # README counts
    readme = (root / "README.md").read_text(encoding="utf-8")
    print("README mentions 19 SVG:", "19 fichiers SVG" in readme, "| 17 PNG:", "17 fichiers PNG" in readme)

print("ERRORS:", errs if errs else "none")
