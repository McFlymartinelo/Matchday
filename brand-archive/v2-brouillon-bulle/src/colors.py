"""Compute every recommended pairing's WCAG 2.2 contrast + CIEDE2000 distance accent vs leagues."""
# -*- coding: utf-8 -*-
import json
from colorlib import *
from brand_spec import KNOWN as K, PROPOSED as P, LEAGUES as L
pairs = [  # (label, fg, bg, use) use: text | large | ui
 ("Texte / fond clair", K["ink"], K["bg"], "text"), ("Texte / carte", K["ink"], K["card"], "text"),
 ("Texte secondaire / carte", K["ink_soft"], K["card"], "text"), ("Texte secondaire / fond clair", K["ink_soft"], K["bg"], "text"),
 ("Framboise (texte) / carte", P["framboise"], K["card"], "text"), ("Framboise (texte) / fond clair", P["framboise"], K["bg"], "text"),
 ("Blanc / bouton framboise", "#FFFFFF", P["framboise"], "text"), ("Blanc / framboise foncé", "#FFFFFF", P["framboise_deep"], "text"),
 ("Framboise foncé / teinte framboise", P["framboise_deep"], P["framboise_tint"], "text"),
 ("Encre / signal", K["ink"], P["signal"], "text"),
 ("Succès / carte", P["success"], K["card"], "text"), ("Avertissement / carte", P["warning"], K["card"], "text"), ("Erreur / carte", P["error"], K["card"], "text"),
 ("Symbole framboise / fond clair", P["framboise"], K["bg"], "ui"),
 ("Texte sombre / fond sombre", K["ink_dark"], K["bg_dark"], "text"), ("Texte sombre / carte sombre", K["ink_dark"], K["card_dark"], "text"),
 ("Texte secondaire sombre / carte sombre", K["ink_soft_dark"], K["card_dark"], "text"),
 ("Framboise sombre (texte) / fond sombre", P["framboise_dark"], K["bg_dark"], "text"), ("Framboise sombre (texte) / carte sombre", P["framboise_dark"], K["card_dark"], "text"),
 ("Fond sombre / bouton framboise sombre", K["bg_dark"], P["framboise_dark"], "text"),
 ("Framboise sombre / teinte sombre", P["framboise_dark"], P["framboise_tint_dark"], "text"),
 ("Succès sombre / carte sombre", P["success_dark"], K["card_dark"], "text"), ("Avertissement sombre / carte sombre", P["warning_dark"], K["card_dark"], "text"), ("Erreur sombre / carte sombre", P["error_dark"], K["card_dark"], "text"),
 ("Symbole framboise / fond sombre", P["framboise"], K["bg_dark"], "ui"), ("Logo universel framboise / fond sombre (grand)", P["framboise"], K["bg_dark"], "large"),
 ("Blanc / icône framboise (symbole)", "#FFFFFF", P["framboise"], "ui"), ("Framboise / manifeste #0B1524", P["framboise"], K["manifest"], "ui"),
 ("Signal / carte (à éviter pour du texte)", P["signal"], K["card"], "text"),
]
need = {"text": 4.5, "large": 3.0, "ui": 3.0}
rows = []
for lab, fg, bg, use in pairs:
    c = contrast(fg, bg); rows.append(dict(label=lab, fg=fg, bg=bg, use=use, ratio=round(c, 2), need=need[use], ok=c >= need[use]))
    print(f"{'OK ' if c>=need[use] else 'NO '} {c:5.2f} >= {need[use]}  {lab}  {fg} / {bg}")
de = {k: round(de2000(P["framboise"], v), 1) for k, v in L.items()}
de_d = {k: round(de2000(P["framboise_dark"], v), 1) for k, v in L.items()}
print("dE framboise:", de); print("dE framboise_dark:", de_d)
rgb = {n: hex2rgb(h) for n, h in {**K, **P, **L}.items()}
json.dump(dict(pairs=rows, de=de, de_dark=de_d), open("work/colors.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
