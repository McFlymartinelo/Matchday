#!/usr/bin/env python3
"""Build the Matchday logo system as standalone SVG files."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent / "brand"
(OUT / "logos").mkdir(parents=True, exist_ok=True)
(OUT / "icons").mkdir(parents=True, exist_ok=True)

wm = json.loads((ROOT / "work" / "wordmark.json").read_text(encoding="utf-8"))
D = wm["d"]
XMIN, YMIN, XMAX, YMAX = wm["bbox"]
CAP = wm["cap_height"]
WM_W = XMAX - XMIN
WM_H = YMAX - YMIN

INK = "#0B1220"
GREEN = "#0F4D3A"
LIME = "#C8F53C"
CREAM = "#F7F4EC"
WHITE = "#FFFFFF"

# Master symbol: viewBox 120 x 120. Ink bbox x 11..111, y 4..109.
SYM = ('<path d="M20 100V38L60 84L100 38V100" fill="none" stroke="{m}" stroke-width="18" '
       'stroke-linecap="round" stroke-linejoin="round"/>'
       '<circle cx="100" cy="15" r="11" fill="{d}"/>')
SYM_X0, SYM_Y0, SYM_W, SYM_H = 11, 4, 100, 105


def symbol(mark=GREEN, dot=LIME):
    return SYM.format(m=mark, d=dot)


def svg_open(w, h, title, desc=""):
    d = f"<desc>{desc}</desc>" if desc else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.4f} {h:.4f}" '
            f'role="img" aria-labelledby="t"><title id="t">{title}</title>{d}')


def write(path, content):
    p = OUT / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(content, encoding="utf-8")
    print("wrote", p.relative_to(OUT))


def wordmark_group(tx, ty, cap, fill):
    s = cap / CAP
    w = WM_W * s
    h = WM_H * s
    transform = (f"translate({tx:.5f} {ty:.5f}) scale({s:.8f}) "
                 f"translate({-XMIN:.4f} {-YMIN:.4f})")
    return f'<g transform="{transform}"><path fill="{fill}" d="{D}"/></g>', w, h


# ---------- horizontal lockup ----------
SYM_H_H = 100.0
s_sym = SYM_H_H / SYM_H
SYM_W_H = SYM_W * s_sym
GAP_H = 28.0
CAP_H = 54.0
WM_X = SYM_W_H + GAP_H
WM_Y = 22.0
_, WM_W_H, WM_H_H = wordmark_group(WM_X, WM_Y, CAP_H, INK)
TOTAL_W = WM_X + WM_W_H
TOTAL_H = 100.0
PAD = 8.0


def horizontal(mark, dot, word, title):
    sym = (f'<g transform="scale({s_sym:.8f}) translate({-SYM_X0} {-SYM_Y0})">'
           f'{symbol(mark, dot)}</g>')
    sg, _, _ = wordmark_group(WM_X, WM_Y, CAP_H, word)
    body = f'<g transform="translate({PAD} {PAD})">{sym}{sg}</g>'
    return (svg_open(TOTAL_W + PAD * 2, TOTAL_H + PAD * 2, title) +
            body + '</svg>\n')


# ---------- stacked lockup ----------
SYM_H_S = 90.0
s_sym_s = SYM_H_S / SYM_H
SYM_W_S = SYM_W * s_sym_s
GAP_S = 20.0
CAP_S = 44.0
WM_W_S = WM_W * (CAP_S / CAP)
STACK_W = WM_W_S
STACK_H = SYM_H_S + GAP_S + WM_H * (CAP_S / CAP)


def stacked(mark, dot, word, title):
    sg, _, _ = wordmark_group((STACK_W - WM_W_S) / 2, SYM_H_S + GAP_S, CAP_S, word)
    sym = (f'<g transform="translate({(STACK_W - SYM_W_S) / 2:.4f} 0) scale({s_sym_s:.8f}) '
           f'translate({-SYM_X0} {-SYM_Y0})">{symbol(mark, dot)}</g>')
    body = f'<g transform="translate({PAD} {PAD})">{sym}{sg}</g>'
    return (svg_open(STACK_W + PAD * 2, STACK_H + PAD * 2, title) +
            body + '</svg>\n')


variants = [
    ("", GREEN, LIME, INK, "fond clair"),
    ("-dark", CREAM, LIME, CREAM, "fond sombre"),
    ("-mono-black", INK, INK, INK, "monochrome noir"),
    ("-mono-white", WHITE, WHITE, WHITE, "monochrome blanc"),
]
for suffix, mark, dot, word, label in variants:
    write(f"logos/matchday-logo-horizontal{suffix}.svg",
          horizontal(mark, dot, word, f"Matchday — logo horizontal, {label}"))
    write(f"logos/matchday-logo-stacked{suffix}.svg",
          stacked(mark, dot, word, f"Matchday — logo empilé, {label}"))
    write(f"logos/matchday-wordmark{suffix}.svg",
          svg_open(WM_W * CAP_H / CAP, WM_H * CAP_H / CAP, f"Matchday — nom, {label}") +
          wordmark_group(0, 0, CAP_H, word)[0] + '</svg>\n')

# ---------- symbols ----------
for suffix, mark, dot, label in [
    ("", GREEN, LIME, "vert et lime, fond transparent"),
    ("-dark", CREAM, LIME, "clair et lime, fond transparent"),
    ("-mono-black", INK, INK, "monochrome noir, fond transparent"),
    ("-mono-white", WHITE, WHITE, "monochrome blanc, fond transparent"),
]:
    write(f"logos/matchday-symbol{suffix}.svg",
          svg_open(120, 120, f"Matchday — symbole, {label}") + symbol(mark, dot) + '</svg>\n')

# ---------- favicon ----------
FAV = ('<rect width="64" height="64" rx="14" fill="#0F4D3A"/>'
       '<path d="M18 47V24L32 41L46 24V47" fill="none" stroke="#F7F4EC" stroke-width="8" '
       'stroke-linecap="round" stroke-linejoin="round"/>'
       '<circle cx="46" cy="13" r="5.5" fill="#C8F53C"/>')
write("icons/matchday-favicon.svg",
      svg_open(64, 64, "Matchday — favicon") + FAV + '</svg>\n')


# ---------- app icons ----------
def app_icon_svg(content_h, title, bg=GREEN):
    s = content_h / SYM_H
    w = SYM_W * s
    tx = (1024 - w) / 2
    ty = (1024 - content_h) / 2
    inner = (f'<g transform="translate({tx:.4f} {ty:.4f}) scale({s:.8f}) '
             f'translate({-SYM_X0} {-SYM_Y0})">{symbol(CREAM, LIME)}</g>')
    return (svg_open(1024, 1024, title) +
            f'<rect width="1024" height="1024" fill="{bg}"/>{inner}</svg>\n')


write("icons/matchday-app-icon.svg", app_icon_svg(560, "Matchday — icône d'application"))
write("icons/matchday-app-icon-maskable.svg", app_icon_svg(500, "Matchday — icône maskable"))

print("done")
