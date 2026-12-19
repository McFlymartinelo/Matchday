"""Outline 'Matchday' from Archivo VF (OFL) -> work/wordmark-<tag>.json (1 em = 1000, baseline y=0, y down)."""
import json, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
import uharfbuzz as hb

def build(wght, wdth, track, slant_deg, tag, text="Matchday"):
    import math
    st = instantiateVariableFont(TTFont("fonts/Archivo-VF.ttf"), {"wght": wght, "wdth": wdth}, inplace=False)
    path = f"work/Archivo-{tag}.ttf"; st.save(path)
    face = hb.Face(hb.Blob.from_file_path(path)); font = hb.Font(face); upem = face.upem; font.scale = (upem, upem)
    buf = hb.Buffer(); buf.add_str(text); buf.guess_segment_properties(); hb.shape(font, buf, {"kern": True})
    tt = TTFont(path); gs = tt.getGlyphSet(); order = tt.getGlyphOrder(); k = 1000 / upem
    sk = math.tan(math.radians(slant_deg))
    paths, x, bb = [], 0.0, [1e9, 1e9, -1e9, -1e9]
    n = len(buf.glyph_infos)
    for i, (inf, pos) in enumerate(zip(buf.glyph_infos, buf.glyph_positions)):
        g = gs[order[inf.codepoint]]
        t = (k, 0, sk * k, -k, x * k, 0)   # flip y, then shear: x' = x + sk*height
        sp = SVGPathPen(gs, ntos=lambda v: f"{v:.1f}".rstrip('0').rstrip('.')); g.draw(TransformPen(sp, t)); paths.append(sp.getCommands())
        bp = BoundsPen(gs); g.draw(TransformPen(bp, t))
        if bp.bounds:
            b = bp.bounds; bb = [min(bb[0], b[0]), min(bb[1], b[1]), max(bb[2], b[2]), max(bb[3], b[3])]
        x += pos.x_advance + (track * upem if i < n - 1 else 0)
    def bounds(ch):
        bp = BoundsPen(gs); gs[tt.getBestCmap()[ord(ch)]].draw(TransformPen(bp, (k, 0, 0, -k, 0, 0))); return bp.bounds
    info = dict(d=" ".join(paths), bbox=bb, cap=-bounds("M")[1], asc=-bounds("h")[1], xh=-bounds("x")[1], desc=bounds("y")[3],
                wght=wght, wdth=wdth, track=track, slant=slant_deg)
    json.dump(info, open(f"work/wordmark-{tag}.json", "w"))
    return info

if __name__ == "__main__":
    for tag, args in {"A": (800, 75, -0.01, 0), "B": (800, 75, -0.01, 9), "C": (900, 62, 0.0, 9), "D": (700, 100, -0.02, 0)}.items():
        i = build(*args, tag); print(tag, args, [round(v) for v in i["bbox"]], "asc", round(i["asc"]), "cap", round(i["cap"]))
