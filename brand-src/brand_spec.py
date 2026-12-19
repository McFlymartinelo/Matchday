"""Single source of truth for Matchday v2.0 (direction « éditorial sport ») geometry and colours."""
import math

# ---- colours -------------------------------------------------------------
KNOWN = {  # values that already exist in the project (public/css/styles.css, public/manifest.json)
    "bg": "#F5F3FB", "card": "#FFFFFF", "card_soft": "#FAF9FD", "ink": "#2B2640", "ink_soft": "#8B85A3",
    "border_soft": "#ECE9F6", "bg_dark": "#0A0C14", "card_dark": "#121722", "card_soft_dark": "#1A2130",
    "ink_dark": "#EEF2F7", "ink_soft_dark": "#94A3B8", "border_soft_dark": "#2A3142",
    "nuit": "#0B1524",  # manifest background_color / theme_color, promoted to brand primary
}
LEAGUES = {"Ligue 1": "#2D8B57", "Premier League": "#6B3FD6", "Liga": "#E0532E", "Serie A": "#1C6FD0",
           "Bundesliga": "#C9701F", "Ligue des champions": "#001959", "Ligue des champions (sombre)": "#6C8CFF"}
PROPOSED = {  # design proposals
    "corail": "#FF4F6E",          # brand accent: fills, symbol, accents on dark; text on dark
    "corail_text": "#C8243F",     # coral for text / links on light surfaces
    "corail_tint": "#FFE4E9",     # soft accent surface, light
    "corail_tint_dark": "#2B1520",  # soft accent surface, dark
    "papier": "#F3F4F6",          # neutral light background (optional replacement of lavender #F5F3FB)
    "ink_soft_aa": "#5D6472",     # secondary text passing 4.5:1 on light surfaces
    "success": "#14806A", "success_dark": "#4FD1B0",
    "warning": "#8F5B00", "warning_dark": "#F5B94A",
    "error": "#B42318", "error_dark": "#FF8F80",
}

# ---- symbol: square tile + italic colon (scoreboard separator) -----------
SLANT = 9  # degrees, same as the wordmark
def tile(r=14):
    return (f"M{r} 0H{100-r}A{r} {r} 0 0 1 100 {r}V{100-r}A{r} {r} 0 0 1 {100-r} 100"
            f"H{r}A{r} {r} 0 0 1 0 {100-r}V{r}A{r} {r} 0 0 1 {r} 0Z")
def colon(s=27, gap=9, cx=50, cy=50, slant=SLANT):
    sk = math.tan(math.radians(slant)); out = []
    for y0 in (cy - gap / 2 - s, cy + gap / 2):
        pts = [(cx - s / 2, y0), (cx + s / 2, y0), (cx + s / 2, y0 + s), (cx - s / 2, y0 + s)]
        pts = [(x + sk * (cy - y), y) for x, y in pts]
        out.append("M" + "L".join(f"{x:.2f} {y:.2f}" for x, y in pts) + "Z")
    return " ".join(out)
SYM = dict(r=14, s=27, gap=9, slant=SLANT)
FAV = dict(r=12, s=29, gap=13, slant=6)
def symbol_parts(g=SYM):
    return tile(g["r"]), colon(g["s"], g["gap"], slant=g["slant"])
