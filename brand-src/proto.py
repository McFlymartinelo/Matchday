import json, math
from pathlib import Path
NUIT, COR, PAPER = "#0B1524", "#FF4F6E", "#F5F3FB"
def colon(slant=10, s=22, gap=12, cx=50, cy=50, r=2):
    sk = math.tan(math.radians(slant)); out = []
    for y0 in (cy - gap/2 - s, cy + gap/2):
        # parallelogram: shear around vertical centre of the colon
        pts = [(cx - s/2, y0), (cx + s/2, y0), (cx + s/2, y0 + s), (cx - s/2, y0 + s)]
        pts = [(x + sk * (cy - y), y) for x, y in pts]
        out.append("M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in pts) + "Z")
    return " ".join(out)
def tile(r=16): return f"M{r} 0H{100-r}A{r} {r} 0 0 1 100 {r}V{100-r}A{r} {r} 0 0 1 {100-r} 100H{r}A{r} {r} 0 0 1 0 {100-r}V{r}A{r} {r} 0 0 1 {r} 0Z"
def sym(bg, fg, slant=10, s=22, gap=12, r=16):
    return f'<svg viewBox="0 0 100 100"><path fill="{bg}" d="{tile(r)}"/><path fill="{fg}" d="{colon(slant, s, gap)}"/></svg>'
def word(tag, fill):
    W = json.load(open(f"work/wordmark-{tag}.json")); x0, y0, x1, y1 = W["bbox"]
    return f'<svg viewBox="{x0} {-W["asc"]} {x1-x0} {W["asc"]+W["desc"]}" height="70"><path fill="{fill}" d="{W["d"]}"/></svg>'
rows = []
for tag in "ABCD":
    rows.append(f'<div class="r"><div style="width:70px">{sym(NUIT, COR)}</div>{word(tag, NUIT)}<span>{tag}</span>'
                f'<div class="dk"><div style="width:70px">{sym(COR, NUIT)}</div>{word(tag, "#EEF2F7")}</div></div>')
vars_ = "".join(f'<div style="width:110px;text-align:center">{sym(NUIT, COR, sl, s, g, r)}<small>sl{sl} s{s} g{g} r{r}</small></div>'
                for sl, s, g, r in [(10, 22, 12, 16), (12, 24, 10, 22), (0, 22, 12, 16), (14, 20, 14, 50), (10, 26, 8, 12)])
small = "".join(f'<div style="width:{z}px">{sym(NUIT, COR)}</div>' for z in (48, 32, 16))
Path("work/proto.html").write_text(f'''<!doctype html><html><body style="margin:0;font-family:sans-serif;background:{PAPER}">
<style>.r{{display:flex;align-items:center;gap:22px;padding:14px 30px}} .dk{{display:flex;gap:22px;align-items:center;background:#0A0C14;padding:14px 24px;margin-left:auto}} svg{{display:block}} small{{font-size:11px}}</style>
{"".join(rows)}<div class="r">{vars_}{small}</div></body></html>''', encoding="utf-8")
