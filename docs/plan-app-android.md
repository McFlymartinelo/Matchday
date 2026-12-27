# Plan : app Android Matchday

Statut : validé. Étapes 1 à 4 codées le 27 décembre 2026. Il reste à créer Firebase, puis à confirmer sur un vrai téléphone.

## But

Recevoir sur Android des notifications de match avec les deux écussons et le score, sans l'adresse « matchday… » que Chrome ajoute à toute notification web.

## Ce que l'on obtient

- **Notification dessinée par nous** : écussons, score, minute, buteur et prono, repliée et dépliée.
- **L'adresse du site disparaît.** Android garde son propre en-tête : l'icône, l'heure et, selon le téléphone, le nom « Matchday ». Depuis Android 12, aucune app ne peut l'enlever.
- **Les mêmes écrans qu'aujourd'hui** : l'app affiche le site. Une mise en ligne du site met aussi l'app à jour, sans réinstallation.

L'iPhone et le PC gardent les notifications web.

## Choix technique

Une petite app Kotlin, dans un dossier `android/` du dépôt, qui affiche le site et gère les notifications. Pas de Capacitor : la partie à écrire est surtout la notification, qui demande du Kotlin de toute façon.

L'envoi passe par Firebase Cloud Messaging, gratuit. Le serveur envoie des messages de données et l'app dessine la notification. Ces messages contiennent les équipes, le score et le prono, et transitent par Google.

## Étapes

### 1. Maquette de la notification
Repliée et dépliée, en clair et en sombre : but, coup d'envoi, mi-temps, fin, rappels.
**Fini quand** tu as validé le dessin.

### 2. L'app affiche Matchday
Écran du site, bouton retour, liens des actus ouverts dans le navigateur, partage d'invitation, écran hors connexion, icône et écran de démarrage.
**Fini quand** tu peux te connecter et pronostiquer dans l'app sur ton téléphone.

### 3. Une notification d'essai
Affichage de la notification validée à partir de données fictives, sans serveur.
**Fini quand** le rendu te plaît sur ton téléphone. C'est le point d'arrêt : sinon, on ne va pas plus loin.

### 4. Envoi depuis le serveur
- Nouvelle table pour les téléphones Android, à côté des abonnements web.
- Routes pour enregistrer et retirer un téléphone, y compris à la déconnexion.
- `sendPushToUser` envoie au web et à Android. Les déclencheurs, réglages et protections contre les doublons ne changent pas.
- La feuille « Notifications » reconnaît l'app et demande l'autorisation Android.

**Fini quand** un but simulé en préprod arrive sur ton téléphone, app fermée, et ouvre le bon match.

### 5. Distribution
Fichier d'installation signé, puis envoi aux joueurs.
**Fini quand** un autre joueur l'a installée et reçoit une alerte.

## Ce que tu devras faire

- Créer le projet Firebase et déposer sa clé dans le `.env` du serveur (étape 4). La clé ne va jamais dans le dépôt.
- Conserver une copie de la clé de signature de l'app. Sans elle, les mises à jour ne s'installent plus par-dessus l'ancienne version.
- Choisir le mode de distribution (étape 5).

## Distribution

| | Compte Android limité | Play Store |
|---|---|---|
| Coût | gratuit | compte développeur payant |
| Limite | 50 appareils autorisés | aucune |
| Avant de publier | compte Google avec double authentification et profil de paiement | 12 testeurs pendant 14 jours, puis examen (compte personnel récent) |
| Installation | par QR code ou lien | normale |

Google étend à partir de 2027 l'obligation d'enregistrer les apps installées hors du Play Store. Le compte limité y répond.

**Recommandation :** le compte limité, tant que vous êtes moins de 50.

## Points d'attention

- **Une reconnexion** : l'app ne partage pas la session de Chrome.
- **Alertes en double** : sur un téléphone où l'ancienne version web reste installée, les deux préviendront. Il faudra désactiver ses notifications ou la désinstaller.
- **Retards possibles** : certains téléphones freinent les apps en arrière-plan. À tester sur le tien à l'étape 4.
- **Sécurité** : l'app n'ouvre que le domaine Matchday ; tout autre lien part dans le navigateur.
- **Carte permanente à la Google** : hors de ce plan. Les « Live Updates » d'Android demandent une version récente et interdisent le dessin libre ; on pourra l'étudier ensuite.

## Outils

Java 17 et le SDK Android (versions 35 et 36) sont déjà sur ce PC. Android Studio n'est pas installé et n'est pas indispensable.

## Sources

- [Notifications personnalisées](https://developer.android.com/develop/ui/views/notifications/custom-notification)
- [Live Updates](https://developer.android.com/develop/ui/views/notifications/live-update)
- [Types de messages Firebase](https://firebase.google.com/docs/cloud-messaging/customize-messages/set-message-type) et [tarifs](https://firebase.google.com/pricing)
- [Vérification des développeurs](https://developer.android.com/developer-verification) et [compte limité](https://developer.android.com/developer-verification/guides/limited-distribution)
- [Tests exigés par le Play Store](https://support.google.com/googleplay/android-developer/answer/14151465)
