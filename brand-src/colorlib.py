"""Colour maths: WCAG 2.x relative luminance / contrast and CIEDE2000."""
import math

def hex2rgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def _lin(c):
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def lum(h):
    r, g, b = (_lin(c) for c in hex2rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)

def lab(h):
    r, g, b = (_lin(c) for c in hex2rgb(h))
    x = (0.4124564*r + 0.3575761*g + 0.1804375*b) / 0.95047
    y = (0.2126729*r + 0.7151522*g + 0.0721750*b)
    z = (0.0193339*r + 0.1191920*g + 0.9503041*b) / 1.08883
    f = lambda t: t ** (1/3) if t > 216/24389 else (24389/27*t + 16) / 116
    fx, fy, fz = f(x), f(y), f(z)
    return 116*fy - 16, 500*(fx - fy), 200*(fy - fz)

def de2000(h1, h2):
    L1, a1, b1 = lab(h1); L2, a2, b2 = lab(h2)
    C1, C2 = math.hypot(a1, b1), math.hypot(a2, b2)
    Cm = (C1 + C2) / 2
    G = 0.5 * (1 - math.sqrt(Cm**7 / (Cm**7 + 25**7)))
    a1p, a2p = (1+G)*a1, (1+G)*a2
    C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360
    h2p = math.degrees(math.atan2(b2, a2p)) % 360
    dL, dC = L2 - L1, C2p - C1p
    dh = h2p - h1p
    if C1p*C2p == 0: dh = 0
    elif dh > 180: dh -= 360
    elif dh < -180: dh += 360
    dH = 2*math.sqrt(C1p*C2p)*math.sin(math.radians(dh/2))
    Lm, Cmp = (L1+L2)/2, (C1p+C2p)/2
    hs = h1p + h2p
    if C1p*C2p == 0: hm = hs
    elif abs(h1p-h2p) <= 180: hm = hs/2
    else: hm = (hs+360)/2 if hs < 360 else (hs-360)/2
    T = 1 - 0.17*math.cos(math.radians(hm-30)) + 0.24*math.cos(math.radians(2*hm)) \
        + 0.32*math.cos(math.radians(3*hm+6)) - 0.20*math.cos(math.radians(4*hm-63))
    dth = 30*math.exp(-((hm-275)/25)**2)
    Rc = 2*math.sqrt(Cmp**7/(Cmp**7+25**7))
    Sl = 1 + 0.015*(Lm-50)**2/math.sqrt(20+(Lm-50)**2)
    Sc, Sh = 1 + 0.045*Cmp, 1 + 0.015*Cmp*T
    Rt = -math.sin(math.radians(2*dth))*Rc
    return math.sqrt((dL/Sl)**2 + (dC/Sc)**2 + (dH/Sh)**2 + Rt*(dC/Sc)*(dH/Sh))

def hue(h):
    import colorsys
    r, g, b = (c/255 for c in hex2rgb(h)); return colorsys.rgb_to_hls(r, g, b)[0]*360
