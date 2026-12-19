#!/usr/bin/env python3
"""Instantiate static webfonts for the brand kit and guide."""
import os
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent
FONTS = ROOT / "fonts"
OUT = ROOT.parent / "brand" / "fonts"
OUT.mkdir(parents=True, exist_ok=True)

def inst(src, axes, name):
    f = TTFont(src)
    inst = instantiateVariableFont(f, axes, inplace=False, updateFontNames=True)
    p = OUT / name
    inst.save(p)
    print("wrote", p.name, p.stat().st_size)

inst(FONTS / "Archivo-VF.ttf", {"wght": 800, "wdth": 100}, "Archivo-ExtraBold.ttf")
inst(FONTS / "Archivo-VF.ttf", {"wght": 700, "wdth": 100}, "Archivo-Bold.ttf")
inst(FONTS / "Inter-VF.ttf", {"wght": 400, "opsz": 14}, "Inter-Regular.ttf")
inst(FONTS / "Inter-VF.ttf", {"wght": 500, "opsz": 14}, "Inter-Medium.ttf")
inst(FONTS / "Inter-VF.ttf", {"wght": 600, "opsz": 14}, "Inter-SemiBold.ttf")
inst(FONTS / "Inter-VF.ttf", {"wght": 700, "opsz": 14}, "Inter-Bold.ttf")
inst(FONTS / "Inter-VF.ttf", {"wght": 800, "opsz": 14}, "Inter-ExtraBold.ttf")
