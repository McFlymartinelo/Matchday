MATCHDAY — KIT D'IDENTITÉ VISUELLE v2.0 (décembre 2026)
==========================================================

Nom : Matchday (M majuscule, le reste en minuscules, sans trait d'union, sans slogan).
Ce kit remplace le kit v1.0 (« M monolinéaire »), archivé dans brand-archive/v1.0/.


1. CONCEPT : LA BULLE DE SCORE
------------------------------
Une bulle de discussion arrondie (le chat entre amis, la convivialité) porte un
deux-points vertical : le signe qui sépare les buts d'un score (2 : 1) et les heures
des minutes au coup d'envoi (21:00). Les deux points identiques évoquent aussi le
duel entre deux amis. Pas de ballon, trophée, bouclier, étoile ni code de paris.
Silhouette pleine, points évidés : lisible à 16 px, en une seule couleur.


2. CONTENU
----------
01-logos/   (SVG vectoriels, sans police externe, sans image bitmap ; le nom est en tracés)
  matchday-logo-horizontal.svg        viewBox 5176×850   Principal universel, tout framboise #D21F6A, fonds clairs et sombres unis
  matchday-logo-horizontal-light.svg  viewBox 5176×850   Fond clair : symbole #D21F6A, nom #2B2640
  matchday-logo-horizontal-dark.svg   viewBox 5176×850   Fond sombre : symbole #FF7AA8, nom #EEF2F7
  matchday-logo-stacked.svg           viewBox 4317×2252  Empilé universel, framboise
  matchday-symbol.svg                 viewBox 100×100    Symbole seul, framboise
  matchday-symbol-black.svg           viewBox 100×100    Monochrome noir
  matchday-symbol-white.svg           viewBox 100×100    Monochrome blanc
  matchday-favicon.svg                viewBox 100×100    Version simplifiée (points agrandis), onglet de navigateur

02-icons/   (PNG rendus à leur taille native)
  matchday-pwa-192.png                192×192  RGB opaque, fond framboise   manifeste, purpose "any"
  matchday-pwa-512.png                512×512  RGB opaque, fond framboise   manifeste, purpose "any"
  matchday-maskable-icon-512.png      512×512  RGB opaque, fond framboise   manifeste, purpose "maskable"
  matchday-apple-touch-icon-180.png   180×180  RGB opaque, fond framboise   <link rel="apple-touch-icon">
  matchday-favicon-16.png / -32 / -48          RGBA transparent              favicons bitmap

03-guide/
  matchday-brand-guide.pdf            A4, 13 pages
  matchday-brand-board.png            2400×1600, planche synthétique

04-tokens/
  matchday-tokens.css                 Tokens PROPOSÉS, préfixe --md-brand-*, séparés des variables de l'app

README.txt                            ce fichier

Le texte « Matchday » est vectorisé dans les SVG ; il reste sélectionnable ici et dans le guide.


3. COULEURS
-----------
Connues (existent dans public/css/styles.css et public/manifest.json) :
  Fond clair #F5F3FB · Carte #FFFFFF · Carte secondaire #FAF9FD · Texte #2B2640
  Texte secondaire #8B85A3 · Bordure douce #ECE9F6 · Fond sombre #0A0C14
  Carte sombre #121722 · Texte sombre #EEF2F7 · Manifeste #0B1524
  Championnats : Ligue 1 #2D8B57 · Premier League #6B3FD6 · Liga #E0532E
  Serie A #1C6FD0 · Bundesliga #C9701F · Ligue des champions #001959 / #6C8CFF

Propositions de design (v2.0) :
  Framboise             #D21F6A  RGB 210, 31, 106   accent de marque, thème clair
  Framboise sombre      #FF7AA8  RGB 255, 122, 168  accent de marque, thème sombre
  Framboise foncé       #A8164F  RGB 168, 22, 79    survol, appui
  Teinte framboise      #FCE6EF  RGB 252, 230, 239  surface douce, clair
  Teinte framb. sombre  #2A1320  RGB 42, 19, 32     surface douce, sombre
  Signal                #FFC23D  RGB 255, 194, 61   pastille ; jamais du texte sur fond clair
  Texte secondaire AA   #6E6888  RGB 110, 104, 136  texte courant conforme 4,5:1
  Succès #14806A / #4FD1B0 · Avertissement #8F5B00 / #F5B94A · Erreur #C62828 / #FF8A80 (clair / sombre)

Contrastes : tous calculés (WCAG 2.2, script brand-src/colors.py), tableau complet
page 6 du guide. Exemples : blanc sur framboise 5,07:1 ; framboise sur carte 5,07:1 ;
#FF7AA8 sur #0A0C14 8,00:1. Non conforme et signalé : #8B85A3 (existant) en texte
courant, 3,51:1 sur blanc.
Distance au plus proche championnat (CIEDE2000) : Liga, ΔE00 25,4.
CMJN : conversions sRGB → profil « Swop Standard » (RSWOP.icm de Windows),
intention colorimétrique relative (Pillow ImageCms). Framboise 3/99/25/7.
Ce sont des conversions, pas des références Pantone.


4. TYPOGRAPHIES
---------------
Conservées : Baloo 2 (titres, scores, rangs, heures ; 500/600/700, et 800 pour le nom
vectorisé) et Nunito (texte et interface ; 400/600/700/800). Aucun changement de code.
Licence : SIL Open Font License 1.1 (copies des fichiers OFL dans brand-src/fonts/).


5. INTÉGRATION PWA (non effectuée : à faire dans le dépôt)
----------------------------------------------------------
Le manifeste public/manifest.json référence aujourd'hui :
  /icons/icon-192.png (any), /icons/icon-512.png (any ET maskable), /icons/icon-180.png
Pour adopter v2.0 :
  - remplacer icon-192.png par matchday-pwa-192.png, icon-512.png par matchday-pwa-512.png,
    icon-180.png par matchday-apple-touch-icon-180.png ;
  - ajouter une entrée "maskable" distincte vers matchday-maskable-icon-512.png ;
  - favicon : <link rel="icon" href="/icons/matchday-favicon.svg" type="image/svg+xml">
    + repli PNG 32 et 16 px ;
  - background_color / theme_color : #0B1524 peut rester (symbole framboise à 3,61:1).
    PROPOSITION à valider : un theme_color clair #F5F3FB pour le thème clair.
  - PROPOSITION : bulles de chat de l'utilisateur en framboise plutôt qu'en violet
    #6B3FD6 (couleur de la Premier League).


6. VÉRIFICATIONS EFFECTUÉES
---------------------------
  - SVG : XML valide, viewBox présent, aucune balise <text>, <image>, @font-face ni URL externe.
  - PNG : dimensions et mode lus avec Pillow.
  - Icône maskable : pixel blanc le plus éloigné à 164,7 px du centre (32,2 %),
    sous la limite de zone sûre de 204,8 px (40 %).
  - Rendu sous masques cercle, squircle, carré arrondi et goutte, et favicons à 16/32/48 px
    (planche page 11 du guide).
  - PDF : 13 pages (comptage des objets /Page).


7. SOURCES
----------
brand-src/ contient les scripts de génération (Python + Edge headless) : brand_spec.py
(géométrie et couleurs), build_wordmark.py, generate_svgs.py, render_icons.py,
mask_test.py, colors.py, build_guide.py.
