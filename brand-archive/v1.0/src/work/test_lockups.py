import json, os
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
wm=json.loads((ROOT/'work'/'wordmark.json').read_text())
D=wm['d']; XMIN,YMIN,XMAX,YMAX=wm['bbox']; CAP=wm['cap_height']; WM_W=XMAX-XMIN; WM_H=YMAX-YMIN
GREEN='#0F4D3A'; LIME='#C8F53C'; INK='#0B1220'; CREAM='#F7F4EC'
SYM_X0,SYM_Y0,SYM_W,SYM_H=11,4,100,105
def sym(dot):
    return f'<path d="M20 100V38L60 84L100 38V100" fill="none" stroke="{GREEN}" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>' + dot
def wm_group(tx,ty,cap,fill=INK):
    s=cap/CAP
    return f'<g transform="translate({tx:.5f} {ty:.5f}) scale({s:.8f}) translate({-XMIN:.4f} {-YMIN:.4f})"><path fill="{fill}" d="{D}"/></g>', WM_W*s, WM_H*s
dots={
 'stem':'<circle cx="100" cy="15" r="11" fill="#C8F53C"/>',
 'center':'<circle cx="60" cy="15" r="11" fill="#C8F53C"/>',
 'super':'<circle cx="112" cy="16" r="10" fill="#C8F53C"/>',
 'inside':'<circle cx="87" cy="61" r="10" fill="#C8F53C"/>',
}
PAD=4
for name,dot in dots.items():
    s=100/SYM_H; sw=SYM_W*s
    gap=30 if name=='super' else 26
    wx=sw+gap
    g,w,h=wm_group(wx,23,54)
    W=wx+w+2*PAD; H=100+2*PAD
    out=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.3f} {H:.3f}"><g transform="translate({PAD} {PAD})"><g transform="scale({s:.8f}) translate({-SYM_X0} {-SYM_Y0})">{sym(dot)}</g>{g}</g></svg>'
    (ROOT/'work'/f'lock-{name}.svg').write_text(out)
    print(name,W,H)
