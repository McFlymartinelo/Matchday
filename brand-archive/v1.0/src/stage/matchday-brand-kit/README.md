# Matchday — Kit d'identité visuelle

**Version 1.0 · Novembre 2026**

Identité complète pour Matchday, application de pronostics sur les cinq grands championnats européens et la Ligue des champions. Le kit contient des fichiers sources vectoriels, des exports PNG aux tailles natives, les polices sous licence libre, le guide de marque en PDF et une planche d'aperçu.

> **Important** : tous les fichiers de ce dossier sont réels et exploitables. Les SVG sont vectoriels, les PNG sont exportés à leur taille native, le guide est un PDF A4 de 15 pages. L'archive `matchday-brand-kit.zip` reprend l'ensemble du dossier.

---

## 1. Le concept

Le symbole est un **M monolinéaire** :

- deux montants verticaux = les deux équipes ;
- un V central = la rencontre ;
- un **point lime** au sommet du montant droit = le score.

Le point n'est pas un ballon. C'est le signal : le résultat, l'action, la progression. Le signe ne dépend d'aucun cliché football (ballon, pelouse, trophée) et reste lisible dès 16 px.

Le nom s'écrit toujours **Matchday** — M majuscule, le reste en minuscules, sans slogan, sans trait d'union.

---

## 2. Arborescence

```text
brand/
├── matchday-brand-guide.pdf          Guide de marque, A4, 15 pages
├── matchday-brand-board.png          Planche d'aperçu, 2400 × 1600 px
├── matchday-brand-kit.zip            Archive complète du kit
├── README.md                         Ce fichier
├── index.html                        Galerie de téléchargement locale
│
├── logos/
│   ├── matchday-logo-horizontal.svg
│   ├── matchday-logo-horizontal-dark.svg
│   ├── matchday-logo-horizontal-mono-black.svg
│   ├── matchday-logo-horizontal-mono-white.svg
│   ├── matchday-logo-horizontal.png            (2400 px de large, fond transparent)
│   ├── matchday-logo-horizontal-dark.png       (2400 px de large, fond transparent)
│   ├── matchday-logo-stacked.svg
│   ├── matchday-logo-stacked-dark.svg
│   ├── matchday-logo-stacked-mono-black.svg
│   ├── matchday-logo-stacked-mono-white.svg
│   ├── matchday-logo-stacked.png               (1200 px de large, fond transparent)
│   ├── matchday-logo-stacked-dark.png          (1200 px de large, fond transparent)
│   ├── matchday-wordmark.svg
│   ├── matchday-wordmark-dark.svg
│   ├── matchday-wordmark-mono-black.svg
│   ├── matchday-wordmark-mono-white.svg
│   ├── matchday-symbol.svg
│   ├── matchday-symbol-dark.svg
│   ├── matchday-symbol-mono-black.svg
│   ├── matchday-symbol-mono-white.svg
│   ├── matchday-symbol.png                     (1024 × 1024, fond transparent)
│   ├── matchday-symbol-dark.png                (1024 × 1024, fond transparent)
│   ├── matchday-symbol-mono-black.png          (1024 × 1024, fond transparent)
│   └── matchday-symbol-mono-white.png          (1024 × 1024, fond transparent)
│
├── icons/
│   ├── matchday-app-icon.svg
│   ├── matchday-app-icon.png                   1024 × 1024, opaque
│   ├── matchday-app-icon-maskable.svg
│   ├── matchday-app-icon-maskable.png          1024 × 1024, opaque
│   ├── matchday-app-icon-512.png               512 × 512, opaque
│   ├── matchday-app-icon-192.png               192 × 192, opaque
│   ├── matchday-app-icon-180.png               180 × 180, opaque (iOS)
│   ├── matchday-favicon.svg                    64 × 64, coins transparents
│   ├── matchday-favicon-48.png                 48 × 48, transparent
│   ├── matchday-favicon-32.png                 32 × 32, transparent
│   ├── matchday-favicon-16.png                 16 × 16, transparent
│   └── matchday-favicon.ico                    ICO multi-résolution (16 → 256)
│
└── fonts/
    ├── Archivo-ExtraBold.ttf
    ├── Archivo-Bold.ttf
    ├── Inter-Regular.ttf
    ├── Inter-Medium.ttf
    ├── Inter-SemiBold.ttf
    ├── Inter-Bold.ttf
    ├── Inter-ExtraBold.ttf
    ├── fonts.css
    ├── OFL-Archivo.txt
    └── OFL-Inter.txt
```

---

## 3. Quelle version utiliser ?

| Contexte | Fichier |
|---|---|
| En-tête web, navigation, signature, document | `matchday-logo-horizontal.svg` |
| Même usage sur fond sombre | `matchday-logo-horizontal-dark.svg` |
| Splash screen, format carré, réseau social | `matchday-logo-stacked.svg` |
| Icône d'application | `matchday-app-icon.png` (iOS) · `matchday-app-icon-192.png` / `-512.png` (Android, PWA) |
| Icône Android maskable | `matchday-app-icon-maskable.png` |
| Favicon | `matchday-favicon.svg` (+ PNG/ICO pour les navigateurs anciens) |
| Avatar, marqueur, chargement | `matchday-symbol.svg` |
| Impression 1 couleur, gravure | `matchday-logo-*-mono-black.svg` ou `-mono-white.svg` |
| Fond transparent | tous les `.svg` et les PNG de `logos/` (alpha) |

**Règles rapides**

- Ne jamais recomposer le logo à partir du symbole et du nom : utiliser les lockups fournis.
- Le logotype est converti en courbes ; aucune police n'est nécessaire pour l'afficher.
- Le point reste **lime** dans les versions couleur, **noir ou blanc** dans les versions monochromes.
- Zone de protection : `x = 25 % de la hauteur du symbole` sur les quatre côtés.
- Tailles minimales : symbole 16 px / 6 mm ; horizontal 120 px / 40 mm ; empilé 96 px / 32 mm.
- L'icône d'application est **opaque** (exigence iOS). Les PNG du symbole sont transparents.

---

## 4. Palette

| Couleur | HEX | RGB | CMJN* | Rôle |
|---|---|---|---|---|
| Encre | `#0B1220` | 11 18 32 | 66 44 0 87 | Texte, fonds sombres |
| Vert profond | `#0F4D3A` | 15 77 58 | 81 0 25 70 | Marque, navigation active |
| Signal lime | `#C8F53C` | 200 245 60 | 18 0 76 4 | Point, CTA unique, leader |
| Craie | `#F7F4EC` | 247 244 236 | 0 1 4 3 | Fond clair principal |
| Ardoise | `#5B6B7C` | 91 107 124 | 27 14 0 51 | Texte secondaire |
| Vert 500 | `#1B7A5A` | 27 122 90 | 78 0 26 52 | Support interactif |
| Lime 200 | `#E4FF9B` | 228 255 155 | 11 0 39 0 | Surfaces teintées |
| Blanc | `#FFFFFF` | 255 255 255 | 0 0 0 0 | Surfaces |

\* Conversion directe RVB → CMJN, sans profil ICC. Pour l'offset, convertir avec le profil du prestataire (FOGRA39 / ISO Coated v2) et valider un BAT.

**Contrastes WCAG 2.1 (valeurs exactes)** : Encre/Craie 17,03:1 · Encre/Blanc 18,72:1 · Craie/Vert 8,92:1 · Blanc/Vert 9,80:1 · Lime/Encre 14,78:1 · Encre/Lime 14,78:1 · Ardoise/Craie 4,98:1 · Ardoise/Encre 3,42:1 (AA large seulement) · Lime/Craie 1,15:1 (échec) · Lime/Blanc 1,20:1 (échec).

Le lime est une couleur de signal : jamais du texte sur fond clair. Un seul élément lime par écran.

---

## 5. Typographie

| Famille | Graisses | Usage | Licence |
|---|---|---|---|
| **Archivo** | 800, 700 | Titres, logotype, chiffres clés | SIL OFL 1.1 |
| **Inter** | 400, 500, 600, 700, 800 | Interface, corps, scores, classements | SIL OFL 1.1 |

- Logotype : Archivo ExtraBold 800, interlettrage **−3 %**, converti en courbes.
- Chiffres tabulaires obligatoires pour les scores et classements : `font-variant-numeric: tabular-nums`.
- Échelle recommandée : Display 40/44 px · H1 28/32 px · H2 20/24 px · H3 16/22 px · Corps 15/22 px (min. 14 px) · Libellé 12/16 px · Donnée 14/18 px.
- Fichiers locaux : `fonts/*.ttf` + `fonts/fonts.css`.
- Sources : [Google Fonts — Archivo](https://fonts.google.com/specimen/Archivo) · [Google Fonts — Inter](https://fonts.google.com/specimen/Inter).

---

## 6. Spécifications du symbole

| Propriété | Valeur |
|---|---|
| ViewBox | `0 0 120 120` |
| Trait du M | 18 u, bouts et jonctions ronds |
| Point | cercle plein, `r = 11 u`, centre `(100, 15)` |
| Vide | 3 u entre le point et le montant |
| Chasse du M | 80 u |
| Hauteur du M | 62 u |
| Grille de construction | 10 × 10 u |
| Espace libre | 25 % de la hauteur |
| Taille minimale | 16 px écran / 6 mm imprimé |

**Lockup horizontal** : symbole 100 u de haut, capitale du nom 54 u, écart 28 u. ViewBox 506,5 × 116 (avec 8 u de marge).
**Lockup empilé** : symbole 90 u, capitale 44 u, écart 20 u. ViewBox 316,9 × 189,1 (avec 8 u de marge).

**Icône** : 1024 × 1024, fond `#0F4D3A`, contenu 560 px (standard) ou 500 px (maskable). Carré de sécurité 66 % (676 px), cercle de sécurité 80 % (819 px).
**Favicon** : viewBox 64 × 64, tuile verte `r = 14`, M trait 8, point `r = 5,5`.

---

## 7. Utilisation dans l'application

```html
<!-- Logo horizontal -->
<img src="/brand/logos/matchday-logo-horizontal.svg" alt="Matchday" width="160">

<!-- Favicon -->
<link rel="icon" href="/brand/icons/matchday-favicon.svg" type="image/svg+xml">
<link rel="alternate icon" href="/brand/icons/matchday-favicon.ico">

<!-- PWA / iOS -->
<link rel="apple-touch-icon" href="/brand/icons/matchday-app-icon-180.png">
```

```css
@import url('/brand/fonts/fonts.css');
:root {
  --md-ink: #0B1220;
  --md-green: #0F4D3A;
  --md-lime: #C8F53C;
  --md-cream: #F7F4EC;
  --md-slate: #5B6B7C;
}
body { font-family: 'Inter', sans-serif; }
h1, h2, .display { font-family: 'Archivo', sans-serif; font-weight: 800; }
```

Dans le manifest PWA, déclarer au minimum :

```json
"icons": [
  { "src": "/brand/icons/matchday-app-icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
  { "src": "/brand/icons/matchday-app-icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
  { "src": "/brand/icons/matchday-app-icon-maskable.png", "sizes": "1024x1024", "type": "image/png", "purpose": "maskable" }
]
```

---

## 8. Vérification des livrables

- [x] 19 fichiers SVG (logos, lockups, symboles, wordmarks, icônes, favicon)
- [x] 17 fichiers PNG (logos, symboles, icônes, favicons, planche)
- [x] 1 fichier ICO multi-résolutions
- [x] 1 guide PDF A4 de 15 pages
- [x] 1 planche d'aperçu PNG 2400 × 1600
- [x] 7 fichiers TTF + 2 licences OFL + `fonts.css`
- [x] Archive ZIP avec l'arborescence complète

Le guide PDF reprend exactement les fichiers, couleurs, dimensions et règles décrits dans ce README. Les fichiers sont également accessibles depuis `index.html`.
