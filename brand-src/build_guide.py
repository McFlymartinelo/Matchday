# -*- coding: utf-8 -*-
"""Build guide.html (A4) + board.html for Matchday v2.0 (éditorial sport), then PDF/PNG via headless Edge."""
import json
from pathlib import Path
from brand_spec import KNOWN as K, PROPOSED as P, LEAGUES as L, symbol_parts
from colorlib import hex2rgb
from render import pdf, shot

C = json.load(open("work/colors.json", encoding="utf-8"))
CM = json.load(open("work/cmyk.json"))
MK = json.load(open("work/mask.json"))
LG, IC = "../brand/01-logos/", "../brand/02-icons/"
NUIT, COR = K["nuit"], P["corail"]
T, CL = symbol_parts()
FONTS = """@font-face{font-family:'Archivo';src:url('fonts/Archivo-VF.ttf');font-weight:100 900;font-stretch:62% 125%}
@font-face{font-family:'Inter';src:url('fonts/Inter-VF.ttf');font-weight:100 900}"""
H = "font-family:Archivo;font-stretch:75%;font-weight:800"


def rgb(h):
    return ", ".join(map(str, hex2rgb(h)))


def chip(name, h, role):
    border = "border:1px solid #E2E4E9" if sum(hex2rgb(h)) > 600 else ""
    return (f'<div class="chip"><div class="sw" style="background:{h};{border}"></div>'
            f'<div><b>{name}</b><span class="mono">{h} · RGB {rgb(h)}</span><small>{role}</small></div></div>')


def x_item(title, inner):
    return f'<figure class="dont"><div class="dbox">{inner}</div><figcaption><span class="no">✕</span> {title}</figcaption></figure>'


def phone(inner, dark=False):
    return f'<div class="phone{" dk" if dark else ""}"><div class="scr">{inner}</div></div>'


def pron_screen():
    m = [("Ligue 1", L["Ligue 1"], "SAM. 21:00", "Rivière FC", "Olympique Colline", "2", "1", "Pronostic enregistré"),
         ("Liga", L["Liga"], "DIM. 18:30", "Atlético Brume", "Real Sablon", "1", "1", "Pronostic enregistré"),
         ("Serie A", L["Serie A"], "DIM. 20:45", "Calcio Lagune", "Sporting Vallée", "", "", "À saisir")]
    rows = "".join(
        f'<div class="mcard"><div class="mtop"><span class="lg" style="background:{c}">{lg}</span><span class="kt">{t}</span></div>'
        f'<div class="mrow"><span>{a}</span><b class="sc{"" if s1 else " e"}">{s1 or "–"}</b></div>'
        f'<div class="mrow"><span>{b}</span><b class="sc{"" if s2 else " e"}">{s2 or "–"}</b></div><small>{st}</small></div>'
        for lg, c, t, a, b, s1, s2, st in m)
    return (f'<div class="apphd"><img src="{LG}matchday-logo-horizontal-dark.svg" height="15"></div>'
            f'<div class="pad"><h4>Pronostics</h4><div class="tabs"><span class="on">Journée 17</span></div>{rows}</div>')


def rank_screen():
    rows = [("1", "Inès", "142", False), ("2", "Karim", "137", True), ("3", "Léa", "129", False),
            ("4", "Tom", "118", False), ("5", "Jules", "104", False), ("6", "Nora", "97", False)]
    r = "".join(f'<div class="rk{" me" if me else ""}"><b class="pos">{p}</b><span class="av">{n[0]}</span>'
                f'<span class="nm">{n}</span><b class="pt">{pt}<small> PTS</small></b></div>' for p, n, pt, me in rows)
    return (f'<div class="apphd"><img src="{LG}matchday-logo-horizontal-dark.svg" height="15"></div>'
            f'<div class="pad"><h4>Classement</h4><div class="tabs"><span class="on">Général</span><span>Stats</span><span>Duel</span></div>{r}</div>')


USE = {"text": "texte 4,5", "large": "grand texte 3", "ui": "graphique 3"}
contr = "".join(
    f'<tr><td>{p["label"]}</td><td><span class="dot" style="background:{p["fg"]}"></span>{p["fg"]}</td>'
    f'<td><span class="dot" style="background:{p["bg"]}"></span>{p["bg"]}</td><td class="r">{p["ratio"]:.2f}:1</td>'
    f'<td>{USE[p["use"]]}</td><td class="{"ok" if p["ok"] else "nok"}">{"Conforme" if p["ok"] else "Non conforme"}</td></tr>'
    for p in C["pairs"])
de = "".join(f'<tr><td><span class="dot" style="background:{L[k]}"></span>{k}</td><td>{L[k]}</td>'
             f'<td class="r">{v}</td><td class="r">{C["de_nuit"][k]}</td></tr>' for k, v in C["de"].items())

FILES = [
    ("01-logos/matchday-logo-horizontal.svg", "SVG", "4758 × 925", "transparent", "Principal universel, tout corail : fonds clairs et sombres unis"),
    ("01-logos/matchday-logo-horizontal-light.svg", "SVG", "4758 × 925", "transparent", "Fond clair : tuile nuit, deux-points corail, nom nuit"),
    ("01-logos/matchday-logo-horizontal-dark.svg", "SVG", "4758 × 925", "transparent", "Fond sombre : tuile corail, deux-points nuit, nom #EEF2F7"),
    ("01-logos/matchday-logo-stacked.svg", "SVG", "3906 × 2271", "transparent", "Empilé, fond clair"),
    ("01-logos/matchday-symbol.svg", "SVG", "100 × 100", "transparent", "Symbole : tuile nuit, deux-points corail"),
    ("01-logos/matchday-symbol-black.svg", "SVG", "100 × 100", "transparent", "Monochrome noir, deux-points évidé"),
    ("01-logos/matchday-symbol-white.svg", "SVG", "100 × 100", "transparent", "Monochrome blanc, deux-points évidé"),
    ("01-logos/matchday-favicon.svg", "SVG", "100 × 100", "transparent", "Favicon : tuile corail, points écartés"),
    ("02-icons/matchday-pwa-192.png", "PNG", "192 × 192", "nuit", "Manifeste PWA, purpose any"),
    ("02-icons/matchday-pwa-512.png", "PNG", "512 × 512", "nuit", "Manifeste PWA, purpose any"),
    ("02-icons/matchday-maskable-icon-512.png", "PNG", "512 × 512", "nuit", "Manifeste PWA, purpose maskable"),
    ("02-icons/matchday-apple-touch-icon-180.png", "PNG", "180 × 180", "nuit", "apple-touch-icon iOS"),
    ("02-icons/matchday-favicon-16.png, -32, -48", "PNG", "16, 32, 48 px", "transparent", "Favicons bitmap"),
    ("03-guide/matchday-brand-guide.pdf", "PDF", "A4, 13 pages", "—", "Ce guide"),
    ("03-guide/matchday-brand-board.png", "PNG", "2400 × 1600", "papier", "Planche synthétique"),
    ("04-tokens/matchday-tokens.css", "CSS", "—", "—", "Tokens proposés, préfixe --md-brand-"),
    ("README.txt", "Texte", "—", "—", "Manifeste, licences, usages, intégration"),
]
man = "".join(f"<tr><td class='mono' style='white-space:nowrap;font-size:7pt'>{a}</td><td>{b}</td><td style='white-space:nowrap'>{c}</td><td>{d}</td><td>{e}</td></tr>" for a, b, c, d, e in FILES)

css = FONTS + f"""
@page{{size:A4;margin:0}}*{{box-sizing:border-box}}
body{{margin:0;font-family:Inter,system-ui,sans-serif;color:{NUIT};font-size:9.4pt;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
.page{{width:210mm;height:297mm;padding:16mm 16mm 14mm;position:relative;overflow:hidden;page-break-after:always;background:#fff}}
.page:last-child{{page-break-after:auto}}
h1,h2,h3,h4{{{H};margin:0;line-height:1.02}}
h2{{font-size:32pt;margin-bottom:3mm;letter-spacing:-.01em}} h3{{font-size:13pt;margin:5mm 0 2mm;font-stretch:85%}}
.kick{{font-family:Archivo;font-weight:700;font-stretch:85%;color:{P['corail_text']};font-size:9pt;letter-spacing:.12em;text-transform:uppercase;margin-bottom:1mm}}
.lead{{font-size:11pt;max-width:160mm}} .muted{{color:{P['ink_soft_aa']}}}
.foot{{position:absolute;bottom:8mm;left:16mm;right:16mm;display:flex;justify-content:space-between;font-size:7.5pt;color:{P['ink_soft_aa']};border-top:1px solid #E2E4E9;padding-top:2mm}}
.grid2{{display:grid;grid-template-columns:1fr 1fr;gap:6mm}} .grid3{{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5mm}} .grid4{{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm}}
.tile{{border-radius:6px;padding:7mm;display:flex;align-items:center;justify-content:center;min-height:38mm;position:relative}}
.tile small{{position:absolute;left:4mm;bottom:3mm;font-size:7pt;opacity:.85;font-weight:600}}
.lt{{background:{P['papier']}}} .wt{{background:#fff;border:1px solid #E2E4E9}} .dk{{background:{K['bg_dark']};color:{K['ink_dark']}}} .nu{{background:{NUIT};color:#fff}} .co{{background:{COR};color:{NUIT}}}
.chip{{display:flex;gap:3mm;align-items:center;margin-bottom:2.3mm}} .chip .sw{{width:13mm;height:13mm;border-radius:4px;flex:none}}
.chip b{{display:block;font-family:Archivo;font-stretch:85%;font-weight:700;font-size:10pt}} .chip small{{display:block;color:{P['ink_soft_aa']};font-size:7.6pt;line-height:1.3}}
.mono{{font-family:ui-monospace,Consolas,monospace;font-size:7.6pt;display:block}}
.tag{{display:inline-block;font-family:Inter;font-size:7pt;font-weight:700;padding:.5mm 2.2mm;border-radius:3px;vertical-align:middle;margin-left:1mm;letter-spacing:0;text-transform:none}}
.tk{{background:#E8EAEE;color:{NUIT}}} .tp{{background:{P['corail_tint']};color:{P['corail_text']}}}
table{{border-collapse:collapse;width:100%;font-size:7.8pt}} td,th{{padding:1.15mm 1.6mm;border-bottom:1px solid #E2E4E9;text-align:left;vertical-align:middle}}
th{{font-family:Archivo;font-stretch:85%;font-weight:700;font-size:8pt;text-transform:uppercase;letter-spacing:.04em}} td.r{{text-align:right;font-variant-numeric:tabular-nums;font-weight:700}}
.ok{{color:{P['success']};font-weight:700}} .nok{{color:{P['error']};font-weight:700}}
.dot{{display:inline-block;width:3mm;height:3mm;border-radius:1px;margin-right:1.5mm;vertical-align:-.4mm;border:1px solid rgba(0,0,0,.1)}}
ul{{padding-left:5mm;margin:1mm 0}} li{{margin:.7mm 0}}
.note{{background:{P['papier']};border-left:3px solid {COR};padding:3.5mm 5mm;font-size:8.6pt}}
.dont{{margin:0}} .dbox{{height:30mm;border-radius:6px;background:{P['papier']};display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative}}
.dont figcaption{{font-size:8.3pt;margin-top:1.5mm;font-weight:700}} .no{{color:{P['error']};font-weight:900}}
.phone{{width:62mm;height:124mm;border-radius:8mm;background:#1B2230;padding:2mm;box-shadow:0 2mm 6mm rgba(11,21,36,.18)}}
.phone .scr{{width:100%;height:100%;border-radius:6.4mm;background:{P['papier']};overflow:hidden;font-size:7.2pt}}
.phone.dk .scr{{background:{K['bg_dark']};color:{K['ink_dark']}}}
.apphd{{background:{NUIT};padding:4.4mm 3.4mm 2.6mm;display:flex}} .dk .apphd{{background:{K['bg_dark']};border-bottom:1px solid {K['border_soft_dark']}}}
.pad{{padding:3mm 3.2mm}} .scr h4{{font-size:16pt;margin-bottom:2mm}}
.tabs{{display:flex;gap:1.5mm;margin-bottom:2.5mm}} .tabs span{{padding:.8mm 2.4mm;border-radius:3px;background:#fff;font-weight:700;font-size:6.4pt;color:{P['ink_soft_aa']};text-transform:uppercase;letter-spacing:.04em}}
.tabs span.on{{background:{NUIT};color:#fff;box-shadow:inset 0 -2px 0 {COR}}} .dk .tabs span{{background:{K['card_dark']};color:{K['ink_soft_dark']}}} .dk .tabs span.on{{background:{COR};color:{K['bg_dark']};box-shadow:none}}
.mcard{{background:#fff;border-radius:2mm;padding:2.2mm 2.8mm;margin-bottom:2mm;border:1px solid #E6E8EC}}
.mtop{{display:flex;justify-content:space-between;align-items:center;margin-bottom:1mm}} .lg{{color:#fff;font-weight:700;font-size:5.8pt;padding:.3mm 1.6mm;border-radius:2px}}
.kt{{{H};font-size:9pt;letter-spacing:.02em}}
.mrow{{display:flex;justify-content:space-between;align-items:center;font-weight:600;margin:.6mm 0}}
.sc{{{H};font-size:11pt;width:7mm;height:6mm;border-radius:1.2mm;background:{NUIT};color:#fff;display:flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums}}
.sc.e{{background:#fff;color:{P['ink_soft_aa']};border:1px dashed #BFC4CD}}
.mcard small{{color:{P['ink_soft_aa']};font-size:6.2pt}}
.rk{{display:flex;align-items:center;gap:2mm;background:{K['card_dark']};border-radius:2mm;padding:2mm 2.6mm;margin-bottom:1.5mm}}
.rk .pos{{{H};font-size:12pt;width:4mm}} .rk .av{{width:6mm;height:6mm;border-radius:50%;background:{K['card_soft_dark']};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:6.3pt}}
.rk .nm{{flex:1;font-weight:600}} .rk .pt{{{H};font-size:12pt;font-variant-numeric:tabular-nums}} .rk small{{font-size:5.6pt;color:{K['ink_soft_dark']};font-family:Inter;font-weight:700;font-stretch:100%}}
.rk.me{{background:{P['corail_tint_dark']};box-shadow:inset 3px 0 0 {COR}}} .rk.me .pos,.rk.me .pt{{color:{COR}}}
.mock{{font-size:7.6pt;font-weight:700;color:{P['corail_text']};background:{P['corail_tint']};display:inline-block;padding:.6mm 2.6mm;border-radius:3px}}
"""


def foot(n):
    return f'<div class="foot"><span>Matchday · Guide de marque v2.0 · décembre 2026</span><span>{n:02d}</span></div>'


L1 = f"{LG}matchday-logo-horizontal-light.svg"
LD = f"{LG}matchday-logo-horizontal-dark.svg"
pages = []

# 1 cover
pages.append(f"""<div class="page nu" style="display:flex;flex-direction:column;justify-content:space-between;padding:22mm">
<div class="kick" style="color:{COR}">Guide de marque · v2.0 · décembre 2026</div>
<div><img src="{LG}matchday-favicon.svg" style="width:34mm"><h1 style="font-size:84pt;margin-top:8mm;font-style:italic;letter-spacing:-.01em">Matchday</h1>
<p style="font-size:12pt;max-width:120mm;color:#C9CED8">Identité visuelle de l'application de pronostics de football entre amis.</p></div>
<div style="font-size:8pt;color:#9AA3B2">Les valeurs marquées « proposition » sont des propositions de design à valider. Le nom s'écrit toujours Matchday.</div></div>""")

# 2 concept
pages.append(f"""<div class="page"><div class="kick">01 · Concept</div><h2>Le deux-points</h2>
<p class="lead">Dans Matchday, tout se joue de part et d'autre d'un deux-points : <b>2 : 1</b> au score, <b>21:00</b> au coup d'envoi. Le symbole isole ce signe, penché vers l'avant comme une titraille de presse sportive, dans une tuile de tableau d'affichage.</p>
<div class="grid2" style="margin-top:6mm"><div class="tile lt" style="min-height:72mm"><img src="{LG}matchday-symbol.svg" style="width:46mm"></div>
<div><h3 style="margin-top:0">Signification</h3><ul><li><b>Le deux-points</b> : le score et l'heure du match, les deux valeurs que l'on regarde avant tout.</li>
<li><b>Deux blocs identiques</b> : deux amis face à face, le duel ; aucun n'est au-dessus de l'autre.</li><li><b>L'inclinaison de 9°</b> : l'élan du jour de match, partagée avec le nom.</li><li><b>La tuile nuit</b> : l'afficheur de score, sobre et lisible de loin.</li></ul>
<h3>Ton</h3><p>Éditorial sport : net, direct, adulte, avec la chaleur d'un groupe d'amis plutôt que l'agressivité d'un bookmaker.</p>
<h3>Clichés évités</h3><p>Ni ballon, pelouse, trophée, bouclier, étoile ni maillot. Pas de vert et or, de néon ni de typographie « casino ». Aucun logo de club, de ligue ou de compétition imité.</p></div></div>
<h3>Pourquoi il reste lisible en petit</h3><ul><li>Deux blocs pleins et une tuile : aucune ligne fine, aucun détail intérieur.</li>
<li>Le favicon dédié écarte les blocs (espace de 13 unités au lieu de 9) et réduit l'inclinaison à 6° pour que l'espace reste visible à 16 px.</li>
<li>Le deux-points peut être évidé : le symbole fonctionne en une seule couleur.</li></ul>
<div class="note" style="margin-top:5mm"><b>Choix de design à valider :</b> le nom est penché (oblique de 9° appliquée aux tracés d'Archivo, qui n'a pas d'italique variable dans le fichier utilisé). C'est un dessin de logo, pas un style à reproduire dans l'interface.</div>{foot(2)}</div>""")

# 3 logos
pages.append(f"""<div class="page"><div class="kick">02 · Logos</div><h2>Versions</h2>
<p class="lead">Le nom est dessiné d'après Archivo ExtraBold en largeur condensée (75 %), incliné à 9° et livré en tracés. La tuile a la hauteur des capitales et repose sur la ligne de base.</p>
<div class="grid2" style="margin-top:4mm"><div class="tile wt"><img src="{L1}" style="width:74mm"><small>horizontal-light · fond clair</small></div>
<div class="tile dk"><img src="{LD}" style="width:74mm"><small>horizontal-dark · fond sombre</small></div>
<div class="tile lt"><img src="{LG}matchday-logo-horizontal.svg" style="width:74mm"><small>horizontal · universel, sur clair</small></div>
<div class="tile dk"><img src="{LG}matchday-logo-horizontal.svg" style="width:74mm"><small>horizontal · universel, sur sombre</small></div>
<div class="tile lt" style="min-height:56mm"><img src="{LG}matchday-logo-stacked.svg" style="width:44mm"><small>stacked · fond clair</small></div>
<div class="tile lt" style="min-height:56mm;gap:9mm"><img src="{LG}matchday-symbol.svg" style="width:20mm"><img src="{LG}matchday-favicon.svg" style="width:9mm"><img src="{IC}matchday-pwa-192.png" style="width:20mm;border-radius:4.5mm"><small>symbole · favicon · icône</small></div>
<div class="tile wt" style="min-height:28mm"><img src="{LG}matchday-symbol-black.svg" style="width:15mm"><small>symbol-black</small></div>
<div class="tile co" style="min-height:28mm"><img src="{LG}matchday-symbol-white.svg" style="width:15mm"><small>symbol-white</small></div></div>
<h3>Quand utiliser quoi</h3><ul><li><b>Horizontal light / dark</b> : en-tête de l'app, connexion, e-mails, selon le thème affiché.</li>
<li><b>Horizontal universel</b> : fond inconnu d'avance, un seul fichier pour clair et sombre (contraste 3,18:1 sur blanc, 6,13:1 sur #0A0C14).</li>
<li><b>Empilé</b> : formats carrés ou étroits, écran de démarrage.</li><li><b>Symbole</b> : icône, espaces de moins de 96 px de large.</li><li><b>Monochromes</b> : impression une couleur, gravure, tampon.</li></ul>{foot(3)}</div>""")

# 4 construction
sym_big = (f'<svg viewBox="-14 -10 134 120" style="width:82mm"><defs><pattern id="g" width="10" height="10" patternUnits="userSpaceOnUse">'
           f'<path d="M10 0H0V10" fill="none" stroke="#CBD0D8" stroke-width=".25"/></pattern></defs>'
           f'<rect width="100" height="100" fill="url(#g)"/><path d="{T}" fill="{NUIT}" fill-opacity=".92"/><path d="{CL}" fill="{COR}"/>'
           f'<g fill="none" stroke="{COR}" stroke-width=".35" stroke-dasharray="1.4 1"><line x1="-4" y1="18.5" x2="104" y2="18.5"/><line x1="-4" y1="45.5" x2="104" y2="45.5"/>'
           f'<line x1="-4" y1="54.5" x2="104" y2="54.5"/><line x1="-4" y1="81.5" x2="104" y2="81.5"/><line x1="58.5" y1="-6" x2="41.5" y2="106"/></g>'
           f'<g font-family="Inter" font-size="3.6" fill="{NUIT}"><text x="105" y="20">18,5</text><text x="105" y="47">45,5</text><text x="105" y="56.5">54,5</text>'
           f'<text x="105" y="83">81,5</text><text x="-13" y="8">r 14</text><text x="58" y="-2">9°</text></g></svg>')
CLR = 56 * 687 / 4758 / 2
pages.append(f"""<div class="page"><div class="kick">03 · Construction</div><h2>Grille et protection</h2>
<div class="grid2"><div>{sym_big}<p class="muted" style="font-size:8.2pt">Grille de 100 unités. Tuile 100 × 100, rayon 14. Deux blocs de 27 × 27 séparés de 9 unités, centrés, inclinés à 9° autour du centre de la tuile (même angle que le nom).</p></div>
<div><h3 style="margin-top:0">Zone de protection</h3><p>Autour de tout logo, laisser libre au minimum <b>X = ½ hauteur de la tuile</b> (pointillés ci-dessous, à l'échelle). Dans le logo horizontal, l'espace entre tuile et nom vaut 0,24 × la tuile.</p>
<div class="tile lt" style="min-height:30mm;padding:0"><div style="outline:1px dashed {COR};padding:{CLR:.2f}mm"><img src="{L1}" style="width:56mm;display:block"></div></div>
<h3>Tailles minimales</h3><table><tr><th>Élément</th><th>Écran</th><th>Impression</th></tr>
<tr><td>Logo horizontal</td><td>96 px de large</td><td>25 mm</td></tr><tr><td>Logo empilé</td><td>64 px de large</td><td>18 mm</td></tr>
<tr><td>Symbole</td><td>24 px</td><td>6 mm</td></tr><tr><td>Favicon (fichier dédié)</td><td>16 px</td><td>—</td></tr></table>
<h3>Alignement</h3><ul><li>Le bas de la tuile est sur la ligne de base du nom ; son haut sur la hauteur des capitales.</li><li>Les ascendantes (h, d) dépassent légèrement la tuile : c'est voulu.</li><li>Dans une interface, aligner le bord gauche de la tuile sur la marge du contenu.</li></ul></div></div>
<p class="muted" style="font-size:8.2pt;margin-top:4mm">Zones de protection et tailles minimales sont des recommandations ; les fichiers livrés appliquent exactement les proportions décrites.</p>{foot(4)}</div>""")

# 5 palette
pages.append(f"""<div class="page"><div class="kick">04 · Couleurs</div><h2>Palette</h2>
<p class="lead">Bleu nuit et corail. Les valeurs <span class="tag tk">connues</span> existent déjà dans le projet (public/css/styles.css, public/manifest.json) ; les valeurs <span class="tag tp">proposition</span> sont nouvelles et à valider.</p>
<div class="grid2" style="margin-top:4mm"><div><h3 style="margin-top:0">Marque</h3>
{chip('Nuit <span class="tag tk">connue</span>', NUIT, 'Couleur principale : tuile, nom, en-têtes. Aujourd\'hui background_color et theme_color du manifeste')}
{chip('Corail <span class="tag tp">proposition</span>', COR, 'Accent : deux-points, boutons (texte nuit), onglet actif, ma ligne. Texte sur fond sombre')}
{chip('Corail texte <span class="tag tp">proposition</span>', P['corail_text'], 'Corail lisible en texte et liens sur fond clair')}
{chip('Teinte corail <span class="tag tp">proposition</span>', P['corail_tint'], 'Surface d’accent douce, thème clair')}
{chip('Teinte corail sombre <span class="tag tp">proposition</span>', P['corail_tint_dark'], 'Surface d’accent douce, thème sombre')}
{chip('Papier <span class="tag tp">proposition</span>', P['papier'], 'Fond clair neutre, en remplacement possible du lavande #F5F3FB')}
{chip('Texte secondaire <span class="tag tp">proposition</span>', P['ink_soft_aa'], 'Texte secondaire conforme 4,5:1 (l’existant #8B85A3 ne l’est pas)')}
<h3>États <span class="tag tp">proposition</span></h3>
<div class="grid2" style="gap:0 4mm">{chip('Succès', P['success'], 'clair')}{chip('Succès', P['success_dark'], 'sombre')}{chip('Avertissement', P['warning'], 'clair')}{chip('Avertissement', P['warning_dark'], 'sombre')}{chip('Erreur', P['error'], 'clair')}{chip('Erreur', P['error_dark'], 'sombre')}</div></div>
<div><h3 style="margin-top:0">Interface <span class="tag tk">connues</span></h3>
{chip('Fond clair', K['bg'], '--bg')}{chip('Carte', K['card'], '--card')}{chip('Carte secondaire', K['card_soft'], '--card-soft')}{chip('Texte', K['ink'], '--ink')}
{chip('Texte secondaire', K['ink_soft'], '--ink-soft')}{chip('Bordure douce', K['border_soft'], '--border-soft')}{chip('Fond sombre', K['bg_dark'], '--bg, thème sombre')}{chip('Carte sombre', K['card_dark'], '--card, thème sombre')}
{chip('Texte sombre', K['ink_dark'], '--ink, thème sombre')}{chip('Texte secondaire sombre', K['ink_soft_dark'], '--ink-soft, thème sombre')}</div></div>
<p class="muted" style="font-size:7.8pt;margin-top:1mm">Corail et erreur sont tous deux rouges (ΔE00 {C['extra']['corail_text vs error']} entre corail texte et erreur) : une erreur s'accompagne toujours d'une icône et d'un libellé, et le corail ne sert jamais à signaler un problème.</p>{foot(5)}</div>""")

# 6 contrasts
pages.append(f"""<div class="page"><div class="kick">04 · Couleurs</div><h2>Contrastes mesurés</h2>
<p class="lead">Ratios calculés avec la formule de luminance relative de WCAG 2.2 (script brand-src/colors.py). Seuils : 4,5:1 texte courant, 3:1 grand texte et éléments graphiques.</p>
<table style="margin-top:3mm"><tr><th>Association</th><th>Avant-plan</th><th>Fond</th><th style="text-align:right">Ratio</th><th>Seuil</th><th>Résultat</th></tr>{contr}</table>
<div class="note" style="margin-top:3mm"><b>Règles qui en découlent :</b> sur un bouton corail, le texte est nuit (5,75:1), jamais blanc (3,18:1). Le corail #FF4F6E n'est pas un texte sur fond clair : utiliser #C8243F. Sur fond sombre, la tuile nuit disparaît (1,07:1) : utiliser le logo <i>dark</i> (tuile corail). Le texte secondaire existant #8B85A3 échoue en texte courant (3,51:1) ; #5D6472 le remplace.</div>{foot(6)}</div>""")

# 7 leagues + cmyk
cm_rows = "".join(f"<tr><td>{n}</td><td>{h}</td><td>{' · '.join(map(str, CM[k]))}</td></tr>"
                  for n, h, k in (('Nuit', NUIT, 'nuit'), ('Corail', COR, 'corail'), ('Corail texte', P['corail_text'], 'corail_text'), ('Papier', P['papier'], 'papier')))
lg_tiles = "".join(f'<div style="flex:1;border-radius:4px;height:19mm;background:{v};color:#fff;padding:2mm;font-size:7.2pt;font-weight:700">{k}</div>' for k, v in L.items())
pages.append(f"""<div class="page"><div class="kick">04 · Couleurs</div><h2>Marque et championnats</h2>
<p class="lead">Les couleurs de championnat <span class="tag tk">connues</span> servent au repérage ; elles n'apparaissent jamais dans le logo. Nuit et corail portent la marque.</p>
<div style="display:flex;gap:3mm;margin:5mm 0 3mm">{lg_tiles}</div>
<div style="display:flex;gap:3mm;margin-bottom:4mm"><div style="flex:1;border-radius:4px;height:17mm;background:{NUIT};color:#fff;padding:3mm;font-weight:700">Nuit · marque</div><div style="flex:1;border-radius:4px;height:17mm;background:{COR};color:{NUIT};padding:3mm;font-weight:700">Corail · marque</div></div>
<h3>Distance perçue (CIEDE2000)</h3><table><tr><th>Championnat</th><th>HEX</th><th style="text-align:right">ΔE00 corail</th><th style="text-align:right">ΔE00 nuit</th></tr>{de}</table>
<p class="muted" style="font-size:8.2pt">Au-delà d'un ΔE00 de 10, deux couleurs sont nettement différentes. Les plus proches : corail et Liga ({C['de']['Liga']}), un rose-rouge face à un orange ; nuit et Ligue des champions ({C['de_nuit']['Ligue des champions']}), un bleu-noir désaturé face à un bleu roi. Ces paires restent distinctes, mais ne doivent pas se toucher en grand aplat.</p>
<h3>Règles</h3><ul><li>Un championnat garde sa couleur ; la marque ne la remplace jamais.</li><li>Le corail signale l'action et « moi » (bouton, onglet actif, ma ligne au classement), jamais une compétition.</li>
<li><b>Proposition</b> : passer les bulles de chat de l'utilisateur du violet #6B3FD6 (Premier League) au corail, texte nuit.</li></ul>
<h3>Impression : conversions CMJN</h3><table><tr><th>Couleur</th><th>HEX</th><th>C · M · J · N (%)</th></tr>{cm_rows}</table>
<p class="muted" style="font-size:7.8pt">Conversions de sRGB vers le profil « Swop Standard » (RSWOP.icm fourni par Windows), intention colorimétrique relative, avec Pillow ImageCms. Aller-retour mesuré (CMJN puis sRGB) : le corail dérive de ΔE00 7,9 (moins vif, hors gamut) et le nuit de 10,7 (il devient un noir neutre) ; le corail texte reste fidèle (2,1). Ce sont des conversions, pas des références Pantone : faire valider une épreuve par l'imprimeur.</p>{foot(7)}</div>""")

# 8 typography
pages.append(f"""<div class="page"><div class="kick">05 · Typographies</div><h2>Archivo et Inter</h2>
<p class="lead">Baloo 2 et Nunito, très rondes, donnaient un ton enfantin. Proposition : <b>Archivo</b> pour les titres et les chiffres (sa largeur variable permet des titres condensés de presse sportive) et <b>Inter</b> pour l'interface.</p>
<div class="grid2" style="margin-top:4mm"><div class="tile lt" style="display:block;min-height:auto"><div style="{H};font-size:46pt;line-height:1">2 : 1 · 21:00</div>
<p><b>Archivo</b>, largeur 75 à 100 % : titres, scores, rangs, points, heures.<br>Graisses : 700, 800. Chiffres tabulaires (tnum).</p></div>
<div class="tile lt" style="display:block;min-height:auto"><div style="font-family:Inter;font-weight:600;font-size:40pt;line-height:1.1">Aa Bb 123</div>
<p><b>Inter</b> : texte courant, formulaires, navigation.<br>Graisses : 400 texte, 500 libellés, 600 boutons, 700 emphase.</p></div></div>
<h3>Échelle recommandée (mobile)</h3><table>
<tr><td style="{H};font-size:24pt">Classement</td><td>Archivo 800, largeur 75 % · 30 px · titre d'écran</td></tr>
<tr><td style="{H};font-size:22pt;font-variant-numeric:tabular-nums">142 PTS</td><td>Archivo 800, largeur 75 % · 24 à 32 px · valeur clé</td></tr>
<tr><td style="font-family:Archivo;font-weight:700;font-stretch:90%;font-size:14pt">Mon 11 de saison</td><td>Archivo 700, largeur 90 % · 18 px · titre de carte</td></tr>
<tr><td style="font-family:Inter;font-size:10.5pt">Saisis tes pronostics avant le coup d'envoi.</td><td>Inter 400 · 15 px · texte</td></tr>
<tr><td style="font-family:Inter;font-weight:600;font-size:9pt;text-transform:uppercase;letter-spacing:.05em">Pronostics · Groupes · Chat · Stats · Duel</td><td>Inter 600 · 12 px, capitales espacées · navigation</td></tr></table>
<h3>Repli</h3><ul><li>Titres : <code>'Archivo', 'Arial Narrow', 'Roboto Condensed', system-ui, sans-serif</code></li>
<li>Texte : <code>'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif</code></li>
<li>Scores, points, heures : <code>font-variant-numeric: tabular-nums</code>.</li></ul>
<h3>Coût d'intégration (estimation)</h3><p>Une ligne à changer dans public/index.html (lien Google Fonts : Archivo wdth,wght + Inter wght). Dans public/css/styles.css, 41 mentions de Baloo 2 / Nunito à remplacer, idéalement par deux variables (--font-display, --font-text). Archivo condensée est plus étroite : vérifier ensuite titres, scores et boutons sur mobile. Environ une demi-journée, test visuel compris.</p>
<h3>Sources et licence</h3><p>Archivo (The Archivo Project Authors, Omnibus-Type) et Inter (The Inter Project Authors), polices variables, SIL Open Font License 1.1 (en-têtes vérifiés dans les fichiers OFL joints, brand-src/fonts/). Gratuites, usage commercial autorisé.</p>{foot(8)}</div>""")

# 9 backgrounds
photo = "linear-gradient(135deg,#7a8a6b,#3e4d5c 40%,#c2a27a 70%,#5b4a6e)"
pages.append(f"""<div class="page"><div class="kick">06 · Fonds et lisibilité</div><h2>Sur quels fonds</h2>
<div class="grid3" style="margin-top:4mm">
<div class="tile wt"><img src="{L1}" style="width:42mm"><small>#FFFFFF · logo light</small></div>
<div class="tile lt"><img src="{L1}" style="width:42mm"><small>{P['papier']} · logo light</small></div>
<div class="tile" style="background:{K['bg']}"><img src="{L1}" style="width:42mm"><small>{K['bg']} (actuel) · logo light</small></div>
<div class="tile dk"><img src="{LD}" style="width:42mm"><small>#0A0C14 · logo dark</small></div>
<div class="tile nu"><img src="{LD}" style="width:48mm"><small style="color:#fff">#0B1524 · logo dark</small></div>
<div class="tile co"><img src="{LG}matchday-symbol-white.svg" style="width:16mm"><small>corail · symbole blanc ou nuit seul</small></div></div>
<h3>Sur photo</h3><div class="grid2"><div class="tile" style="min-height:44mm;background:{photo}"><div style="background:#fff;border-radius:4px;padding:4mm 5mm"><img src="{L1}" style="width:44mm;display:block"></div><small style="color:#fff">Simulation de photo · logo sur pastille unie : oui</small></div>
<div class="tile" style="min-height:44mm;background:linear-gradient(180deg,rgba(10,12,20,.55),rgba(10,12,20,.9)),{photo}"><img src="{LD}" style="width:44mm"><small style="color:#fff">Simulation · voile sombre sous le logo dark : oui</small></div></div>
<h3>Règles</h3><ul><li>Thème clair : logo <i>light</i>. Thème sombre : logo <i>dark</i>. La tuile nuit ne se pose jamais sur un fond sombre (1,07:1).</li>
<li>Le logo doit atteindre au moins 3:1 avec son fond (élément graphique, WCAG 2.2) ; le nom employé comme texte de moins de 24 px, au moins 4,5:1.</li>
<li>Sur photo : pastille unie ou voile, jamais directement sur une zone texturée.</li></ul>{foot(9)}</div>""")

# 10 don'ts
grad = (f'<svg viewBox="0 0 100 100" style="width:20mm"><defs><linearGradient id="gr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{COR}"/>'
        f'<stop offset="1" stop-color="#6B3FD6"/></linearGradient></defs><path d="{T}" fill="url(#gr)"/><path d="{CL}" fill="#fff"/></svg>')
pages.append(f"""<div class="page"><div class="kick">07 · Usages interdits</div><h2>À ne pas faire</h2>
<p class="lead">Les fichiers livrés sont définitifs : on les redimensionne de façon proportionnelle, on ne les retouche pas.</p>
<div class="grid3" style="margin-top:5mm;gap:6mm 5mm">
{x_item('Déformer, étirer', f'<img src="{L1}" style="width:46mm;height:6mm">')}
{x_item('Faire pivoter', f'<img src="{L1}" style="width:40mm;transform:rotate(-14deg)">')}
{x_item('Recolorer arbitrairement', f'<img src="{L1}" style="width:44mm;filter:hue-rotate(150deg) saturate(2)">')}
{x_item('Ajouter une ombre portée', f'<img src="{L1}" style="width:44mm;filter:drop-shadow(2mm 2mm 1mm rgba(0,0,0,.45))">')}
{x_item('Appliquer un dégradé', grad)}
{x_item('Effet 3D, perspective', f'<img src="{L1}" style="width:44mm;transform:perspective(60mm) rotateY(38deg);filter:drop-shadow(1px 1px 0 #777) drop-shadow(1px 1px 0 #777) drop-shadow(1px 1px 0 #777)">')}
{x_item('Recadrer le symbole', f'<img src="{LG}matchday-symbol.svg" style="width:30mm;margin-left:24mm;margin-top:14mm">')}
{x_item('Fond chargé', f'<div style="position:absolute;inset:0;background:repeating-linear-gradient(45deg,#2D8B57 0 6px,#E0532E 6px 12px,#1C6FD0 12px 18px)"></div><img src="{L1}" style="width:44mm;position:relative">')}
{x_item('Redresser ou changer la police du nom', f'<div style="display:flex;align-items:center;gap:2mm"><img src="{LG}matchday-symbol.svg" style="width:8mm"><span style="font-family:Georgia,serif;font-size:17pt;font-weight:700">MatchDay</span></div>')}
{x_item('Mal orthographier le nom', '<div style="display:flex;align-items:center;gap:2mm"><img src="' + LG + 'matchday-symbol.svg" style="width:8mm"><span style="font-family:Archivo;font-stretch:75%;font-weight:800;font-size:19pt">MATCH-DAY</span></div>')}
{x_item('Emprunter une couleur de championnat', f'<img src="{L1}" style="width:44mm;filter:hue-rotate(-230deg) saturate(1.2)">')}
{x_item('Tuile nuit sur fond sombre', f'<div style="position:absolute;inset:0;background:{K["bg_dark"]}"></div><img src="{L1}" style="width:44mm;position:relative">')}
</div>{foot(10)}</div>""")

# 11 app icon
mk, an = MK['matchday-maskable-icon-512.png'], MK['matchday-pwa-512.png']
pages.append(f"""<div class="page"><div class="kick">08 · Applications</div><h2>Icône d'application</h2>
<p class="lead">Champ nuit plein, deux-points corail, sans texte : l'icône est elle-même la tuile. Le fond est exactement le background_color actuel du manifeste, donc l'écran de démarrage Android s'enchaîne sans rupture. La version <i>maskable</i> réduit le signe pour rester dans la zone sûre (cercle de 40 % de rayon).</p>
<img src="work/mask-test.png" style="width:100%;border-radius:6px;margin-top:4mm">
<p class="muted" style="font-size:8.2pt">Planche générée à partir des PNG livrés. En haut : icône maskable réduite à 192, 96 et 48 px sous masques cercle, squircle, carré arrondi et goutte. En bas : pwa-192 et apple-touch-180 (taille réelle sur la planche source), favicons 48, 32 et 16 px sur fond clair et sombre, puis 16 px agrandi ×8 et 32 px ×4 au plus proche voisin.</p>
<h3>Mesures effectuées</h3><table><tr><th>Fichier</th><th>Pixel corail le plus éloigné du centre</th><th>Limite</th></tr>
<tr><td>matchday-maskable-icon-512.png</td><td>{mk['max_radius_px']} px ({mk['max_radius_pct']} % de la largeur)</td><td>204,8 px (40 %) : conforme</td></tr>
<tr><td>matchday-pwa-512.png (any)</td><td>{an['max_radius_px']} px ({an['max_radius_pct']} %)</td><td>pas destinée au masque ; reste dans le cercle de 40 %</td></tr></table>
<div class="grid4" style="margin-top:5mm;align-items:end;text-align:center;font-size:7.8pt">
<div><img src="{IC}matchday-pwa-192.png" style="width:28mm;border-radius:6.5mm"><br>Écran d'accueil iOS (simulé)</div>
<div><img src="{IC}matchday-maskable-icon-512.png" style="width:28mm;border-radius:50%"><br>Android, masque cercle</div>
<div><div style="background:#DEE1E6;border-radius:3mm 3mm 0 0;padding:2mm 3mm;display:inline-flex;gap:2mm;align-items:center"><img src="{IC}matchday-favicon-16.png" style="width:16px;height:16px">Matchday</div><br>Onglet clair, 16 px</div>
<div><div style="background:#202124;color:#E8EAED;border-radius:3mm 3mm 0 0;padding:2mm 3mm;display:inline-flex;gap:2mm;align-items:center"><img src="{IC}matchday-favicon-16.png" style="width:16px;height:16px">Matchday</div><br>Onglet sombre, 16 px</div></div>{foot(11)}</div>""")

# 12 mockups
pages.append(f"""<div class="page"><div class="kick">08 · Applications</div><h2>Dans l'app</h2>
<p><span class="mock">Maquettes fictives</span> &nbsp;Joueurs, équipes et scores inventés pour l'illustration, aucun logo réel. Ces écrans montrent l'application des couleurs et des polices ; ce ne sont pas des spécifications d'interface.</p>
<div style="display:flex;gap:10mm;justify-content:center;margin-top:6mm">{phone(pron_screen())}{phone(rank_screen(), True)}</div>
<div class="grid2" style="margin-top:6mm;font-size:8.8pt"><div><b>Pronostics, thème clair.</b> En-tête nuit avec le logo dark ; heures et scores en Archivo condensée ; la pastille de championnat garde sa couleur ; l'onglet actif est souligné de corail.</div>
<div><b>Classement, thème sombre.</b> Rangs et points en Archivo à chiffres tabulaires ; la ligne du joueur connecté est marquée par un filet et des chiffres corail.</div></div>{foot(12)}</div>""")

# 13 manifest
pages.append(f"""<div class="page"><div class="kick">09 · Manifeste</div><h2>Fichiers livrés</h2>
<table style="margin-top:3mm"><tr><th>Fichier</th><th>Format</th><th>Dimensions (SVG : viewBox)</th><th>Fond</th><th>Usage</th></tr>{man}</table>
<h3>Intégration PWA (à faire dans le dépôt)</h3><p>Le manifeste actuel référence /icons/icon-192.png, /icons/icon-512.png (any et maskable) et /icons/icon-180.png. Pour adopter cette identité :</p>
<ul><li>icon-192.png ← matchday-pwa-192.png ; icon-512.png (any) ← matchday-pwa-512.png ; icon-180.png ← matchday-apple-touch-icon-180.png.</li>
<li>Ajouter une entrée <i>maskable</i> distincte vers matchday-maskable-icon-512.png.</li>
<li>Favicon : &lt;link rel="icon" href="…/matchday-favicon.svg" type="image/svg+xml"&gt; avec repli PNG 32 et 16 px.</li>
<li>background_color et theme_color : <b>#0B1524 reste</b>, c'est désormais la couleur nuit de la marque.</li></ul>
<div class="note" style="margin-top:4mm">Version 2.0 · décembre 2026, direction « éditorial sport ». Remplace le kit v1.0 (« M monolinéaire ») et le brouillon « bulle de score », archivés dans brand-archive/. Matchday s'écrit toujours avec un M majuscule, sans trait d'union ni slogan.</div>{foot(13)}</div>""")

html = (f'<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Matchday · Guide de marque</title>'
        f'<style>{css}</style></head><body>{"".join(pages)}</body></html>')
Path("guide.html").write_text(html, encoding="utf-8")
G = Path("../brand/03-guide"); G.mkdir(parents=True, exist_ok=True)
pdf("guide.html", G / "matchday-brand-guide.pdf"); print("pdf ok")

# ---- board 2400 x 1600 ----
board = f"""<!doctype html><html><head><meta charset="utf-8"><style>{FONTS}
html,body{{margin:0}} body{{width:2400px;height:1600px;font-family:Inter;color:{NUIT};background:{P['papier']};display:grid;grid-template-columns:1.3fr 1fr;grid-template-rows:auto 1fr;gap:36px;padding:64px;box-sizing:border-box}}
.c{{border-radius:14px;background:#fff;padding:48px;position:relative;box-sizing:border-box}} h3{{{H};font-stretch:85%;margin:0 0 22px;font-size:34px;text-transform:uppercase;letter-spacing:.03em}} small{{font-size:22px;color:{P['ink_soft_aa']};font-weight:500;text-transform:none;letter-spacing:0}}
.sw{{display:flex;gap:16px}} .sw div{{flex:1;height:150px;border-radius:10px;padding:18px;font-weight:700;font-size:22px;display:flex;flex-direction:column;justify-content:flex-end;box-sizing:border-box}}
.lab{{position:absolute;left:28px;bottom:20px;font-size:18px;font-weight:600;opacity:.8}}
</style></head><body>
<div class="c" style="grid-column:1/3;display:flex;align-items:center;justify-content:space-between;padding:56px 80px;background:{NUIT}"><img src="{LD}" style="height:150px"><div style="text-align:right;color:#fff"><div style="{H};font-size:40px;text-transform:uppercase;letter-spacing:.04em">Identité visuelle · v2.0</div><div style="font-size:24px;color:#AEB6C4">Le deux-points : le score, l'heure, le duel.</div></div></div>
<div style="display:grid;grid-template-rows:1fr 1fr;gap:36px">
<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:36px">
<div class="c" style="display:flex;align-items:center;justify-content:center"><img src="{L1}" style="width:320px"><span class="lab">fond clair</span></div>
<div class="c" style="display:flex;align-items:center;justify-content:center"><img src="{IC}matchday-pwa-512.png" style="width:210px;border-radius:46px"><span class="lab">icône PWA</span></div>
<div class="c" style="display:flex;align-items:center;justify-content:center;gap:28px"><img src="{LG}matchday-symbol.svg" style="width:96px"><img src="{IC}matchday-favicon-32.png" style="width:32px"><img src="{IC}matchday-favicon-16.png" style="width:16px"><img src="{LG}matchday-symbol-black.svg" style="width:60px"><span class="lab">symbole, 32 px, 16 px, mono</span></div></div>
<div class="c"><h3>Couleurs <small>· marque</small></h3><div class="sw">
<div style="background:{NUIT};color:#fff">Nuit · connue<span style="font-size:18px;font-weight:500">{NUIT}</span></div>
<div style="background:{COR};color:{NUIT}">Corail · proposition<span style="font-size:18px;font-weight:500">{COR}</span></div>
<div style="background:{P['corail_text']};color:#fff">Corail texte · proposition<span style="font-size:18px;font-weight:500">{P['corail_text']}</span></div>
<div style="background:{P['papier']};border:2px solid #E2E4E9">Papier · proposition<span style="font-size:18px;font-weight:500">{P['papier']}</span></div></div>
<h3 style="margin-top:28px">Championnats <small>· repérage, jamais dans le logo</small></h3><div class="sw">{''.join(f'<div style="background:{v};color:#fff;height:90px;font-size:17px">{k}</div>' for k, v in L.items())}</div></div></div>
<div class="c" style="display:flex;flex-direction:column;justify-content:space-between"><div><h3>Typographies <small>· proposition</small></h3>
<div style="{H};font-size:170px;line-height:1;font-variant-numeric:tabular-nums">2 : 1</div><div style="{H};font-size:48px;margin-top:6px">ARCHIVO · TITRES, SCORES, RANGS</div>
<div style="font-family:Inter;font-size:30px;margin-top:16px">Inter · pronostics, classement, chat, stats, duel</div><div style="margin-top:34px;background:{K["bg_dark"]};padding:22px;border-radius:14px"><div style="display:flex;align-items:center;gap:22px;padding:16px 22px;margin-top:10px;border-radius:10px;background:{K['card_dark']};color:#EEF2F7;box-shadow:none"><b style="{H};font-size:40px;width:30px">1</b><span style="flex:1;font-size:28px;font-weight:600">Inès</span><b style="{H};font-size:40px">142<small style="font-size:16px;color:inherit"> PTS</small></b></div><div style="display:flex;align-items:center;gap:22px;padding:16px 22px;margin-top:10px;border-radius:10px;background:{P['corail_tint_dark']};color:{COR};box-shadow:inset 6px 0 0 {COR}"><b style="{H};font-size:40px;width:30px">2</b><span style="flex:1;font-size:28px;font-weight:600">Karim</span><b style="{H};font-size:40px">137<small style="font-size:16px;color:inherit"> PTS</small></b></div><div style="display:flex;align-items:center;gap:22px;padding:16px 22px;margin-top:10px;border-radius:10px;background:{K['card_dark']};color:#EEF2F7;box-shadow:none"><b style="{H};font-size:40px;width:30px">3</b><span style="flex:1;font-size:28px;font-weight:600">Léa</span><b style="{H};font-size:40px">129<small style="font-size:16px;color:inherit"> PTS</small></b></div><div style="color:#9AA3B2;font-size:16px;margin-top:12px">Maquette fictive · joueurs et points inventés</div></div></div>
<div style="background:{P['papier']};border-left:6px solid {COR};padding:26px 28px;font-size:22px"><b style="{H};font-size:28px;text-transform:uppercase;letter-spacing:.03em">Contrastes mesurés (WCAG 2.2)</b><br>
Nuit sur blanc 18,31:1 · Nuit sur bouton corail 5,75:1<br>Corail texte sur blanc 5,56:1 · Corail sur fond sombre 6,13:1</div></div>
</body></html>"""
Path("board.html").write_text(board, encoding="utf-8")
shot("board.html", 2400, 1600, G / "matchday-brand-board.png"); print("board ok")
