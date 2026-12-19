"""Single source of truth for Matchday v2 geometry and colours."""
# ---- colours -------------------------------------------------------------
KNOWN = {  # values that already exist in the project (public/css/styles.css, manifest.json)
    "bg": "#F5F3FB", "card": "#FFFFFF", "card_soft": "#FAF9FD", "ink": "#2B2640", "ink_soft": "#8B85A3",
    "border_soft": "#ECE9F6", "bg_dark": "#0A0C14", "card_dark": "#121722", "card_soft_dark": "#1A2130",
    "ink_dark": "#EEF2F7", "ink_soft_dark": "#94A3B8", "border_soft_dark": "#2A3142",
    "manifest": "#0B1524",
}
LEAGUES = {"Ligue 1": "#2D8B57", "Premier League": "#6B3FD6", "Liga": "#E0532E", "Serie A": "#1C6FD0",
           "Bundesliga": "#C9701F", "Ligue des champions": "#001959", "Ligue des champions (sombre)": "#6C8CFF"}
PROPOSED = {  # design proposals (v2.0)
    "framboise": "#D21F6A",        # brand accent, light theme
    "framboise_dark": "#FF7AA8",   # brand accent, dark theme
    "framboise_deep": "#A8164F",   # pressed / hover, light theme
    "framboise_tint": "#FCE6EF",   # soft accent surface, light theme
    "framboise_tint_dark": "#2A1320",  # soft accent surface, dark theme
    "signal": "#FFC23D",
    "ink_soft_aa": "#6E6888",      # secondary text that passes 4.5:1 on light surfaces           # secondary accent: highlight dot / badge fill (never text on light)
    "success": "#14806A", "success_dark": "#4FD1B0",
    "warning": "#8F5B00", "warning_dark": "#F5B94A",
    "error": "#C62828", "error_dark": "#FF8A80",
}
# ---- symbol: speech bubble with an italic colon --------------------------
def rrect(x, y, w, h, tl, tr, br, bl):
    return (f"M{x+tl} {y}H{x+w-tr}A{tr} {tr} 0 0 1 {x+w} {y+tr}V{y+h-br}A{br} {br} 0 0 1 {x+w-br} {y+h}"
            f"H{x+bl}A{bl} {bl} 0 0 1 {x} {y+h-bl}V{y+tl}A{tl} {tl} 0 0 1 {x+tl} {y}Z")
def circle(cx, cy, r):
    return f"M{cx-r} {cy}a{r} {r} 0 1 0 {2*r} 0a{r} {r} 0 1 0 {-2*r} 0Z"
def fmt(v): return f"{v:g}"
# master grid 100 x 100: rounded bubble body (0..100 x 0..84) + tail to bottom-left, vertical colon
def bubble(r=30, h=84, tail_x=42, tip=(8, 100), join=(15, 80.5)):
    cy = h - r
    return (f"M{r} 0H{100-r}A{r} {r} 0 0 1 100 {r}V{cy}A{r} {r} 0 0 1 {100-r} {h}H{tail_x}"
            f"Q{tail_x-12} {h+13} {tip[0]} {tip[1]}Q{join[0]+1} {h+6} {join[0]} {join[1]}"
            f"A{r} {r} 0 0 1 0 {cy}V{r}A{r} {r} 0 0 1 {r} 0Z")
SYM = dict(dot=10, dots=((50, 26), (50, 58)), body=dict())
FAV = dict(dot=12.5, dots=((50, 23.5), (50, 60.5)), body=dict(tail_x=46, tip=(6, 100), join=(15, 80.5)))
def holes(g): return " ".join(circle(cx, cy, g["dot"]) for cx, cy in g["dots"])
def symbol_d(g=SYM): return bubble(**g["body"]) + " " + holes(g)
