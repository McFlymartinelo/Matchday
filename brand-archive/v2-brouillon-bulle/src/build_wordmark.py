"""Outline 'Matchday' from Baloo 2 (OFL) at wght 800 -> work/wordmark.json.
Coordinates: units where baseline y=0, y grows downward (SVG), 1 em = 1000."""
import json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
import uharfbuzz as hb

TEXT, WGHT, TRACK = "Matchday", 800, -0.012
vf = TTFont("fonts/Baloo2.ttf")
st = instantiateVariableFont(vf, {"wght": WGHT}, inplace=False)
st.save("work/Baloo2-800.ttf")
face = hb.Face(hb.Blob.from_file_path("work/Baloo2-800.ttf"))
font = hb.Font(face); upem = face.upem; font.scale = (upem, upem)
buf = hb.Buffer(); buf.add_str(TEXT); buf.guess_segment_properties()
hb.shape(font, buf, {"kern": True, "liga": False})
tt = TTFont("work/Baloo2-800.ttf"); gs = tt.getGlyphSet(); order = tt.getGlyphOrder()
k = 1000 / upem
paths, x = [], 0.0; bb = [1e9, 1e9, -1e9, -1e9]
for i, (inf, pos) in enumerate(zip(buf.glyph_infos, buf.glyph_positions)):
    g = gs[order[inf.codepoint]]
    t = (k, 0, 0, -k, x * k, 0)
    sp = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}".rstrip('0').rstrip('.')); g.draw(TransformPen(sp, t)); paths.append(sp.getCommands())
    bp = BoundsPen(gs); g.draw(TransformPen(bp, t))
    if bp.bounds:
        b = bp.bounds; bb = [min(bb[0], b[0]), min(bb[1], b[1]), max(bb[2], b[2]), max(bb[3], b[3])]
    x += pos.x_advance + (TRACK * upem if i < len(buf.glyph_infos) - 1 else 0)
os2 = tt["OS/2"]
# ascender height of 'h' (top of ascender), x-height, cap height
def top(ch):
    bp = BoundsPen(gs); gs[tt.getBestCmap()[ord(ch)]].draw(TransformPen(bp, (k, 0, 0, -k, 0, 0))); return bp.bounds
info = {"d": " ".join(paths), "bbox": bb, "cap": -top("M")[1], "asc": -top("h")[1], "xh": -top("x")[1],
        "desc": top("y")[3], "wght": WGHT, "track": TRACK}
json.dump(info, open("work/wordmark.json", "w"))
print({k2: (round(v, 1) if isinstance(v, float) else v) for k2, v in info.items() if k2 != "d"})
