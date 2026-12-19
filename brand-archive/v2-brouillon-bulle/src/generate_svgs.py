import json
from pathlib import Path
from brand_spec import *
OUT = Path("../brand/01-logos"); OUT.mkdir(parents=True, exist_ok=True)
ICO = Path("../brand/02-icons"); ICO.mkdir(parents=True, exist_ok=True)
W = json.load(open("work/wordmark.json"))
P, K = PROPOSED, KNOWN
ASC, DESC = W["asc"], W["desc"]
wx0, wx1 = W["bbox"][0], W["bbox"][2]
WW = wx1 - wx0
SD = symbol_d()

def svg(vb, inner, label="Matchday", style=""):
    st = f"<style>{style}</style>" if style else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="{label}">'
            f'<title>{label}</title>{st}{inner}</svg>\n')

def sym(x, y, s, cls_or_fill):
    a = f'class="{cls_or_fill[1:]}"' if cls_or_fill.startswith('.') else f'fill="{cls_or_fill}"'
    return f'<path {a} fill-rule="evenodd" transform="translate({x:g} {y:g}) scale({s:g})" d="{SD}"/>'
def word(x, y, s, cls_or_fill):
    a = f'class="{cls_or_fill[1:]}"' if cls_or_fill.startswith('.') else f'fill="{cls_or_fill}"'
    return f'<path {a} transform="translate({x - wx0*s:g} {y:g}) scale({s:g})" d="{W["d"]}"/>'

ADAPT = (f".s{{fill:{P['framboise']}}}.w{{fill:{K['ink']}}}"
         f"@media (prefers-color-scheme:dark){{.s{{fill:{P['framboise_dark']}}}.w{{fill:{K['ink_dark']}}}}}")

# horizontal: symbol = ascender height, sits on baseline
S = ASC / 100; GAP = round(ASC * 0.30)
HW = ASC + GAP + WW
def horiz(sf, wf, style=""):
    return svg(f"0 {-ASC:g} {HW:g} {ASC + DESC:g}", sym(0, -ASC, S, sf) + word(ASC + GAP, 0, 1, wf), style=style)
files = {
    "matchday-logo-horizontal.svg": horiz(P["framboise"], P["framboise"]),
    "matchday-logo-horizontal-light.svg": horiz(P["framboise"], K["ink"]),
    "matchday-logo-horizontal-dark.svg": horiz(P["framboise_dark"], K["ink_dark"]),
}
# stacked: symbol 1.7x ascender, centred over the wordmark
SS = ASC * 1.7; SG = round(ASC * 0.42)
SW = max(WW, SS)
stk_inner = sym((SW - SS) / 2, 0, SS / 100, P["framboise"]) + word((SW - WW) / 2, SS + SG + ASC, 1, P["framboise"])
files["matchday-logo-stacked.svg"] = svg(f"0 0 {SW:g} {SS + SG + ASC + DESC:g}", stk_inner)
files["matchday-symbol.svg"] = svg("0 0 100 100", f'<path fill="{P["framboise"]}" fill-rule="evenodd" d="{SD}"/>')
files["matchday-symbol-black.svg"] = svg("0 0 100 100", f'<path fill="#000000" fill-rule="evenodd" d="{SD}"/>')
files["matchday-symbol-white.svg"] = svg("0 0 100 100", f'<path fill="#FFFFFF" fill-rule="evenodd" d="{SD}"/>')
for n, c in files.items():
    (OUT / n).write_text(c, encoding="utf-8")
# favicon: simplified (bigger dots, softer tail), filled colour
(OUT / "matchday-favicon.svg").write_text(
    svg("0 0 100 100", f'<path fill="{P["framboise"]}" fill-rule="evenodd" d="{symbol_d(FAV)}"/>'), encoding="utf-8")
# app icon masters (sources for PNG): full-bleed framboise, white bubble, symbol in safe zone
def icon(scale_pct):
    s = scale_pct / 100; o = (100 - scale_pct) / 2 * 10.24
    return svg("0 0 1024 1024", f'<rect width="1024" height="1024" fill="{P["framboise"]}"/>'
               f'<path fill="#FFFFFF" fill-rule="evenodd" transform="translate({o:g} {o:g}) scale({s*10.24:g})" d="{SD}"/>')
Path("work").mkdir(exist_ok=True)
Path("work/icon-any.svg").write_text(icon(60), encoding="utf-8")       # 'any' / apple
Path("work/icon-maskable.svg").write_text(icon(50), encoding="utf-8")  # inside the 80% safe circle
Path("work/icon-fav.svg").write_text(svg("0 0 100 100", f'<path fill="{P["framboise"]}" fill-rule="evenodd" d="{symbol_d(FAV)}"/>'), encoding="utf-8")
print("horizontal", HW, ASC + DESC, "stacked", SW, SS + SG + ASC + DESC)
