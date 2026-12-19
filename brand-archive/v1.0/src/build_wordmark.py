#!/usr/bin/env python3
"""Generate an outlined wordmark SVG from Archivo ExtraBold (OFL)."""
import json, os, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
import uharfbuzz as hb

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "fonts", "Archivo-VF.ttf")
OUT_TTF = os.path.join(ROOT, "fonts", "Archivo-ExtraBold.ttf")
TEXT = "Matchday"
TRACKING_EM = -0.030  # letter-spacing

font = TTFont(SRC)
print("axes:", [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in font["fvar"].axes])
static = instantiateVariableFont(font, {"wght": 800, "wdth": 100}, inplace=False)
static.save(OUT_TTF)

# shape with harfbuzz
blob = hb.Blob.from_file_path(OUT_TTF)
face = hb.Face(blob)
hbfont = hb.Font(face)
upem = face.upem
hbfont.scale = (upem, upem)
buf = hb.Buffer()
buf.add_str(TEXT)
buf.guess_segment_properties()
hb.shape(hbfont, buf, {"kern": True, "liga": True})
infos, positions = buf.glyph_infos, buf.glyph_positions

tt = TTFont(OUT_TTF)
glyph_set = tt.getGlyphSet()
glyph_order = tt.getGlyphOrder()
cmap = tt.getBestCmap()

paths = []
pen_x = 0.0
tracking = TRACKING_EM * upem
xmin = ymin = 1e9
xmax = ymax = -1e9

for i, (info, pos) in enumerate(zip(infos, positions)):
    gname = glyph_order[info.codepoint]
    glyph = glyph_set[gname]
    x = pen_x + pos.x_offset
    y = -pos.y_offset
    spen = SVGPathPen(glyph_set)
    # flip y for SVG coordinates
    tpen = TransformPen(spen, (1, 0, 0, -1, x, y))
    glyph.draw(tpen)
    d = spen.getCommands()
    if d:
        paths.append(d)
    bpen = BoundsPen(glyph_set)
    glyph.draw(TransformPen(bpen, (1, 0, 0, -1, x, y)))
    if bpen.bounds:
        xmin = min(xmin, bpen.bounds[0]); ymin = min(ymin, bpen.bounds[1])
        xmax = max(xmax, bpen.bounds[2]); ymax = max(ymax, bpen.bounds[3])
    pen_x += pos.x_advance + (tracking if i < len(infos) - 1 else 0)

print("upem", upem, "bbox", xmin, ymin, xmax, ymax, "advance", pen_x)
combined = " ".join(paths)

# Normalize: cap height = 100, x starts at 0, top of caps at y=0
cap_height = tt["OS/2"].sCapHeight
scale = 100.0 / cap_height
w = (xmax - xmin) * scale
h = (ymax - ymin) * scale
norm = f"translate({-xmin*scale:.5f},{-ymin*scale:.5f}) scale({scale:.8f})"

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.4f} {h:.4f}" role="img" aria-label="Matchday">
  <g transform="{norm}"><path fill="#0B1220" d="{combined}"/></g>
</svg>
'''
with open(os.path.join(ROOT, "work", "wordmark.svg"), "w", encoding="utf-8") as f:
    f.write(svg)
with open(os.path.join(ROOT, "work", "wordmark.json"), "w", encoding="utf-8") as f:
    json.dump({"d": combined, "bbox": [xmin, ymin, xmax, ymax], "upem": upem,
               "cap_height": cap_height, "scale": scale, "width": w, "height": h,
               "tracking_em": TRACKING_EM}, f)
print("wordmark width/height at cap=100:", w, h)
