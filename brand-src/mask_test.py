import math, json
from PIL import Image, ImageDraw
ICO = "../brand/02-icons/"
res = {}
for f, n in (("matchday-maskable-icon-512.png", 512), ("matchday-pwa-512.png", 512)):
    im = Image.open(ICO + f).convert("RGB"); px = im.load(); c = n / 2; far = 0
    for y in range(n):
        for x in range(n):
            r, g, b = px[x, y]
            if r > 120 and r - g > 60:  # coral colon pixels (incl. antialiasing) on the nuit field
                far = max(far, math.hypot(x + .5 - c, y + .5 - c))
    res[f] = dict(max_radius_px=round(far, 1), max_radius_pct=round(far / n * 100, 1))
print(res)  # maskable safe zone = circle of radius 40% (W3C)
json.dump(res, open("work/mask.json", "w"))
# test sheet: maskable under circle / squircle / rounded square / teardrop at real sizes + favicons
src = Image.open(ICO + "matchday-maskable-icon-512.png").convert("RGBA")
sheet = Image.new("RGB", (1200, 420), "#F5F3FB"); d = ImageDraw.Draw(sheet)
def masked(size, kind):
    im = src.resize((size, size), Image.LANCZOS); m = Image.new("L", (size * 4, size * 4), 0); md = ImageDraw.Draw(m); S = size * 4
    if kind == "circle": md.ellipse((0, 0, S - 1, S - 1), fill=255)
    elif kind == "rounded": md.rounded_rectangle((0, 0, S - 1, S - 1), radius=S * .22, fill=255)
    elif kind == "squircle": md.rounded_rectangle((0, 0, S - 1, S - 1), radius=S * .38, fill=255)
    elif kind == "drop": md.rounded_rectangle((0, 0, S - 1, S - 1), radius=S * .5, fill=255); md.rectangle((S // 2, S // 2, S - 1, S - 1), fill=255)
    im.putalpha(m.resize((size, size), Image.LANCZOS)); return im
x = 30
for k in ("circle", "squircle", "rounded", "drop"):
    sheet.paste(m := masked(192, k), (x, 30), m); x += 222
# small sizes: 48 / 32 under circle
for s in (96, 48):
    sheet.paste(m := masked(s, "circle"), (x, 30), m); x += s + 20
x = 30
for f, s in (("matchday-pwa-192.png", 192), ("matchday-apple-touch-icon-180.png", 180)):
    im = Image.open(ICO + f).convert("RGBA"); sheet.paste(im, (x, 236 - (s - 180))); x += s + 30
for s in (48, 32, 16):
    im = Image.open(ICO + f"matchday-favicon-{s}.png"); sheet.paste(im, (x, 300), im); x += s + 24
dark = Image.new("RGB", (220, 120), "#0A0C14"); sheet.paste(dark, (x, 240)); xx = x + 20
for s in (48, 32, 16):
    im = Image.open(ICO + f"matchday-favicon-{s}.png"); sheet.paste(im, (xx, 300), im); xx += s + 20
x += 240
for s in (16, 32):  # 8x zoom of the actual pixels
    im = Image.open(ICO + f"matchday-favicon-{s}.png").convert("RGBA"); z = im.resize((128, 128), Image.NEAREST)
    sheet.paste(z, (x, 250), z); x += 148
sheet.save("work/mask-test.png"); print("sheet ok")
