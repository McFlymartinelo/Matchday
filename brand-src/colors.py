# -*- coding: utf-8 -*-
"""WCAG 2.2 contrast of every recommended pairing + CIEDE2000 distance of the accents to league colours."""
import json
from colorlib import contrast, de2000
from brand_spec import KNOWN as K, PROPOSED as P, LEAGUES as L

pairs = [  # (label, fg, bg, use) use: text | large | ui
    ("Nuit / blanc", K["nuit"], "#FFFFFF", "text"),
    ("Nuit / papier", K["nuit"], P["papier"], "text"),
    ("Nuit / fond lavande actuel", K["nuit"], K["bg"], "text"),
    ("Texte secondaire actuel / blanc", K["ink_soft"], "#FFFFFF", "text"),
    ("Texte secondaire proposé / blanc", P["ink_soft_aa"], "#FFFFFF", "text"),
    ("Texte secondaire proposé / papier", P["ink_soft_aa"], P["papier"], "text"),
    ("Nuit sur bouton corail", K["nuit"], P["corail"], "text"),
    ("Blanc sur bouton corail (à éviter)", "#FFFFFF", P["corail"], "text"),
    ("Corail texte / blanc", P["corail_text"], "#FFFFFF", "text"),
    ("Corail texte / papier", P["corail_text"], P["papier"], "text"),
    ("Corail texte / teinte corail", P["corail_text"], P["corail_tint"], "text"),
    ("Corail / blanc (symbole, logo universel)", P["corail"], "#FFFFFF", "ui"),
    ("Corail / nuit (colon du symbole)", P["corail"], K["nuit"], "ui"),
    ("Succès / blanc", P["success"], "#FFFFFF", "text"),
    ("Avertissement / blanc", P["warning"], "#FFFFFF", "text"),
    ("Erreur / blanc", P["error"], "#FFFFFF", "text"),
    ("Texte sombre / fond sombre", K["ink_dark"], K["bg_dark"], "text"),
    ("Texte sombre / carte sombre", K["ink_dark"], K["card_dark"], "text"),
    ("Texte secondaire sombre / carte sombre", K["ink_soft_dark"], K["card_dark"], "text"),
    ("Corail (texte) / fond sombre", P["corail"], K["bg_dark"], "text"),
    ("Corail (texte) / carte sombre", P["corail"], K["card_dark"], "text"),
    ("Corail / teinte corail sombre", P["corail"], P["corail_tint_dark"], "text"),
    ("Fond sombre sur bouton corail", K["bg_dark"], P["corail"], "text"),
    ("Succès sombre / carte sombre", P["success_dark"], K["card_dark"], "text"),
    ("Avertissement sombre / carte sombre", P["warning_dark"], K["card_dark"], "text"),
    ("Erreur sombre / carte sombre", P["error_dark"], K["card_dark"], "text"),
    ("Tuile nuit / fond sombre (à éviter)", K["nuit"], K["bg_dark"], "ui"),
]
need = {"text": 4.5, "large": 3.0, "ui": 3.0}
rows = []
for lab, fg, bg, use in pairs:
    c = contrast(fg, bg)
    rows.append(dict(label=lab, fg=fg, bg=bg, use=use, ratio=round(c, 2), need=need[use], ok=c >= need[use]))
    print(f"{'OK ' if c >= need[use] else 'NO '} {c:5.2f}  {lab}")
de = {k: round(de2000(P["corail"], v), 1) for k, v in L.items()}
de_nuit = {k: round(de2000(K["nuit"], v), 1) for k, v in L.items()}
extra = {"corail_text vs error": round(de2000(P["corail_text"], P["error"]), 1),
         "corail vs error_dark": round(de2000(P["corail"], P["error_dark"]), 1)}
print("dE corail", de); print("dE nuit", de_nuit); print(extra)
json.dump(dict(pairs=rows, de=de, de_nuit=de_nuit, extra=extra), open("work/colors.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
