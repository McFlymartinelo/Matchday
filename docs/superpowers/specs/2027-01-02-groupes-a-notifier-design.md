# Groupes à notifier

Validé le 2027-01-02. Maquette : `mockups/notifications-groupes.html` (version 1).

## But

Ne plus être relancé pour un groupe où l'on joue peu, sans perdre les rappels des autres groupes.

## Comportement

- Feuille Notifications, sous « Le matin » et « 1 h avant le match » : un interrupteur par groupe.
- Tous les groupes sont activés par défaut, y compris ceux rejoints plus tard.
- Groupe coupé : ni rappel du matin, ni rappel 1 h avant, ni bandeau dans l'app. Le choix suit le joueur sur tous ses appareils.
- « Prochains rappels » concerne le groupe ouvert ; s'il est coupé, la liste le dit.
- Section masquée avec un seul groupe, sauf si ce groupe est coupé (sinon on ne pourrait plus le réactiver).

## Hors périmètre

Les alertes en direct ne changent pas : elles dépendent des équipes et des matchs suivis.

## Approches

1. **Un bouton par groupe (retenue)** : le plus simple à lire.
2. Matin et 1 h avant séparés pour chaque groupe : plus précis, mais la feuille s'allonge vite.
3. Couper aussi le direct : risque de rater les buts d'une équipe suivie.

## Réalisation

- Colonne `group_members.notify_reminders` (1 par défaut), migration 7.
- `GET /api/notifications/preferences` renvoie aussi `groups` ; `PUT /api/notifications/groups/:groupId` enregistre le choix, réservé aux membres du groupe.
- Les requêtes des deux rappels ignorent les groupes coupés.
