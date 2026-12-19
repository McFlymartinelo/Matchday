# Brief — Identité visuelle MATCHDAY

## Mission

Tu es directeur artistique et designer de marque. Conçois une identité visuelle cohérente et livrable pour **Matchday**, une application web de pronostics de football entre amis, installable comme PWA et utilisée surtout au téléphone, aussi sur ordinateur.

Tu n'as accès ni au dépôt de code ni aux fichiers existants. Toutes les informations nécessaires sont dans ce brief. Ne prétends pas avoir inspecté le code, testé une intégration ou vérifié des fichiers que tu n'as pas reçus.

Produis un système de marque directement exploitable : logo vectoriel, déclinaisons utiles, icônes PWA, guide de marque et instructions d'intégration. Si ton environnement ne permet pas de créer certains fichiers, dis-le et fournis le meilleur livrable réellement disponible.

> Note pour le propriétaire du projet : un premier kit existe déjà dans `brand/` (symbole « M monolinéaire » avec point lime, version 1.0). Si ce brief sert à le **refaire**, précise-le à l'outil de design. S'il sert à le **faire évoluer**, joins `brand/README.md`. Voir la section « Point à trancher » en fin de document.

## Le produit

Matchday permet à un groupe d'amis de :

- créer des **groupes privés** et choisir les championnats suivis : Ligue 1, Ligue des champions, Premier League, Liga, Serie A, Bundesliga ;
- saisir des **pronostics** de matchs avec un barème configurable (3/2/1 points) ;
- parier sur le **vainqueur de saison** de chaque championnat et de la Ligue des champions ;
- composer **Mon 11 de saison** (équipe type) ;
- suivre le **classement général**, les **stats**, un **duel** entre joueurs et le **chat de groupe** ;
- recevoir des **rappels** (matin des journées, environ 1 h avant le match) par notification push.

Les scores, matchs et classements sont synchronisés automatiquement depuis un fournisseur de données. Aucune mise d'argent n'est en jeu : c'est un jeu entre amis.

L'application est en français, avec un thème clair par défaut et un thème sombre. Elle est auto-hébergée, privée, et son public est un cercle d'amis, pas le grand public.

L'identité doit exprimer **l'énergie du jour de match, la convivialité, la compétition amicale et la clarté**. Elle doit mettre scores, points, rangs et heures de coup d'envoi au premier plan, sans que la décoration passe avant l'usage.

## Direction visuelle existante à respecter

L'interface actuelle est **ronde, chaleureuse et lisible** :

- surfaces claires, cartes blanches aux coins arrondis, ombres très douces ;
- fond lavande très clair en thème clair, fond bleu-nuit en thème sombre ;
- une couleur de repère **par championnat** (voir plus bas) ;
- titres en Baloo 2, texte en Nunito.

Principes :

- formes simples, hiérarchie claire, détails mesurés ;
- scores, points et classements en évidence ;
- version réellement lisible en thème sombre ;
- pas de contenu fictif présenté comme réel.

Évite les clichés du football : ballon réaliste, pelouse, trophée, bouclier de club, chaussure, maillot, étoiles de champion, effets de stade, typographie « sport agressif » ou « casino / paris ». L'identité ne doit ressembler ni à un site de paris sportifs ni à un club existant. N'utilise aucun logo de club, de ligue ou de compétition.

## Nom et ton

- Le nom s'écrit **Matchday** (M majuscule, reste en minuscules, sans trait d'union). Si tu proposes un wordmark en capitales, signale-le comme un choix de design à valider.
- N'invente pas de slogan ni de baseline.
- Ton : amical, clair, un peu joueur, jamais agressif ni technique.
- Libellés réels à réutiliser (n'en invente pas d'autres) : pronostics, classement, groupes, chat, stats, duel, Mon 11 de saison, vainqueur de saison.
- N'invente ni fonctionnalité ni nom d'écran.

## Couleurs

**Valeurs connues (existantes dans le projet) :**

| Rôle | Valeur |
|---|---|
| Fond clair | `#F5F3FB` |
| Carte | `#FFFFFF` |
| Carte secondaire | `#FAF9FD` |
| Texte | `#2B2640` |
| Texte secondaire | `#8B85A3` |
| Bordure douce | `#ECE9F6` |
| Fond sombre | `#0A0C14` |
| Carte sombre | `#121722` |
| Texte sombre | `#EEF2F7` |
| Ligue 1 | `#2D8B57` |
| Premier League | `#6B3FD6` |
| Liga | `#E0532E` |
| Serie A | `#1C6FD0` |
| Bundesliga | `#C9701F` |
| Ligue des champions | `#001959` (clair) / `#6C8CFF` (sombre) |
| `background_color` et `theme_color` du manifeste PWA | `#0B1524` |

Le violet Premier League (`#6B3FD6`) sert aussi de couleur des bulles de chat : c'est de fait la couleur d'interaction de l'application, mais ce n'est pas formellement défini comme accent de marque.

**Ce que tu dois proposer :**

- un **accent de marque** distinct des couleurs de championnat, afin qu'il ne soit jamais confondu avec elles ;
- éventuellement une couleur d'accent secondaire (point de score, signal) ;
- les couleurs d'état (succès, avertissement, erreur) si elles manquent ;
- des valeurs sombres cohérentes pour tout ce qui n'est pas déjà défini.

Toute valeur nouvelle est marquée **proposition de design**, avec son code HEX et RGB exact. Distingue clairement connues et proposées. Ne déduis pas de valeurs à partir des autres.

Les couleurs de championnat servent au repérage, pas à la marque : le logo ne doit pas en emprunter une qui favorise un championnat.

Vérifie les contrastes de toutes les associations texte/fond recommandées selon **WCAG 2.2** (4.5:1 pour le texte courant, 3:1 pour le grand texte et les éléments d'interface). Ne présente pas un ratio comme mesuré si tu ne l'as pas calculé.

Pour l'impression, donne des conversions CMJN uniquement en précisant profil et méthode, et présente-les comme des conversions. N'invente pas de référence Pantone.

## Typographies

Polices actuellement chargées depuis Google Fonts :

- **Baloo 2** (500, 600, 700) pour les titres, grandes valeurs et le nom ;
- **Nunito** (400, 600, 700, 800) pour le texte courant, les formulaires et l'interface.

Deux options sont acceptables, à toi de choisir et de justifier :

1. conserver ces deux familles (aucune modification de code nécessaire) ;
2. proposer un autre couple gratuit (Google Fonts, licence libre), en indiquant le coût d'intégration.

Dans les deux cas : graisses recommandées, fallbacks système, aucune police payante.

Le wordmark peut être dessiné en vectoriel. Les SVG livrés ne doivent pas dépendre d'une police installée. Si le texte est converti en tracés, garde **Matchday** sélectionnable dans le guide et le README.

## Symbole et wordmark

Crée un symbole distinctif, simple, reconnaissable à 16 px. Une seule idée forte, liée au jour de match, au duel entre amis, au score ou au classement.

Le symbole doit :

- fonctionner seul et avec le wordmark ;
- être lisible sur fond clair et sur fond sombre ;
- exister en couleur et en monochrome ;
- rester reconnaissable en icône d'application ;
- être construit comme un vrai vecteur, pas par vectorisation automatique d'une image générée.

À éviter : ballon, filet, sifflet, trophée, bouclier, couronne, étoile, silhouettes de joueurs, chiffres de score comme décor, détails fins.

Présente brièvement le concept, sa signification, et pourquoi il reste lisible en petit.

## Déclinaisons à produire

Chaque livrable est nommé explicitement. Les fichiers séparés ne sont pas remplacés par une planche d'aperçu.

### Logos SVG

1. `matchday-logo-horizontal.svg` — version principale
2. `matchday-logo-horizontal-light.svg` — pour fond clair
3. `matchday-logo-horizontal-dark.svg` — pour fond sombre
4. `matchday-logo-stacked.svg` — version empilée
5. `matchday-symbol.svg` — symbole seul
6. `matchday-symbol-black.svg` et `matchday-symbol-white.svg` — monochromes
7. `matchday-favicon.svg` — simplification pour petites tailles

Chaque SVG a un `viewBox` propre, ne charge aucune police externe et ne contient aucune image bitmap. Pas de variantes redondantes.

### Icônes PWA

- `matchday-pwa-192.png` — 192 × 192
- `matchday-pwa-512.png` — 512 × 512
- `matchday-maskable-icon-512.png` — 512 × 512, zone sûre pour masque Android
- `matchday-apple-touch-icon-180.png` — 180 × 180
- `matchday-favicon-16.png`, `-32.png`, `-48.png`

Fond plein, symbole dans la zone sûre centrale, sans texte, testé aux dimensions réelles et sous masque circulaire et arrondi.

Tu n'as pas accès au dépôt : ne dis pas que ces fichiers remplacent les icônes existantes. Dans le README, indique quelles références du manifeste PWA seraient à mettre à jour. Pour information, le manifeste actuel référence `/icons/icon-192.png`, `/icons/icon-512.png` (en `any` et `maskable`) et `/icons/icon-180.png`, avec `background_color` et `theme_color` à `#0B1524`. Si tu proposes d'autres valeurs, signale-les comme telles.

### Guide et fichiers d'intégration

- `matchday-brand-board.png` — planche synthétique
- `matchday-brand-guide.pdf` — guide concis, 8 à 16 pages
- `matchday-tokens.css` — seulement si des tokens nouveaux sont nécessaires, clairement séparés de ceux de l'application
- `README.txt` — manifeste, licences, usages, intégration

## Guide de marque — contenu obligatoire

1. **Concept** : intention, mots-clés, symbole, clichés évités, lisibilité en petit.
2. **Logos** : usages horizontal, empilé, symbole, favicon ; variantes claire, sombre, monochrome.
3. **Couleurs** : rôle, HEX, RGB ; valeurs connues séparées des propositions ; contrastes mesurés ; associations recommandées ; place des couleurs de championnat par rapport à la marque.
4. **Typographies** : familles, graisses, usages, fallbacks, sources et licence si vérifiées.
5. **Construction** : grille, zone de protection, tailles minimales, alignement (recommandations).
6. **Fonds et lisibilité** : thèmes clair et sombre ; usage sur photo ; contrastes requis.
7. **Usages interdits** : déformation, rotation, recoloration arbitraire, ombre décorative, dégradé, effet 3D, recadrage, fond chargé. Illustrés.
8. **Applications réalistes** : icône PWA, aperçu d'écran de pronostics, classement de groupe. Exemples fictifs clairement identifiés comme maquettes, avec des noms de joueurs et des scores inventés, **sans** vrais logos de clubs. Les maquettes évoquent une app mobile entre amis, pas une affiche ni un site de paris.
9. **Manifeste** : nom, format, dimensions, fond et usage de chaque fichier réellement livré.

## Livraison et vérification

- Si possible, livre `matchday-brand-kit.zip` avec `01-logos/`, `02-icons/`, `03-guide/`, `04-tokens/` et `README.txt`, plus les fichiers individuels.
- Vérifie les SVG et les dimensions des images avec les moyens réellement disponibles.
- Indique le nombre de pages du PDF et le contenu de l'archive seulement si tu les as vérifiés.
- Termine par un tableau : fichier, créé ou non, format, dimensions, vérification effectuée.
- Si un format ou une vérification n'est pas disponible, dis-le et propose le livrable réellement obtenu.

## Critères d'acceptation

- L'identité correspond à une application conviviale de pronostics entre amis, lisible et contemporaine.
- Matchday est toujours correctement orthographié ; aucun slogan inventé.
- L'accent de marque est distinct des couleurs de championnat, avec un thème sombre cohérent.
- Valeurs connues et propositions ne sont jamais confondues.
- Le symbole est lisible sur mobile et dans une icône masquée.
- Les contrastes sont calculés avant d'être annoncés conformes.
- Aucun logo de club, de ligue ou de compétition n'est utilisé ni imité.
- Les SVG n'ont ni police externe ni bitmap intégré.
- Les maquettes n'ajoutent aucune fonctionnalité fictive présentée comme existante.
- Guide, README et fichiers livrés sont cohérents entre eux.

## Point à trancher avant d'envoyer ce brief

Le dépôt contient déjà `brand/` (kit v1.0, novembre 2026) et `brand-src/` (scripts de génération), non versionnés. Par ailleurs, l'écart suivant existe dans le projet actuel : le manifeste PWA indique `#0B1524` (bleu-nuit) alors que l'interface claire est lavande (`#F5F3FB`) avec un violet pour les interactions. Décide si la nouvelle identité doit :

- **a)** repartir de zéro (retire la note d'en-tête, garde ce brief tel quel) ;
- **b)** faire évoluer le kit v1.0 (joins `brand/README.md` et précise ce qui doit rester) ;
- **c)** aligner l'application sur la marque (accent et fond de manifeste à harmoniser).
