from pathlib import Path
from PIL import Image
from render import shot
W = Path("work/r"); W.mkdir(parents=True, exist_ok=True)
ICO = Path("../brand/02-icons")
def page(svg, size, name):
    h = W / f"{name}.html"
    h.write_text(f'<!doctype html><html><body style="margin:0;background:transparent">'
                 f'<img src="{Path(svg).resolve().as_uri()}" width="{size}" height="{size}" style="display:block"></body></html>', encoding="utf-8")
    return h
jobs = [("work/icon-any.svg", 192, "matchday-pwa-192.png", False), ("work/icon-any.svg", 512, "matchday-pwa-512.png", False),
        ("work/icon-maskable.svg", 512, "matchday-maskable-icon-512.png", False), ("work/icon-any.svg", 180, "matchday-apple-touch-icon-180.png", False),
        ("work/icon-fav.svg", 16, "matchday-favicon-16.png", True), ("work/icon-fav.svg", 32, "matchday-favicon-32.png", True),
        ("work/icon-fav.svg", 48, "matchday-favicon-48.png", True)]
for svg, s, out, tr in jobs:
    # Edge enforces a minimum window width; render on a larger canvas and crop the top-left square
    raw = shot(page(svg, s, out[:-4]), max(s, 500), max(s, 500), W / out, transparent=tr)
    im = Image.open(raw).crop((0, 0, s, s))
    im = im.convert("RGBA") if tr else im.convert("RGB")
    im.save(ICO / out, optimize=True)
    print(out, im.size, im.mode)
