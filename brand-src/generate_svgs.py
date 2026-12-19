import json
from pathlib import Path
from brand_spec import KNOWN as K, PROPOSED as P, symbol_parts, FAV, colon

OUT = Path("../brand/01-logos"); OUT.mkdir(parents=True, exist_ok=True)
W = json.load(open("work/wordmark-B.json"))
CAP, ASC, DESC = W["cap"], W["asc"], W["desc"]
wx0, wx1 = W["bbox"][0], W["bbox"][2]
WW = wx1 - wx0
T, CL = symbol_parts()
NUIT, COR = K["nuit"], P["corail"]


def svg(vb, inner, label="Matchday"):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="{label}">'
            f'<title>{label}</title>{inner}</svg>\n')


def sym(x, y, s, tile_fill, colon_fill=None):
    """colon_fill None -> colon knocked out of the tile (one path, evenodd)."""
    tr = f'transform="translate({x:g} {y:g}) scale({s:g})"'
    if colon_fill is None:
        return f'<path fill="{tile_fill}" fill-rule="evenodd" {tr} d="{T} {CL}"/>'
    return f'<g {tr}><path fill="{tile_fill}" d="{T}"/><path fill="{colon_fill}" d="{CL}"/></g>'


def word(x, y, s, fill):
    return f'<path fill="{fill}" transform="translate({x - wx0 * s:g} {y:g}) scale({s:g})" d="{W["d"]}"/>'


# horizontal: tile height = cap height, sitting on the baseline
S = CAP / 100; GAP = round(CAP * 0.24)
HW = CAP + GAP + WW
VB_H = f"0 {-ASC:g} {HW:g} {ASC + DESC:g}"
def horiz(tile_fill, colon_fill, word_fill):
    return svg(VB_H, sym(0, -CAP, S, tile_fill, colon_fill) + word(CAP + GAP, 0, 1, word_fill))

files = {
    # universal: coral only (3.18:1 on white, 6.13:1 on #0A0C14 — graphic object threshold 3:1)
    "matchday-logo-horizontal.svg": horiz(COR, None, COR),
    "matchday-logo-horizontal-light.svg": horiz(NUIT, COR, NUIT),
    "matchday-logo-horizontal-dark.svg": horiz(COR, NUIT, K["ink_dark"]),
}
SS = CAP * 1.6; SG = round(CAP * 0.36); SW = max(WW, SS)
stk = sym((SW - SS) / 2, 0, SS / 100, NUIT, COR) + word((SW - WW) / 2, SS + SG + ASC, 1, NUIT)
files["matchday-logo-stacked.svg"] = svg(f"0 0 {SW:g} {SS + SG + ASC + DESC:g}", stk)
files["matchday-symbol.svg"] = svg("0 0 100 100", f'<path fill="{NUIT}" d="{T}"/><path fill="{COR}" d="{CL}"/>')
files["matchday-symbol-black.svg"] = svg("0 0 100 100", f'<path fill="#000000" fill-rule="evenodd" d="{T} {CL}"/>')
files["matchday-symbol-white.svg"] = svg("0 0 100 100", f'<path fill="#FFFFFF" fill-rule="evenodd" d="{T} {CL}"/>')
FT, FC = symbol_parts(FAV)
fav = svg("0 0 100 100", f'<path fill="{COR}" d="{FT}"/><path fill="{NUIT}" d="{FC}"/>')
files["matchday-favicon.svg"] = fav
for n, c in files.items():
    (OUT / n).write_text(c, encoding="utf-8")

# app icon sources: full-bleed nuit field, coral colon only (the icon itself is the tile)
def icon(scale):  # scale = colon block size relative to the 1024 canvas, 1.0 = master proportions
    return svg("0 0 1024 1024", f'<rect width="1024" height="1024" fill="{NUIT}"/>'
               f'<path fill="{COR}" transform="translate(512 512) scale({10.24 * scale:g}) translate(-50 -50)" d="{CL}"/>')
Path("work/icon-any.svg").write_text(icon(0.9), encoding="utf-8")
Path("work/icon-maskable.svg").write_text(icon(0.75), encoding="utf-8")
Path("work/icon-fav.svg").write_text(fav, encoding="utf-8")
print("horizontal", HW, ASC + DESC, "stacked", SW, SS + SG + ASC + DESC)
