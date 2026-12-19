MATCHDAY — KIT D'IDENTITÉ VISUELLE v2.0 « ÉDITORIAL SPORT » (décembre 2026)
=============================================================================

Nom : Matchday (M majuscule, le reste en minuscules, sans trait d'union, sans slogan).
Remplace le kit v1.0 (« M monolinéaire ») et le brouillon « bulle de score », tous deux
archivés dans brand-archive/.


1. CONCEPT : LE DEUX-POINTS
---------------------------
Dans Matchday, tout se joue de part et d'autre d'un deux-points : 2 : 1 au score,
21:00 au coup d'envoi. Le symbole isole ce signe dans une tuile de tableau d'affichage
bleu nuit. Les deux blocs corail identiques évoquent le duel entre amis ; ils sont
penchés à 9°, comme le nom, pour l'élan du jour de match.
Pas de ballon, trophée, bouclier, étoile ni code de paris sportifs.
Lisible à 16 px : deux blocs pleins, aucune ligne fine ; le favicon écarte les blocs.

Choix à valider : le nom est penché par une oblique de 9° appliquée aux tracés
d'Archivo ExtraBold condensée (75 %). C'est un dessin de logo, pas un style d'interface.


2. CONTENU
----------
01-logos/   (SVG vectoriels : aucune police externe, aucune image bitmap ; le nom est en tracés)
  matchday-logo-horizontal.svg        viewBox 4758×925   Principal universel, tout corail #FF4F6E (fonds clairs et sombres unis)
  matchday-logo-horizontal-light.svg  viewBox 4758×925   Fond clair : tuile #0B1524, deux-points #FF4F6E, nom #0B1524
  matchday-logo-horizontal-dark.svg   viewBox 4758×925   Fond sombre : tuile #FF4F6E, deux-points #0B1524, nom #EEF2F7
  matchday-logo-stacked.svg           viewBox 3906×2271  Empilé, fond clair
  matchday-symbol.svg                 viewBox 100×100    Tuile nuit, deux-points corail
  matchday-symbol-black.svg           viewBox 100×100    Monochrome noir, deux-points évidé
  matchday-symbol-white.svg           viewBox 100×100    Monochrome blanc, deux-points évidé
  matchday-favicon.svg                viewBox 100×100    Tuile corail, blocs nuit écartés (lisible sur onglets clairs et sombres)

02-icons/   (PNG rendus à leur taille native)
  matchday-pwa-192.png                192×192  RGB opaque, fond #0B1524   manifeste, purpose "any"
  matchday-pwa-512.png                512×512  RGB opaque, fond #0B1524   manifeste, purpose "any"
  matchday-maskable-icon-512.png      512×512  RGB opaque, fond #0B1524   manifeste, purpose "maskable"
  matchday-apple-touch-icon-180.png   180×180  RGB opaque, fond #0B1524   <link rel="apple-touch-icon">
  matchday-favicon-16.png / -32 / -48          RGBA transparent            favicons bitmap

03-guide/
  matchday-brand-guide.pdf            A4, 13 pages
  matchday-brand-board.png            2400×1600, planche synthétique

04-tokens/
  matchday-tokens.css                 Tokens --md-brand-*, séparés des variables de l'app

README.txt                            ce fichier

Le texte « Matchday » est vectorisé dans les SVG ; il reste sélectionnable ici et dans le guide.


3. COULEURS
-----------
Connues (existent dans le projet) :
  Nuit #0B1524 (manifeste : background_color, theme_color) — devient la couleur principale de la marque
  Fond clair #F5F3FB · Carte #FFFFFF · Carte secondaire #FAF9FD · Texte #2B2640
  Texte secondaire #8B85A3 · Bordure douce #ECE9F6 · Fond sombre #0A0C14 · Carte sombre #121722
  Texte sombre #EEF2F7 · Texte secondaire sombre #94A3B8
  Championnats : Ligue 1 #2D8B57 · Premier League #6B3FD6 · Liga #E0532E · Serie A #1C6FD0
  Bundesliga #C9701F · Ligue des champions #001959 / #6C8CFF

Propositions de design :
  Corail               #FF4F6E  RGB 255, 79, 110   accent : deux-points, boutons (texte nuit), onglet actif, ma ligne
  Corail texte         #C8243F  RGB 200, 36, 63    corail pour texte et liens sur fond clair
  Teinte corail        #FFE4E9  RGB 255, 228, 233  surface douce, clair
  Teinte corail sombre #2B1520  RGB 43, 21, 32     surface douce, sombre
  Papier               #F3F4F6  RGB 243, 244, 246  fond clair neutre, remplacement possible du lavande
  Texte secondaire     #5D6472  RGB 93, 100, 114   texte secondaire conforme 4,5:1
  Succès #14806A / #4FD1B0 · Avertissement #8F5B00 / #F5B94A · Erreur #B42318 / #FF8F80 (clair / sombre)

Contrastes (WCAG 2.2, calculés par brand-src/colors.py ; tableau complet page 6 du guide) :
  nuit sur blanc 18,31:1 · nuit sur bouton corail 5,75:1 · corail texte sur blanc 5,56:1
  corail sur #0A0C14 6,13:1 · logo universel corail sur blanc 3,18:1 (seuil graphique 3:1).
  Non conformes, et signalés comme tels : blanc sur corail (3,18:1, à éviter) ; texte
  secondaire existant #8B85A3 sur blanc (3,51:1) ; tuile nuit sur fond sombre (1,07:1, d'où le logo dark).
Distances CIEDE2000 les plus courtes : corail / Liga 17,5 ; nuit / Ligue des champions 12,2.
Corail texte / erreur : 10,3 → une erreur s'accompagne toujours d'une icône et d'un libellé.
CMJN : conversions sRGB → « Swop Standard » (RSWOP.icm de Windows), intention colorimétrique
relative (Pillow ImageCms) : nuit 5/7/5/99, corail 0/98/62/0, corail texte 6/98/71/9.
Aller-retour mesuré : corail ΔE00 7,9 (moins vif à l'impression), nuit 10,7 (devient un noir neutre).
Ce sont des conversions, pas des références Pantone.


4. TYPOGRAPHIES (proposition : remplacent Baloo 2 et Nunito)
-------------------------------------------------------------
Archivo (variable wdth 62–125, wght 100–900) : titres, scores, rangs, points, heures ;
  800 à largeur 75 %, 700 à 90 % pour les titres de carte ; chiffres tabulaires.
Inter (variable) : texte 400, libellés 500, boutons 600, emphase 700.
Repli : 'Arial Narrow', 'Roboto Condensed', system-ui (titres) ; system-ui, Segoe UI, Roboto (texte).
Licence : SIL Open Font License 1.1 (fichiers OFL-Archivo.txt et OFL-Inter.txt dans brand-src/fonts/).
Coût d'intégration estimé : 1 ligne dans public/index.html (lien Google Fonts) et 41 mentions
de Baloo 2 / Nunito dans public/css/styles.css, à remplacer de préférence par deux variables ;
puis vérification visuelle des titres, scores et boutons sur mobile. Environ une demi-journée.


5. INTÉGRATION PWA (non effectuée : à faire dans le dépôt)
----------------------------------------------------------
Le manifeste public/manifest.json référence aujourd'hui :
  /icons/icon-192.png (any), /icons/icon-512.png (any ET maskable), /icons/icon-180.png
Pour adopter v2.0 :
  - icon-192.png ← matchday-pwa-192.png ; icon-512.png ← matchday-pwa-512.png ;
    icon-180.png ← matchday-apple-touch-icon-180.png ;
  - ajouter une entrée "maskable" distincte vers matchday-maskable-icon-512.png ;
  - favicon : <link rel="icon" href="/icons/matchday-favicon.svg" type="image/svg+xml"> + repli PNG 32 et 16 px ;
  - background_color et theme_color : #0B1524 reste inchangé (c'est la couleur nuit de la marque).
  - PROPOSITION : bulles de chat de l'utilisateur en corail (texte nuit) au lieu du violet
    #6B3FD6, qui est la couleur de la Premier League.


6. VÉRIFICATIONS EFFECTUÉES
---------------------------
  - SVG : XML valide, viewBox présent, aucune balise <text>/<image>, aucune police ni URL externe.
  - PNG : dimensions et mode lus avec Pillow.
  - Icône maskable : pixel corail le plus éloigné à 139,6 px du centre (27,3 %), limite 204,8 px (40 %).
  - Rendu sous masques cercle, squircle, carré arrondi et goutte ; favicons à 16/32/48 px sur fonds
    clair et sombre (planche page 11 du guide).
  - PDF : 13 pages (comptage des objets /Page), chaque page relue en image.


7. SOURCES
----------
brand-src/ : brand_spec.py (géométrie et couleurs), build_wordmark.py, generate_svgs.py,
render_icons.py, mask_test.py, colors.py, build_guide.py, render.py (Edge headless).
