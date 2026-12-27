package fr.martylab.matchday

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import androidx.annotation.ColorRes
import androidx.core.app.NotificationCompat

class Team(val code: String, val name: String, val crest: Bitmap?)

enum class Side { HOME, AWAY }

/** Une ligne dont le milieu ressort en corail : « Fin · », « +3 pts », « · Score exact ». */
class Line(val start: String, val hit: String = "", val end: String = "") {
    override fun toString() = start + hit + end
}

/** Tout ce qu'affiche la notification d'un match ; les textes arrivent déjà rédigés. */
class MatchCard(
    val id: Int,
    val home: Team,
    val away: Team,
    /** Scores, ou null avant le match : l'heure du coup d'envoi prend alors leur place. */
    val score: Pair<Int, Int>? = null,
    val kickoff: String = "",
    val label: String,
    val line: Line,
    val scorers: Pair<String, String>? = null,
    val prono: String? = null,
    val verdict: String = "",
    val verdictHit: String = "",
    val scoredBy: Side? = null,
    val reminder: Boolean = false,
    val url: String = BuildConfig.SITE_URL,
)

class MorningCard(val id: Int, val title: String, val text: String, val matches: List<Row>, val url: String = BuildConfig.SITE_URL) {
    class Row(val home: Team, val time: String, val away: Team)
}

/**
 * Dessine les notifications. Android garde la main sur le cadre et l'en-tête ;
 * [ownFolded] choisit la version repliée : la nôtre, avec les deux écussons, ou celle
 * d'Android, avec le score en titre et un seul écusson.
 */
class MatchNotifications(private val context: Context, private val ownFolded: Boolean = true) {

    private val manager = context.getSystemService(NotificationManager::class.java)

    fun show(card: MatchCard) {
        val title = card.score?.let { "${card.home.code} ${it.first}–${it.second} ${card.away.code}" }
            ?: "${card.home.code} – ${card.away.code}"
        val crest = if (card.scoredBy == Side.HOME) card.home.crest else card.away.crest
        val builder = base(if (card.reminder) REMINDERS else LIVE, card.id, card.url)
            .setContentTitle(title)
            .setContentText(card.line.toString())
            .setLargeIcon(crest.takeIf { !ownFolded && card.scoredBy != null })
            .setCustomBigContentView(board(card))
        if (ownFolded) builder.setCustomContentView(small(card))
        if (card.reminder) builder.addAction(0, context.getString(R.string.predict), open(card.id, card.url))
        // Même identifiant pour tout le match : chaque alerte remplace la précédente.
        manager.notify("match", card.id, builder.build())
    }

    fun show(card: MorningCard) {
        val view = remote(R.layout.notif_morning)
        view.setTextViewText(R.id.title, card.title)
        card.matches.take(MAX_ROWS).forEach { match ->
            val row = remote(R.layout.notif_morning_row)
            row.setTextViewText(R.id.time, match.time)
            team(row, match.home, R.id.home, R.id.home_crest, match.home.name)
            team(row, match.away, R.id.away, R.id.away_crest, match.away.name)
            view.addView(R.id.rows, row)
        }
        val notification = base(REMINDERS, card.id, card.url)
            .setContentTitle(card.title)
            .setContentText(card.text)
            .setCustomBigContentView(view)
            .addAction(0, context.getString(R.string.predict), open(card.id, card.url))
            .build()
        manager.notify("morning", card.id, notification)
    }

    fun show(card: Card.Notice) {
        val notification = base(REMINDERS, 0, card.url)
            .setContentTitle(card.title)
            .setContentText(card.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(card.text))
            .build()
        manager.notify("notice", 0, notification)
    }

    private fun base(channel: String, id: Int, url: String): NotificationCompat.Builder {
        createChannels()
        return NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notif)
            .setColor(context.getColor(R.color.corail))
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(open(id, url))
            .setAutoCancel(true)
    }

    private fun createChannels() {
        listOf(LIVE to R.string.channel_live, REMINDERS to R.string.channel_reminders).forEach { (id, name) ->
            manager.createNotificationChannel(
                NotificationChannel(id, context.getString(name), NotificationManager.IMPORTANCE_HIGH)
            )
        }
    }

    private fun open(id: Int, url: String): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).setData(Uri.parse(url))
        return PendingIntent.getActivity(
            context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun small(card: MatchCard) = remote(R.layout.notif_small).apply {
        team(this, card.home, R.id.home, R.id.home_crest, card.home.code)
        team(this, card.away, R.id.away, R.id.away_crest, card.away.code)
        score(this, card, beforeMatch = "–")
        setTextViewText(R.id.line_start, card.line.start)
        setTextViewText(R.id.line_hit, card.line.hit)
        setTextViewText(R.id.line_end, card.line.end)
    }

    private fun board(card: MatchCard) = remote(R.layout.notif_board).apply {
        team(this, card.home, R.id.home, R.id.home_crest, card.home.name)
        team(this, card.away, R.id.away, R.id.away_crest, card.away.name)
        score(this, card, beforeMatch = card.kickoff)
        setTextViewText(R.id.label, card.label)
        setTextViewText(R.id.home_scorers, card.scorers?.first.orEmpty())
        setTextViewText(R.id.away_scorers, card.scorers?.second.orEmpty())
        show(R.id.scorers, card.scorers != null)
        setTextViewText(R.id.prono, card.prono.orEmpty())
        setTextViewText(R.id.verdict, card.verdict)
        setTextViewText(R.id.verdict_hit, card.verdictHit)
        show(R.id.prono_box, card.prono != null)
    }

    private fun score(view: RemoteViews, card: MatchCard, beforeMatch: String) {
        val score = card.score
        view.setTextViewText(R.id.home_score, score?.first?.toString().orEmpty())
        view.setTextViewText(R.id.away_score, score?.second?.toString().orEmpty())
        view.setTextViewText(R.id.dash, if (score != null) "–" else beforeMatch)
        when (card.scoredBy) {
            Side.HOME -> view.setColor(R.id.home_score, R.color.notif_accent)
            Side.AWAY -> view.setColor(R.id.away_score, R.color.notif_accent)
            null -> Unit
        }
    }

    private fun team(view: RemoteViews, team: Team, nameId: Int, crestId: Int, name: String) {
        view.setTextViewText(nameId, name)
        if (team.crest != null) view.setImageViewBitmap(crestId, team.crest) else view.show(crestId, false)
    }

    /** Depuis Android 12, la couleur suit le thème même s'il change après l'envoi. */
    private fun RemoteViews.setColor(id: Int, @ColorRes color: Int) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setColor(id, "setTextColor", color)
        else setTextColor(id, context.getColor(color))
    }

    private fun RemoteViews.show(id: Int, visible: Boolean) =
        setViewVisibility(id, if (visible) View.VISIBLE else View.GONE)

    private fun remote(layout: Int) = RemoteViews(context.packageName, layout)

    private companion object {
        const val LIVE = "live"
        const val REMINDERS = "reminders"
        const val MAX_ROWS = 4
    }
}
