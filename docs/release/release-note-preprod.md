# Release note — preprod

Périmètre : les 33 commits de la branche `preprod` au-delà de `3d2b471` (`b194e54` → `d900f33`), soit l'ensemble du travail qui a été poussé sur la preprod depuis sa création.

## Points marquants

- **Scores et suivi en direct** : les cartes de match affichent le score en direct, un onglet « Direct » regroupe tous les matchs en cours, et l'on peut suivre ses équipes pour recevoir des alertes web-push pendant les matchs.
- **Compositions enrichies** : buteurs, passeurs, notes et homme du match dans l'onglet « Compos », mis à jour pendant le match.
- **Fiches club, match et joueur** : nouvelles pages plein écran (effectif, calendrier, pronostics du groupe, compos, statistiques, tête-à-tête, carrière, transferts).
- **Rappels de match** : nouvelle feuille de réglages (rappel le matin et 1 h avant le coup d'envoi), avec préférences enregistrées côté serveur.
- **Refonte UI** : barre du bas en pilule repliable, header à deux boutons, profil repensé, nouvelles icônes.
- **Infra preprod** : instance isolée, porte d'accès, scripts de clonage de base, fallback BSD en lecture seule.

## Détail des changements

### Live (scores, direct, alertes)
- `8837e50` feat(live) — scores en direct dans les cartes de match.
- `ae43380` fix(live) — superposition du direct BSD dans la liste des matchs.
- `d7b36df` fix(live) — les matchs sortis du flux BSD `/events/live/` sont terminés ; le score final est lu sur la fiche de l'événement.
- `2d094bb` feat(live) — onglet « Direct » (`GET /matches?window=live`) : matchs en cours, puis matchs qui viennent de finir ou commencent bientôt.
- `458e0d1` feat(live) — « Direct » n'affiche que les matchs en cours ; filtre par championnat (toucher à nouveau réaffiche tous les championnats). Un match apparaît dès son coup d'envoi.
- `b40f28a` feat(live) — « Mes équipes », bouton « Suivre » sur les cartes, tables `team_follows` et `match_follows`, préférence `notify_live_events`. Alertes web-push (coup d'envoi, buts, mi-temps, fin avec les points), envoyées une seule fois par joueur, avec un tag par match et `renotify`.
- `a161bd3` style(matchs) — onglets en pastilles ; le corail est réservé aux compteurs et au direct.
- `71efe63` fix(ui) — onglet « Direct » et carte en direct sur petit écran (libellé « Tous » sous 420 px, « Suivre » en icône sous 400 px, plus de débordement horizontal).

### Compositions et joueurs
- `7c88f19` feat(compos) — buteurs, passeurs, notes BSD et homme du match (« meilleur joueur pour l'instant » en direct). Stats relues chaque minute pendant le match.
- `d900f33` fix(compos) — buts et passes lus dans `/events/:id/incidents/` (BSD `player-stats` reste vide pendant le match) ; `player-stats` reste utilisé pour les notes.
- `fe4448e` feat(joueurs) — photos BSD dans l'effectif et la fiche joueur (initiales si pas de photo, sur fond clair).
- `31dff00` feat(joueurs) — nationalités en français.
- `4934b35` feat(joueurs) — fiche joueur : saison en cours, derniers matchs, carrière par saison, transferts. Appels BSD limités à 4 simultanés.

### Clubs et match
- `e173695` feat(clubs) — fiche club plein ecran (effectif par poste avec absents, calendrier relié aux pronostics du groupe, résultats, bilan domicile/extérieur), remplace l'ancienne feuille. Page match via « Infos » : pronos, compos, statistiques, meilleures notes, buteurs, tête-à-tête, forme, duel des entraîneurs, absents. Routes `/groups/:id/teams/:teamId` et `/matches/:id/insights/:kind`, cache mémoire (`ttlCache.js`).
- `d2e74b2` fix(clubs) — repli sur la base quand BSD renvoie une liste de clubs vide ; message « aucun club » sur toute la largeur.
- `180db7c` fix(clubs) — `BSD_READ_TOKEN` (lecture sans déclencher la sync complète) ; sans token, 503 explicite au lieu de 502 ; l'en-tête et le classement de la fiche club restent affichés si BSD ne répond pas. Documenté dans `PREPROD.md` et `.env.preprod.example`.
- `e2f3d68` perf(clubs) — appels BSD des ligues en parallèle, délai d'expiration `BSD_TIMEOUT_MS` (12 s), une seule requête par groupe, pas de cache d'une liste vide, ancienne liste conservée si BSD tombe, préchargement au démarrage. Écran Matchs : attente des logos 1 s au plus.

### Notifications
- `0b134c3` feat(notifications) — feuille « Rappels de match » remplace le panneau technique de la cloche : rappels du matin et à 1 h, activables séparément, prochains rappels, test, diagnostic replié. États dédiés (à activer, bloqués par le navigateur ou l'iPhone, iPhone à installer). Migration 3 (`notify_morning`, `notify_before`), routes `GET/PUT /preferences` et `GET /upcoming`. Bandeau de rappel en carte flottante avec compte à rebours.

### Interface
- `aa24668` feat(ui) — barre du bas en pilule translucide, bulle sur l'onglet actif à la descente, redéploiement en remontant ou en touchant la bulle.
- `a4ed16a` fix(ui) — la barre reste repliée à l'arrêt du défilement.
- `ff7be2b` fix(nav) — restauration des appuis sur la barre du bas (référence à une fonction supprimée).
- `3a78e85` feat(nav) — toucher « Matchs » depuis la page Matchs rouvre « À pronostiquer ».
- `62f5651` feat(nav) — nouvelles icônes Matchs, Ligues et Classement.
- `0332bb7` feat(ui) — header à deux boutons (cloche + avatar ouvrant un menu compte : profil, thème, déconnexion confirmée). Profil repensé (en-tête, « Ma saison », vainqueurs compacts, réglages en liste). Feuille avatar et couleur avec aperçu en direct. Correction de `renderApp` lors de l'enregistrement d'un vainqueur.
- `e978944` fix(ui) — noms de clubs courts et ajustés à la largeur dans les cartes ; carte du 1er au classement général quand aucun compte n'est classé.

### Preprod et outillage
- `b194e54` wip(preprod) — refonte UI et instance preprod isolée (middleware `server/middleware/preprod.js`).
- `78b019d` — port local 3004.
- `39a2147` — ignore `sync_log` et réessaie les fetch Turso.
- `4581d12` — rebuild de l'image avant le clonage.
- `a36324d` — la porte d'accès laisse passer `manifest.json`, `sw.js` et `icons/*` (sinon Chrome ne validait pas l'installabilité du PWA).
- `cd1e725` — configuration d'aperçu locale `matchday-preview`.
- Scripts `scripts/clone-preprod-db.js`, `scripts/preprod-refresh.sh`, `scripts/list-users.js` ; tests ajoutés (sécurité API, live, notifications, migrations, clonage preprod).
- `b9db393` chore(brand) — kit de marque v2.0, sources et archives (profils de navigateur des rendus exclus).
- Maquettes ajoutées dans `mockups/` : alertes en direct, scores en direct, photos joueurs, compos/buteurs, variantes d'onglets.

## À vérifier avant la mise en prod
- `BSD_READ_TOKEN` doit être défini sur l'environnement de prod, sinon les fiches club et joueur répondent 503.
- Migration 3 (colonnes `notify_morning` / `notify_before`), tables `team_follows` et `match_follows` : à appliquer avant déploiement.
- Les alertes web-push live et les rappels nécessitent que les utilisateurs aient réactivé les notifications.
- Les maquettes « Dynamic Island / Live Updates » ne sont pas implémentées (maquette seulement).
