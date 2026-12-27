package fr.martylab.matchday

import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/** Reçoit les messages du serveur, même app fermée, et dessine la notification. */
class PushService : FirebaseMessagingService() {

    override fun onMessageReceived(message: RemoteMessage) {
        message.data["card"]?.let { showCard(this, it) }
    }

    // Le jeton peut changer : le site le renvoie au serveur à chaque ouverture (syncPushIfEnabled).
}

/** À appeler hors du fil principal : les écussons peuvent être téléchargés. */
fun showCard(context: Context, json: String) {
    val notifications = MatchNotifications(context)
    when (val card = parseCard(json, BuildConfig.SITE_URL, Crests(context)::get)) {
        is Card.Match -> notifications.show(card.card)
        is Card.Morning -> notifications.show(card.card)
        is Card.Notice -> notifications.show(card)
        null -> Unit
    }
}
