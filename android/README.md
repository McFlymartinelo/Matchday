# App Android Matchday

Affiche le site dans une app. Les écrans viennent du site : le mettre en ligne met aussi l'app à jour.

Il faut Java 17 et le SDK Android 36 (`ANDROID_HOME`).

```powershell
.\gradlew.bat testDebugUnitTest assembleDebug
```

Le fichier à installer est `app/build/outputs/apk/debug/app-debug.apk`.

La version d'essai ajoute une seconde icône, « Essai notifications », qui en envoie des fictives.
Android n'écrit pas « Matchday » en tête des notifications ; `"-PavecNom=true"` le remet.

## Notifications (Firebase)

1. Sur console.firebase.google.com, créer un projet puis y ajouter une app Android `fr.martylab.matchday`.
2. Déposer le fichier `google-services.json` dans `android/app/`, puis reconstruire l'app.
3. Paramètres du projet → Comptes de service → « Générer une nouvelle clé privée ». Encoder le fichier
   en base64 et le mettre dans `FIREBASE_SERVICE_ACCOUNT`, dans le `.env` du serveur. Cette clé est
   secrète : ni dans le dépôt, ni dans un message.

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\chemin\vers\la-cle.json")) | Set-Clipboard
```

Le serveur prépare les textes (`server/lib/androidCards.js`) et l'app les dessine (`MatchNotification.kt`).

Pour essayer avec un serveur local, téléphone branché en USB :

```powershell
adb reverse tcp:3100 tcp:3100
.\gradlew.bat assembleDebug "-PsiteUrl=http://localhost:3100"
```
