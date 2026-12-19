"""Build guide.html (A4) + board.html, then PDF/PNG via headless Edge."""
import json
from pathlib import Path
from brand_spec import KNOWN as K, PROPOSED as P, LEAGUES as L, symbol_d
from colorlib import hex2rgb
from render import pdf, shot

C = json.load(open("work/colors.json", encoding="utf-8"))
CM = json.load(open("work/cmyk.json"))
MK = json.load(open("work/mask.json"))
LG = "../brand/01-logos/"
IC = "../brand/02-icons/"
FONTS = """@font-face{font-family:'Baloo 2';src:url('fonts/Baloo2.ttf');font-weight:400 800}
@font-face{font-family:'Nunito';src:url('fonts/Nunito.ttf');font-weight:200 1000}"""
SD = symbol_d()


def rgb(h):
    return ", ".join(map(str, hex2rgb(h)))


def chip(name, h, role):
    light = sum(hex2rgb(h)) > 500
    border = "border:1px solid #ECE9F6" if light else ""
    return (f'<div class="chip"><div class="sw" style="background:{h};{border}"></div>'
            f'<div><b>{name}</b><span class="mono">{h} · RGB {rgb(h)}</span><small>{role}</small></div></div>')


def x_item(title, inner):
    return f'<figure class="dont"><div class="dbox">{inner}</div><figcaption><span class="no">✕</span> {title}</figcaption></figure>'


def phone(inner, dark=False):
    return f'<div class="phone{" dk" if dark else ""}"><div class="scr">{inner}</div></div>'


def pron_screen():
    m = [("Ligue 1", L["Ligue 1"], "Sam. 21:00", "Rivière FC", "Olympique Colline", "2", "1", "Pronostic enregistré"),
         ("Liga", L["Liga"], "Dim. 18:30", "Atlético Brume", "Real Sablon", "1", "1", "Pronostic enregistré"),
         ("Serie A", L["Serie A"], "Dim. 20:45", "Calcio Lagune", "Sporting Vallée", "", "", "À saisir")]
    rows = "".join(
        f'<div class="mcard"><div class="mtop"><span class="lg" style="background:{c}">{lg}</span><span class="kt">{t}</span></div>'
        f'<div class="mrow"><span>{a}</span><b class="sc{"" if s1 else " e"}">{s1 or "–"}</b></div>'
        f'<div class="mrow"><span>{b}</span><b class="sc{"" if s2 else " e"}">{s2 or "–"}</b></div><small>{st}</small></div>'
        for lg, c, t, a, b, s1, s2, st in m)
    return (f'<div class="apphd"><img src="{LG}matchday-logo-horizontal-light.svg" height="18"></div>'
            f'<h4>Pronostics</h4><div class="tabs"><span class="on">Journée 17</span></div>{rows}'
            f'')


def rank_screen():
    rows = [("1", "Inès", "142", False), ("2", "Karim", "137", True), ("3", "Léa", "129", False),
            ("4", "Tom", "118", False), ("5", "Jules", "104", False), ("6", "Nora", "97", False)]
    r = "".join(f'<div class="rk{" me" if me else ""}"><b class="pos">{p}</b><span class="av">{n[0]}</span>'
                f'<span class="nm">{n}</span><b class="pt">{pt}<small> pts</small></b></div>' for p, n, pt, me in rows)
    return (f'<div class="apphd"><img src="{LG}matchday-logo-horizontal-dark.svg" height="18"></div>'
            f'<h4>Classement</h4><div class="tabs"><span class="on">Général</span><span>Stats</span><span>Duel</span></div>{r}')


USE = {"text": "texte 4,5", "large": "grand texte 3", "ui": "UI / graphique 3"}
contr = "".join(
    f'<tr><td>{p["label"]}</td><td><span class="dot" style="background:{p["fg"]}"></span>{p["fg"]}</td>'
    f'<td><span class="dot" style="background:{p["bg"]}"></span>{p["bg"]}</td><td class="r">{p["ratio"]:.2f}:1</td>'
    f'<td>{USE[p["use"]]}</td><td class="{"ok" if p["ok"] else "nok"}">{"Conforme" if p["ok"] else "Non conforme"}</td></tr>'
    for p in C["pairs"])
de = "".join(f'<tr><td><span class="dot" style="background:{L[k]}"></span>{k}</td><td>{L[k]}</td>'
             f'<td class="r">{v}</td><td class="r">{C["de_dark"][k]}</td></tr>' for k, v in C["de"].items())

FILES = [
    ("01-logos/matchday-logo-horizontal.svg", "SVG", "5176 × 850", "transparent", "Version principale universelle, tout framboise : fonds clairs et sombres unis"),
    ("01-logos/matchday-logo-horizontal-light.svg", "SVG", "5176 × 850", "transparent", "Fond clair : symbole framboise, nom en encre #2B2640"),
    ("01-logos/matchday-logo-horizontal-dark.svg", "SVG", "5176 × 850", "transparent", "Fond sombre : symbole #FF7AA8, nom #EEF2F7"),
    ("01-logos/matchday-logo-stacked.svg", "SVG", "4317 × 2252", "transparent", "Version empilée universelle (framboise)"),
    ("01-logos/matchday-symbol.svg", "SVG", "100 × 100", "transparent", "Symbole seul, framboise"),
    ("01-logos/matchday-symbol-black.svg", "SVG", "100 × 100", "transparent", "Monochrome noir"),
    ("01-logos/matchday-symbol-white.svg", "SVG", "100 × 100", "transparent", "Monochrome blanc"),
    ("01-logos/matchday-favicon.svg", "SVG", "100 × 100", "transparent", "Simplification pour onglet (points agrandis)"),
    ("02-icons/matchday-pwa-192.png", "PNG", "192 × 192", "framboise", "Manifeste PWA, purpose any"),
    ("02-icons/matchday-pwa-512.png", "PNG", "512 × 512", "framboise", "Manifeste PWA, purpose any"),
    ("02-icons/matchday-maskable-icon-512.png", "PNG", "512 × 512", "framboise", "Manifeste PWA, purpose maskable"),
    ("02-icons/matchday-apple-touch-icon-180.png", "PNG", "180 × 180", "framboise", "apple-touch-icon iOS"),
    ("02-icons/matchday-favicon-16.png, -32, -48", "PNG", "16, 32, 48 px", "transparent", "Favicons bitmap"),
    ("03-guide/matchday-brand-guide.pdf", "PDF", "A4, 13 pages", "—", "Ce guide"),
    ("03-guide/matchday-brand-board.png", "PNG", "2400 × 1600", "fond clair", "Planche synthétique"),
    ("04-tokens/matchday-tokens.css", "CSS", "—", "—", "Tokens proposés, préfixe --md-brand-"),
    ("README.txt", "Texte", "—", "—", "Manifeste, licences, usages, intégration"),
]
man = "".join(f"<tr><td class='mono' style='white-space:nowrap;font-size:7pt'>{a}</td><td>{b}</td><td>{c}</td><td>{d}</td><td>{e}</td></tr>" for a, b, c, d, e in FILES)

css = FONTS + f"""
@page{{size:A4;margin:0}}*{{box-sizing:border-box}}
body{{margin:0;font-family:Nunito,system-ui,sans-serif;color:{K['ink']};font-size:10pt;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}}
.page{{width:210mm;height:297mm;padding:16mm 16mm 14mm;position:relative;overflow:hidden;page-break-after:always;background:#fff}}
.page:last-child{{page-break-after:auto}}
h1,h2,h3,h4{{font-family:'Baloo 2',system-ui,sans-serif;margin:0;line-height:1.1}}
h2{{font-size:26pt;font-weight:800;margin-bottom:2mm}} h3{{font-size:13pt;font-weight:700;margin:5mm 0 2mm}}
.kick{{font-family:'Baloo 2';font-weight:700;color:{P['framboise']};font-size:10pt;letter-spacing:.06em;text-transform:uppercase}}
.lead{{font-size:11.5pt;max-width:160mm}} .muted{{color:{P['ink_soft_aa']}}}
.foot{{position:absolute;bottom:8mm;left:16mm;right:16mm;display:flex;justify-content:space-between;font-size:8pt;color:{P['ink_soft_aa']}}}
.grid2{{display:grid;grid-template-columns:1fr 1fr;gap:6mm}} .grid3{{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm}} .grid4{{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm}}
.tile{{border-radius:14px;padding:7mm;display:flex;align-items:center;justify-content:center;min-height:38mm;position:relative}}
.tile small{{position:absolute;left:4mm;bottom:3mm;font-size:7.5pt;opacity:.85}}
.lt{{background:{K['bg']}}} .wt{{background:#fff;border:1px solid {K['border_soft']}}} .dk{{background:{K['bg_dark']};color:{K['ink_dark']}}} .fr{{background:{P['framboise']};color:#fff}}
.chip{{display:flex;gap:3mm;align-items:center;margin-bottom:2.4mm}} .chip .sw{{width:13mm;height:13mm;border-radius:10px;flex:none}}
.chip b{{display:block;font-family:'Baloo 2';font-size:10.5pt}} .chip small{{display:block;color:{P['ink_soft_aa']};font-size:8pt;line-height:1.3}}
.mono{{font-family:ui-monospace,Consolas,monospace;font-size:8pt;display:block}}
.tag{{display:inline-block;font-family:Nunito;font-size:7.5pt;font-weight:800;padding:.6mm 2.4mm;border-radius:99px;vertical-align:middle;margin-left:1mm;letter-spacing:0;text-transform:none}}
.tk{{background:{K['border_soft']};color:{K['ink']}}} .tp{{background:{P['framboise_tint']};color:{P['framboise_deep']}}}
table{{border-collapse:collapse;width:100%;font-size:8pt}} td,th{{padding:1.2mm 1.6mm;border-bottom:1px solid {K['border_soft']};text-align:left;vertical-align:middle}}
th{{font-family:'Baloo 2';font-weight:700;font-size:8.5pt}} td.r{{text-align:right;font-variant-numeric:tabular-nums;font-weight:700}}
.ok{{color:{P['success']};font-weight:800}} .nok{{color:{P['error']};font-weight:800}}
.dot{{display:inline-block;width:3mm;height:3mm;border-radius:50%;margin-right:1.5mm;vertical-align:-.4mm;border:1px solid rgba(0,0,0,.1)}}
ul{{padding-left:5mm;margin:1mm 0}} li{{margin:.8mm 0}}
.note{{background:{K['bg']};border-radius:12px;padding:4mm 5mm;font-size:9pt}}
.dont{{margin:0}} .dbox{{height:30mm;border-radius:12px;background:{K['bg']};display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative}}
.dont figcaption{{font-size:8.5pt;margin-top:1.5mm;font-weight:700}} .no{{color:{P['error']};font-weight:900}}
.phone{{width:62mm;height:124mm;border-radius:9mm;background:#2B2640;padding:2.2mm;box-shadow:0 2mm 6mm rgba(43,38,64,.15)}}
.phone .scr{{width:100%;height:100%;border-radius:7mm;background:{K['bg']};overflow:hidden;padding:4mm 3.2mm;font-size:7.4pt}}
.phone.dk .scr{{background:{K['bg_dark']};color:{K['ink_dark']}}}
.apphd{{display:flex;align-items:center;margin-bottom:2.5mm}} .scr h4{{font-size:13pt;font-weight:800;margin-bottom:2mm}}
.tabs{{display:flex;gap:1.5mm;margin-bottom:2.5mm}} .tabs span{{padding:.8mm 2.4mm;border-radius:99px;background:#fff;font-weight:700;font-size:6.6pt;color:{P['ink_soft_aa']}}}
.tabs span.on{{background:{P['framboise']};color:#fff}} .dk .tabs span{{background:{K['card_dark']};color:{K['ink_soft_dark']}}} .dk .tabs span.on{{background:{P['framboise_dark']};color:{K['bg_dark']}}}
.mcard{{background:#fff;border-radius:3.5mm;padding:2.2mm 2.8mm;margin-bottom:2mm;box-shadow:0 .4mm 1.4mm rgba(43,38,64,.06)}}
.mtop{{display:flex;justify-content:space-between;align-items:center;margin-bottom:1mm}} .lg{{color:#fff;font-weight:800;font-size:6pt;padding:.3mm 1.8mm;border-radius:99px}}
.kt{{font-family:'Baloo 2';font-weight:700;font-size:8pt}}
.mrow{{display:flex;justify-content:space-between;align-items:center;font-weight:700;margin:.6mm 0}}
.sc{{font-family:'Baloo 2';font-size:10pt;width:7mm;height:6mm;border-radius:1.8mm;background:{P['framboise_tint']};color:{P['framboise_deep']};display:flex;align-items:center;justify-content:center}}
.sc.e{{background:{K['card_soft']};color:{P['ink_soft_aa']};border:1px dashed #CFCAE3}}
.mcard small{{color:{P['ink_soft_aa']};font-size:6.4pt}}
.btn{{background:{P['framboise']};color:#fff;text-align:center;font-weight:800;border-radius:99px;padding:2mm;margin-top:2.5mm}}
.rk{{display:flex;align-items:center;gap:2mm;background:{K['card_dark']};border-radius:3mm;padding:2mm 2.6mm;margin-bottom:1.6mm}}
.rk .pos{{font-family:'Baloo 2';font-size:10pt;width:4mm}} .rk .av{{width:6mm;height:6mm;border-radius:50%;background:{K['card_soft_dark']};display:flex;align-items:center;justify-content:center;font-weight:800;font-size:6.5pt}}
.rk .nm{{flex:1;font-weight:700}} .rk .pt{{font-family:'Baloo 2';font-size:10pt;font-variant-numeric:tabular-nums}} .rk small{{font-size:6pt;color:{K['ink_soft_dark']}}}
.rk.me{{background:{P['framboise_tint_dark']};box-shadow:inset 0 0 0 1px {P['framboise_dark']}}} .rk.me .pos,.rk.me .pt{{color:{P['framboise_dark']}}}
.mock{{font-size:8pt;font-weight:800;color:{P['framboise_deep']};background:{P['framboise_tint']};display:inline-block;padding:.8mm 3mm;border-radius:99px}}
"""


def foot(n):
    return f'<div class="foot"><span>Matchday · Guide de marque v2.0 · décembre 2026</span><span>{n}</span></div>'


L1 = f"{LG}matchday-logo-horizontal-light.svg"
pages = []

# 1 cover
pages.append(f"""<div class="page fr" style="display:flex;flex-direction:column;justify-content:space-between;padding:22mm">
<div class="kick" style="color:#fff;opacity:.9">Guide de marque · v2.0 · décembre 2026</div>
<div><img src="{LG}matchday-symbol-white.svg" style="width:44mm"><h1 style="font-size:64pt;font-weight:800;margin-top:6mm">Matchday</h1>
<p style="font-size:13pt;max-width:120mm">Identité visuelle de l'application de pronostics de football entre amis.</p></div>
<div style="font-size:8.5pt;opacity:.9">Les valeurs marquées « proposition » sont des propositions de design à valider. Le nom s'écrit toujours Matchday.</div></div>""")

# 2 concept
pages.append(f"""<div class="page"><div class="kick">01 · Concept</div><h2>La bulle de score</h2>
<p class="lead">Le symbole réunit deux choses que Matchday fait chaque journée : <b>parler entre amis</b> et <b>attendre le score</b>. Une bulle de discussion arrondie porte un deux-points, le signe qui sépare les buts dans un score (2 : 1) et les heures des minutes au coup d'envoi (21:00).</p>
<div class="grid2" style="margin-top:6mm"><div class="tile lt" style="min-height:70mm"><img src="{LG}matchday-symbol.svg" style="width:48mm"></div>
<div><h3 style="margin-top:0">Signification</h3><ul><li><b>La bulle</b> : le chat de groupe, la convivialité, le chambrage amical.</li>
<li><b>Le deux-points</b> : le score et l'heure du match, au cœur de chaque pronostic.</li><li><b>Deux points identiques</b> : deux amis face à face, le duel.</li></ul>
<h3>Mots-clés</h3><p>Jour de match · entre amis · compétition amicale · clarté · chaleur</p>
<h3>Clichés évités</h3><p>Ni ballon, ni pelouse, ni trophée, ni bouclier, ni étoile, ni maillot. Pas de codes de paris sportifs (vert et or, néons, typographie agressive). Le symbole ne reprend aucun logo de club, de ligue ou de compétition.</p></div></div>
<h3>Pourquoi il reste lisible en petit</h3><ul><li>Une seule silhouette pleine, sans trait fin : à 16 px, la bulle occupe tout le carré et les deux points restent des trous de 3 à 4 px.</li>
<li>Le favicon dédié agrandit les points (rayon 12,5 au lieu de 10 sur une grille de 100) et élargit la queue.</li>
<li>Les points sont évidés : le symbole fonctionne en une seule couleur, sur fond clair comme sombre.</li></ul>
<div class="note" style="margin-top:5mm"><b>Choix de design à valider :</b> le deux-points est vertical. Une première esquisse avec deux points en diagonale a été écartée parce qu'elle évoquait la face « 2 » d'un dé, donc le jeu d'argent.</div>{foot(2)}</div>""")

# 3 logos
pages.append(f"""<div class="page"><div class="kick">02 · Logos</div><h2>Versions</h2>
<p class="lead">Le logo horizontal est la version principale. Le symbole est posé sur la ligne de base et monte jusqu'au haut des ascendantes du « h » et du « d ». Le nom est dessiné d'après Baloo 2 ExtraBold et livré en tracés.</p>
<div class="grid2" style="margin-top:4mm"><div class="tile lt"><img src="{L1}" style="width:72mm"><small>horizontal-light · fond clair</small></div>
<div class="tile dk"><img src="{LG}matchday-logo-horizontal-dark.svg" style="width:72mm"><small>horizontal-dark · fond sombre</small></div>
<div class="tile wt"><img src="{LG}matchday-logo-horizontal.svg" style="width:72mm"><small>horizontal · universel, sur clair</small></div>
<div class="tile dk"><img src="{LG}matchday-logo-horizontal.svg" style="width:72mm"><small>horizontal · universel, sur sombre</small></div>
<div class="tile lt" style="min-height:56mm"><img src="{LG}matchday-logo-stacked.svg" style="width:46mm"><small>stacked · universel</small></div>
<div class="tile lt" style="min-height:56mm;gap:8mm"><img src="{LG}matchday-symbol.svg" style="width:20mm"><img src="{LG}matchday-favicon.svg" style="width:9mm"><img src="{IC}matchday-pwa-192.png" style="width:20mm;border-radius:5mm"><small>symbole · favicon · icône</small></div>
<div class="tile wt" style="min-height:30mm"><img src="{LG}matchday-symbol-black.svg" style="width:16mm"><small>symbol-black</small></div>
<div class="tile" style="background:#2B2640;min-height:30mm"><img src="{LG}matchday-symbol-white.svg" style="width:16mm"><small style="color:#fff">symbol-white</small></div></div>
<h3>Quand utiliser quoi</h3><ul><li><b>Horizontal light / dark</b> : en-tête de l'app, écran de connexion, e-mails, selon le thème affiché.</li>
<li><b>Horizontal universel</b> : quand le fond n'est pas connu d'avance (un seul fichier pour clair et sombre).</li>
<li><b>Empilé</b> : formats carrés ou étroits, écran de démarrage.</li><li><b>Symbole</b> : icône, espaces de moins de 96 px de large.</li><li><b>Monochromes</b> : impression une couleur, gravure, tampon.</li></ul>{foot(3)}</div>""")

# 4 construction
sym_big = (f'<svg viewBox="-14 -8 132 116" style="width:80mm"><defs><pattern id="g" width="10" height="10" patternUnits="userSpaceOnUse">'
           f'<path d="M10 0H0V10" fill="none" stroke="#C9C3DF" stroke-width=".25"/></pattern></defs>'
           f'<rect x="0" y="0" width="100" height="100" fill="url(#g)" stroke="#C9C3DF" stroke-width=".25"/>'
           f'<path d="{SD}" fill="{P["framboise"]}" fill-opacity=".88" fill-rule="evenodd"/>'
           f'<g fill="none" stroke="{K["ink"]}" stroke-width=".4" stroke-dasharray="1.5 1"><circle cx="30" cy="30" r="30"/><circle cx="70" cy="30" r="30"/>'
           f'<circle cx="70" cy="54" r="30"/><circle cx="30" cy="54" r="30"/><line x1="-4" y1="84" x2="104" y2="84"/><line x1="50" y1="-4" x2="50" y2="104"/></g>'
           f'<g font-family="Nunito" font-size="4" fill="{K["ink"]}"><text x="105" y="86">84</text><text x="105" y="101">100</text>'
           f'<text x="62" y="27">r 10</text><text x="62" y="59">r 10</text><text x="-13" y="20">r 30</text></g></svg>')
pages.append(f"""<div class="page"><div class="kick">03 · Construction</div><h2>Grille et protection</h2>
<div class="grid2"><div>{sym_big}<p class="muted" style="font-size:8.5pt">Grille de 100 unités. Corps : rectangle 100 × 84, rayons 30. Queue : deux courbes vers la pointe (8 ; 100). Points : rayon 10, centrés sur x = 50, à y = 26 et y = 58.</p></div>
<div><h3 style="margin-top:0">Zone de protection</h3><p>Autour de tout logo, laisser libre au minimum <b>X = ½ hauteur du symbole</b> (pointillés ci-dessous, à l'échelle). Dans le logo horizontal, l'espace entre symbole et nom vaut 0,30 × la hauteur du symbole.</p>
<div class="tile lt" style="min-height:30mm;padding:0"><div style="outline:1px dashed {P['framboise']};padding:{56*661/5176/2:.2f}mm"><img src="{L1}" style="width:56mm;display:block"></div></div>
<h3>Tailles minimales</h3><table><tr><th>Élément</th><th>Écran</th><th>Impression</th></tr>
<tr><td>Logo horizontal</td><td>96 px de large</td><td>25 mm</td></tr><tr><td>Logo empilé</td><td>64 px de large</td><td>18 mm</td></tr>
<tr><td>Symbole</td><td>24 px</td><td>6 mm</td></tr><tr><td>Favicon (fichier dédié)</td><td>16 px</td><td>—</td></tr></table>
<h3>Alignement</h3><ul><li>Le bas de la bulle (pointe de la queue) est sur la ligne de base du nom.</li><li>Le haut de la bulle s'aligne sur le haut des ascendantes.</li><li>Dans une interface, aligner le bord gauche de la bulle sur la marge du contenu.</li></ul></div></div>
<p class="muted" style="font-size:8.5pt;margin-top:4mm">Zones de protection et tailles minimales sont des recommandations ; les fichiers livrés appliquent exactement les proportions décrites.</p>{foot(4)}</div>""")

# 5 palette
pages.append(f"""<div class="page"><div class="kick">04 · Couleurs</div><h2>Palette</h2>
<p class="lead">Deux familles, jamais mélangées : les valeurs <span class="tag tk">connues</span> existent déjà dans le projet (public/css/styles.css, manifest.json) ; les valeurs <span class="tag tp">proposition</span> sont nouvelles et à valider.</p>
<div class="grid2" style="margin-top:4mm"><div><h3 style="margin-top:0">Marque <span class="tag tp">proposition</span></h3>
{chip('Framboise', P['framboise'], 'Accent de marque, thème clair : symbole, bouton principal, onglet actif')}
{chip('Framboise sombre', P['framboise_dark'], 'Accent de marque, thème sombre')}
{chip('Framboise foncé', P['framboise_deep'], 'Survol, appui ; texte sur teinte framboise')}
{chip('Teinte framboise', P['framboise_tint'], 'Surface d’accent douce, thème clair')}
{chip('Teinte framboise sombre', P['framboise_tint_dark'], 'Surface d’accent douce, thème sombre')}
{chip('Signal', P['signal'], 'Accent secondaire : pastille, mise en avant. Jamais en texte sur fond clair')}
{chip('Texte secondaire accessible', P['ink_soft_aa'], 'Pour le texte courant à la place de #8B85A3 (voir contrastes)')}
<h3>États <span class="tag tp">proposition</span></h3>
<div class="grid2" style="gap:0 4mm">{chip('Succès', P['success'], 'clair')}{chip('Succès', P['success_dark'], 'sombre')}{chip('Avertissement', P['warning'], 'clair')}{chip('Avertissement', P['warning_dark'], 'sombre')}{chip('Erreur', P['error'], 'clair')}{chip('Erreur', P['error_dark'], 'sombre')}</div></div>
<div><h3 style="margin-top:0">Interface <span class="tag tk">connues</span></h3>
{chip('Fond clair', K['bg'], '--bg')}{chip('Carte', K['card'], '--card')}{chip('Carte secondaire', K['card_soft'], '--card-soft')}{chip('Texte', K['ink'], '--ink · encre du nom Matchday')}
{chip('Texte secondaire', K['ink_soft'], '--ink-soft')}{chip('Bordure douce', K['border_soft'], '--border-soft')}{chip('Fond sombre', K['bg_dark'], '--bg, thème sombre')}{chip('Carte sombre', K['card_dark'], '--card, thème sombre')}
{chip('Texte sombre', K['ink_dark'], '--ink, thème sombre')}{chip('Texte secondaire sombre', K['ink_soft_dark'], '--ink-soft, thème sombre')}{chip('Manifeste PWA', K['manifest'], 'background_color, theme_color')}</div></div>
<p class="muted" style="font-size:8pt;margin-top:2mm">Les états sont toujours accompagnés d'une icône ou d'un libellé : l'erreur rouge et la couleur Liga restent proches en teinte.</p>{foot(5)}</div>""")

# 6 contrasts
pages.append(f"""<div class="page"><div class="kick">04 · Couleurs</div><h2>Contrastes mesurés</h2>
<p class="lead">Ratios calculés avec la formule de luminance relative de WCAG 2.2 (script brand-src/colors.py). Seuils : 4,5:1 pour le texte courant, 3:1 pour le grand texte et les éléments d'interface.</p>
<table style="margin-top:3mm"><tr><th>Association</th><th>Avant-plan</th><th>Fond</th><th style="text-align:right">Ratio</th><th>Seuil</th><th>Résultat</th></tr>{contr}</table>
<div class="note" style="margin-top:3mm"><b>À noter :</b> le texte secondaire existant #8B85A3 n'atteint pas 4,5:1 sur blanc ni sur le fond clair ; il reste utilisable pour le grand texte et les icônes sur blanc (3,51:1). La proposition #6E6888 corrige le texte courant. Le framboise #D21F6A sur fond sombre (3,85:1) est réservé au symbole et au logo ; en texte sur fond sombre, utiliser #FF7AA8.</div>{foot(6)}</div>""")

# 7 leagues + cmyk
cm_rows = "".join(f"<tr><td>{n}</td><td>{h}</td><td>{' · '.join(map(str, CM[k]))}</td></tr>"
                  for n, h, k in (('Framboise', P['framboise'], 'framboise'), ('Texte / encre', K['ink'], 'ink'),
                                  ('Signal', P['signal'], 'signal'), ('Fond clair', K['bg'], 'bg')))
lg_tiles = "".join(f'<div style="flex:1;border-radius:10px;height:20mm;background:{v};color:#fff;padding:2mm;font-size:7.5pt;font-weight:800">{k}</div>' for k, v in L.items())
pages.append(f"""<div class="page"><div class="kick">04 · Couleurs</div><h2>Marque et championnats</h2>
<p class="lead">Les couleurs de championnat <span class="tag tk">connues</span> servent au repérage ; elles n'apparaissent jamais dans le logo. Le framboise occupe une zone de teinte qu'aucun championnat n'utilise.</p>
<div style="display:flex;gap:3mm;margin:5mm 0 3mm">{lg_tiles}</div>
<div style="display:flex;gap:3mm;margin-bottom:4mm"><div style="flex:1;border-radius:10px;height:18mm;background:{P['framboise']};color:#fff;padding:3mm;font-weight:800">Framboise · marque</div><div style="flex:1;border-radius:10px;height:18mm;background:{P['framboise_dark']};color:{K['bg_dark']};padding:3mm;font-weight:800">Framboise sombre · marque</div></div>
<h3>Distance perçue (CIEDE2000)</h3><table><tr><th>Championnat</th><th>HEX</th><th style="text-align:right">ΔE00 framboise</th><th style="text-align:right">ΔE00 framboise sombre</th></tr>{de}</table>
<p class="muted" style="font-size:8.5pt">Au-delà d'un ΔE00 de 10, deux couleurs sont nettement différentes. La plus proche est la Liga ({C['de']['Liga']}) : un orange, qui ne se confond pas avec un rose.</p>
<h3>Règles</h3><ul><li>Un championnat garde sa couleur ; la marque ne la remplace jamais.</li><li>Le framboise signale l'action (bouton, onglet actif, ma ligne au classement), jamais une compétition.</li>
<li>Le violet #6B3FD6 sert aujourd'hui aux bulles de chat et à la Premier League. <b>Proposition</b> : passer les bulles de chat au framboise pour lever l'ambiguïté.</li></ul>
<h3>Impression : conversions CMJN</h3><table><tr><th>Couleur</th><th>HEX</th><th>C · M · J · N (%)</th></tr>{cm_rows}</table>
<p class="muted" style="font-size:8pt">Conversions calculées de sRGB vers le profil « Swop Standard » (RSWOP.icm fourni par Windows), intention colorimétrique relative, avec Pillow ImageCms. Ce sont des conversions, pas des références Pantone : faire valider une épreuve par l'imprimeur avec son propre profil.</p>{foot(7)}</div>""")

# 8 typography
pages.append(f"""<div class="page"><div class="kick">05 · Typographies</div><h2>Baloo 2 et Nunito</h2>
<p class="lead">Les deux familles déjà chargées par l'application sont conservées : rondes, chaleureuses, très lisibles en chiffres. Aucune modification de code n'est nécessaire.</p>
<div class="grid2" style="margin-top:4mm"><div class="tile lt" style="display:block;min-height:auto"><div style="font-family:'Baloo 2';font-weight:800;font-size:40pt;line-height:1">Aa 2 : 1</div>
<p><b>Baloo 2</b> : titres, grandes valeurs (scores, points, rangs, heures).<br>Graisses chargées : 500, 600, 700. Le 800 ne sert qu'au nom, livré vectorisé.</p></div>
<div class="tile lt" style="display:block;min-height:auto"><div style="font-family:Nunito;font-weight:800;font-size:40pt;line-height:1">Aa 21:00</div>
<p><b>Nunito</b> : texte courant, formulaires, interface.<br>Graisses : 400 texte, 600 libellés, 700 boutons, 800 emphase.</p></div></div>
<h3>Échelle recommandée (mobile)</h3><table>
<tr><td style="font-family:'Baloo 2';font-weight:700;font-size:22pt">Classement</td><td>Baloo 2 700 · 28 px · titre d'écran</td></tr>
<tr><td style="font-family:'Baloo 2';font-weight:700;font-size:20pt">142 pts</td><td>Baloo 2 700 · 24 à 32 px · valeur clé, chiffres tabulaires</td></tr>
<tr><td style="font-family:'Baloo 2';font-weight:600;font-size:14pt">Mon 11 de saison</td><td>Baloo 2 600 · 18 px · titre de carte</td></tr>
<tr><td style="font-family:Nunito;font-weight:400;font-size:11pt">Saisis tes pronostics avant le coup d'envoi.</td><td>Nunito 400 · 15 à 16 px · texte</td></tr>
<tr><td style="font-family:Nunito;font-weight:700;font-size:10pt">Pronostics · Groupes · Chat · Stats · Duel</td><td>Nunito 700 · 13 px · navigation, libellés</td></tr></table>
<h3>Repli et chiffres</h3><ul><li>Titres : <code>'Baloo 2', ui-rounded, 'SF Pro Rounded', system-ui, sans-serif</code></li>
<li>Texte : <code>'Nunito', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif</code></li>
<li>Scores, points, heures : <code>font-variant-numeric: tabular-nums</code> pour aligner les colonnes.</li></ul>
<h3>Sources et licence</h3><p>Baloo 2 (The Baloo 2 Project Authors, Ek Type) et Nunito (The Nunito Project Authors), fichiers variables téléchargés depuis github.com/google/fonts ; licence SIL Open Font License 1.1 vérifiée dans les fichiers OFL.txt joints (brand-src/fonts/). Usage commercial et modification autorisés, revente seule des polices interdite.</p>{foot(8)}</div>""")

# 9 backgrounds
photo = "linear-gradient(135deg,#7a8a6b,#3e4d5c 40%,#c2a27a 70%,#5b4a6e)"
pages.append(f"""<div class="page"><div class="kick">06 · Fonds et lisibilité</div><h2>Sur quels fonds</h2>
<div class="grid3" style="margin-top:4mm">
<div class="tile lt"><img src="{L1}" style="width:46mm"><small>#F5F3FB · logo light</small></div>
<div class="tile wt"><img src="{L1}" style="width:46mm"><small>#FFFFFF · logo light</small></div>
<div class="tile dk"><img src="{LG}matchday-logo-horizontal-dark.svg" style="width:46mm"><small>#0A0C14 · logo dark</small></div>
<div class="tile" style="background:{K['card_dark']}"><img src="{LG}matchday-logo-horizontal-dark.svg" style="width:46mm"><small style="color:#fff">#121722 · logo dark</small></div>
<div class="tile" style="background:{K['manifest']}"><img src="{LG}matchday-logo-horizontal-dark.svg" style="width:46mm"><small style="color:#fff">#0B1524 · logo dark</small></div>
<div class="tile fr"><img src="{LG}matchday-symbol-white.svg" style="width:18mm"><small>framboise · symbole blanc seul</small></div></div>
<h3>Sur photo</h3><div class="grid2"><div class="tile" style="min-height:44mm;background:{photo}"><div style="background:#fff;border-radius:12px;padding:4mm 5mm"><img src="{L1}" style="width:44mm;display:block"></div><small style="color:#fff">Simulation de photo · logo sur pastille unie : oui</small></div>
<div class="tile" style="min-height:44mm;background:linear-gradient(180deg,rgba(10,12,20,.55),rgba(10,12,20,.9)),{photo}"><img src="{LG}matchday-symbol-white.svg" style="width:16mm"><small style="color:#fff">Simulation · voile sombre sous le symbole blanc : oui</small></div></div>
<h3>Règles</h3><ul><li>Thème clair : logo <i>light</i>. Thème sombre : logo <i>dark</i>. Ne jamais poser le nom encre #2B2640 sur un fond sombre.</li>
<li>Le logo doit atteindre au moins 3:1 avec son fond (élément graphique, WCAG 2.2) ; le nom employé comme texte de moins de 24 px, au moins 4,5:1.</li>
<li>Sur photo : pastille unie ou voile, jamais directement sur une zone texturée. Les points évidés laissent voir le fond : sur photo, préférer la pastille.</li></ul>{foot(9)}</div>""")

# 10 don'ts
grad = (f'<svg viewBox="0 0 100 100" style="width:20mm"><defs><linearGradient id="gr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFC23D"/>'
        f'<stop offset="1" stop-color="#6B3FD6"/></linearGradient></defs><path d="{SD}" fill="url(#gr)" fill-rule="evenodd"/></svg>')
pages.append(f"""<div class="page"><div class="kick">07 · Usages interdits</div><h2>À ne pas faire</h2>
<p class="lead">Les fichiers livrés sont définitifs : on les redimensionne de façon proportionnelle, on ne les retouche pas.</p>
<div class="grid3" style="margin-top:5mm;gap:6mm 5mm">
{x_item('Déformer, étirer', f'<img src="{L1}" style="width:44mm;height:6mm">')}
{x_item('Faire pivoter', f'<img src="{L1}" style="width:40mm;transform:rotate(-14deg)">')}
{x_item('Recolorer arbitrairement', f'<img src="{L1}" style="width:44mm;filter:hue-rotate(150deg)">')}
{x_item('Ajouter une ombre portée', f'<img src="{L1}" style="width:44mm;filter:drop-shadow(2mm 2mm 1mm rgba(0,0,0,.45))">')}
{x_item('Appliquer un dégradé', grad)}
{x_item('Effet 3D, perspective', f'<img src="{L1}" style="width:44mm;transform:perspective(60mm) rotateY(38deg);filter:drop-shadow(1px 1px 0 #555) drop-shadow(1px 1px 0 #555) drop-shadow(1px 1px 0 #555)">')}
{x_item('Recadrer le symbole', f'<img src="{LG}matchday-symbol.svg" style="width:30mm;margin-left:24mm;margin-top:14mm">')}
{x_item('Fond chargé', f'<div style="position:absolute;inset:0;background:repeating-linear-gradient(45deg,#2D8B57 0 6px,#E0532E 6px 12px,#1C6FD0 12px 18px)"></div><img src="{L1}" style="width:44mm;position:relative">')}
{x_item('Changer la police du nom', f'<div style="display:flex;align-items:center;gap:2mm"><img src="{LG}matchday-symbol.svg" style="width:8mm"><span style="font-family:Georgia,serif;font-style:italic;font-size:17pt;font-weight:700">MatchDay</span></div>')}
{x_item('Mal orthographier le nom', '<div style="display:flex;align-items:center;gap:2mm"><img src="' + LG + 'matchday-symbol.svg" style="width:8mm"><span style="font-family:\'Baloo 2\';font-weight:800;font-size:17pt">Match-day</span></div>')}
{x_item('Emprunter une couleur de championnat', f'<img src="{L1}" style="width:44mm;filter:hue-rotate(-190deg) saturate(.9)">')}
{x_item('Contraste insuffisant', f'<div style="position:absolute;inset:0;background:{K["ink"]}"></div><img src="{L1}" style="width:44mm;position:relative">')}
</div>{foot(10)}</div>""")

# 11 app icon
mk = MK['matchday-maskable-icon-512.png']; an = MK['matchday-pwa-512.png']
pages.append(f"""<div class="page"><div class="kick">08 · Applications</div><h2>Icône d'application</h2>
<p class="lead">Fond framboise plein, bulle blanche, sans texte. La version <i>maskable</i> réduit le symbole pour qu'il tienne dans la zone sûre (cercle de 40 % de rayon) quel que soit le masque Android.</p>
<img src="work/mask-test.png" style="width:100%;border-radius:12px;margin-top:4mm">
<p class="muted" style="font-size:8.5pt">Planche générée à partir des PNG livrés. En haut : icône maskable réduite à 192, 96 et 48 px sous masques cercle, squircle, carré arrondi et goutte. En bas : pwa-192 et apple-touch-180 (taille réelle sur la planche source), favicons 48, 32 et 16 px sur fond clair et sombre, puis 16 px agrandi ×8 et 32 px ×4 au plus proche voisin.</p>
<h3>Mesures effectuées</h3><table><tr><th>Fichier</th><th>Pixel blanc le plus éloigné du centre</th><th>Limite</th></tr>
<tr><td>matchday-maskable-icon-512.png</td><td>{mk['max_radius_px']} px ({mk['max_radius_pct']} % de la largeur)</td><td>204,8 px (40 %) : conforme</td></tr>
<tr><td>matchday-pwa-512.png (any)</td><td>{an['max_radius_px']} px ({an['max_radius_pct']} %)</td><td>pas destinée au masque ; reste dans le cercle de 40 %</td></tr></table>
<div class="grid4" style="margin-top:5mm;align-items:end;text-align:center;font-size:8pt">
<div><img src="{IC}matchday-pwa-192.png" style="width:28mm;border-radius:6.5mm"><br>Écran d'accueil iOS (simulé)</div>
<div><img src="{IC}matchday-maskable-icon-512.png" style="width:28mm;border-radius:50%"><br>Android, masque cercle</div>
<div><div style="background:#DEE1E6;border-radius:3mm 3mm 0 0;padding:2mm 3mm;display:inline-flex;gap:2mm;align-items:center"><img src="{IC}matchday-favicon-16.png" style="width:16px;height:16px">Matchday</div><br>Onglet de navigateur, 16 px</div>
<div><div style="background:{K['manifest']};border-radius:4mm;width:28mm;height:28mm;display:inline-flex;align-items:center;justify-content:center"><img src="{LG}matchday-symbol.svg" style="width:13mm"></div><br>Démarrage sur #0B1524</div></div>{foot(11)}</div>""")

# 12 mockups
pages.append(f"""<div class="page"><div class="kick">08 · Applications</div><h2>Dans l'app</h2>
<p><span class="mock">Maquettes fictives</span> &nbsp;Joueurs, équipes et scores inventés pour l'illustration, aucun logo réel. Ces écrans montrent l'application des couleurs et des polices ; ce ne sont pas des spécifications d'interface.</p>
<div style="display:flex;gap:10mm;justify-content:center;margin-top:6mm">{phone(pron_screen())}{phone(rank_screen(), True)}</div>
<div class="grid2" style="margin-top:6mm;font-size:9pt"><div><b>Pronostics, thème clair.</b> Heures de coup d'envoi et scores en Baloo 2 ; la pastille de championnat garde sa couleur ; le framboise ne marque que l'action (onglet actif, score saisi).</div>
<div><b>Classement, thème sombre.</b> Rangs et points en Baloo 2 à chiffres tabulaires ; la ligne du joueur connecté est signalée par la teinte et le contour framboise sombre.</div></div>{foot(12)}</div>""")

# 13 manifest
pages.append(f"""<div class="page"><div class="kick">09 · Manifeste</div><h2>Fichiers livrés</h2>
<table style="margin-top:3mm"><tr><th>Fichier</th><th>Format</th><th>Dimensions (SVG : viewBox)</th><th>Fond</th><th>Usage</th></tr>{man}</table>
<h3>Intégration PWA (à faire dans le dépôt)</h3><p>Le manifeste actuel référence /icons/icon-192.png, /icons/icon-512.png (any et maskable) et /icons/icon-180.png. Pour adopter cette identité :</p>
<ul><li>icon-192.png ← matchday-pwa-192.png ; icon-512.png (any) ← matchday-pwa-512.png ; icon-180.png ← matchday-apple-touch-icon-180.png.</li>
<li>Ajouter une entrée <i>maskable</i> distincte vers matchday-maskable-icon-512.png (aujourd'hui le même fichier sert aux deux usages).</li>
<li>Favicon : &lt;link rel="icon" href="…/matchday-favicon.svg" type="image/svg+xml"&gt; avec repli PNG 32 et 16 px.</li>
<li><b>Proposition</b> : background_color et theme_color peuvent rester #0B1524 (le symbole framboise y atteint 3,61:1). Variante à valider : un theme_color clair #F5F3FB pour le thème clair.</li></ul>
<div class="note" style="margin-top:5mm">Version 2.0 · décembre 2026. Remplace le kit v1.0 (« M monolinéaire »), archivé dans brand-archive/v1.0/. Matchday s'écrit toujours avec un M majuscule, sans trait d'union ni slogan.</div>{foot(13)}</div>""")

html = (f'<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Matchday · Guide de marque</title>'
        f'<style>{css}</style></head><body>{"".join(pages)}</body></html>')
Path("guide.html").write_text(html, encoding="utf-8")
G = Path("../brand/03-guide"); G.mkdir(parents=True, exist_ok=True)
pdf("guide.html", G / "matchday-brand-guide.pdf"); print("pdf ok")

# ---- board 2400 x 1600 ----
board = f"""<!doctype html><html><head><meta charset="utf-8"><style>{FONTS}
html,body{{margin:0}} body{{width:2400px;height:1600px;font-family:Nunito;color:{K['ink']};background:{K['bg']};display:grid;grid-template-columns:1.3fr 1fr;grid-template-rows:auto 1fr;gap:40px;padding:70px;box-sizing:border-box}}
.c{{border-radius:36px;background:#fff;padding:50px;position:relative;box-sizing:border-box}} h3{{font-family:'Baloo 2';margin:0 0 24px;font-size:32px}} small{{font-size:22px;color:{P['ink_soft_aa']};font-weight:600}}
.sw{{display:flex;gap:18px}} .sw div{{flex:1;height:150px;border-radius:24px;padding:18px;font-weight:800;font-size:22px;display:flex;flex-direction:column;justify-content:flex-end;box-sizing:border-box}}
.lab{{position:absolute;left:28px;bottom:20px;font-size:18px;font-weight:700;opacity:.8}}
</style></head><body>
<div class="c" style="grid-column:1/3;display:flex;align-items:center;justify-content:space-between;padding:60px 80px"><img src="{L1}" style="height:150px"><div style="text-align:right"><div style="font-family:'Baloo 2';font-weight:700;font-size:36px">Identité visuelle · v2.0</div><small>La bulle de score : parler entre amis, attendre le score.</small></div></div>
<div style="display:grid;grid-template-rows:1fr 1fr;gap:40px">
<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:40px">
<div class="c" style="background:{K['bg_dark']};display:flex;align-items:center;justify-content:center"><img src="{LG}matchday-logo-horizontal-dark.svg" style="width:300px"><span class="lab" style="color:#fff">fond sombre</span></div>
<div class="c" style="display:flex;align-items:center;justify-content:center"><img src="{IC}matchday-pwa-512.png" style="width:210px;border-radius:48px"><span class="lab">icône PWA</span></div>
<div class="c" style="display:flex;align-items:center;justify-content:center;gap:30px"><img src="{LG}matchday-symbol.svg" style="width:96px"><img src="{IC}matchday-favicon-32.png" style="width:32px"><img src="{IC}matchday-favicon-16.png" style="width:16px"><img src="{LG}matchday-symbol-black.svg" style="width:60px"><span class="lab">symbole, 32 px, 16 px, mono</span></div></div>
<div class="c"><h3>Couleurs <small>· proposition</small></h3><div class="sw">
<div style="background:{P['framboise']};color:#fff">Framboise<span style="font-size:18px">{P['framboise']}</span></div>
<div style="background:{P['framboise_dark']};color:{K['bg_dark']}">Framboise sombre<span style="font-size:18px">{P['framboise_dark']}</span></div>
<div style="background:{P['signal']}">Signal<span style="font-size:18px">{P['signal']}</span></div></div>
<h3 style="margin-top:28px">Interface <small>· connues</small></h3><div class="sw">
<div style="background:{K['ink']};color:#fff">Texte<span style="font-size:18px">{K['ink']}</span></div><div style="background:{K['bg']};border:2px solid {K['border_soft']}">Fond clair<span style="font-size:18px">{K['bg']}</span></div><div style="background:{K['bg_dark']};color:#fff">Fond sombre<span style="font-size:18px">{K['bg_dark']}</span></div><div style="background:{K['manifest']};color:#fff">Manifeste<span style="font-size:18px">{K['manifest']}</span></div></div></div></div>
<div class="c" style="display:flex;flex-direction:column;justify-content:space-between"><div><h3>Typographies <small>· existantes</small></h3>
<div style="font-family:'Baloo 2';font-weight:800;font-size:150px;line-height:1">2 : 1</div><div style="font-family:'Baloo 2';font-weight:700;font-size:44px">Baloo 2 · titres, scores, rangs</div>
<div style="font-family:Nunito;font-size:32px;margin-top:16px">Nunito · pronostics, classement, chat, stats, duel</div></div>
<div style="background:{K['bg']};border-radius:28px;padding:28px;font-size:22px"><b style="font-family:'Baloo 2';font-size:28px">Contrastes mesurés (WCAG 2.2)</b><br>
Blanc sur framboise 5,07:1 · Framboise sur carte 5,07:1<br>#FF7AA8 sur fond sombre 8,00:1 · Texte sur fond clair 13,13:1</div></div>
</body></html>"""
Path("board.html").write_text(board, encoding="utf-8")
shot("board.html", 2400, 1600, G / "matchday-brand-board.png"); print("board ok")
