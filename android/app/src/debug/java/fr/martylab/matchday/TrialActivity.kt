package fr.martylab.matchday

import android.Manifest
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Écran d'essai : envoie les notifications de la maquette avec un match fictif, sans serveur. */
class TrialActivity : ComponentActivity() {

    private val worker = Executors.newSingleThreadScheduledExecutor()
    private val crests = mutableMapOf<Int, Bitmap?>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)

        // Carte du serveur, sans passer par Firebase : adb shell am start … --es card <base64>
        intent.getStringExtra("card")?.let { card ->
            worker.execute { showCard(applicationContext, String(Base64.decode(card, Base64.DEFAULT))) }
        }

        val padding = (20 * resources.displayMetrics.density).toInt()
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(padding, padding, padding, padding)
        }
        fun text(value: String) = list.addView(TextView(this).apply {
            text = value
            textSize = 16f
            setTextColor(getColor(R.color.on_nuit))
            setPadding(0, padding / 2, 0, padding / 2)
        })
        fun check(value: String, checked: Boolean) = CheckBox(this).apply {
            text = value
            textSize = 16f
            isChecked = checked
            setTextColor(getColor(R.color.on_nuit))
            list.addView(this)
        }

        text("Touche un bouton : la notification arrive tout de suite. Match fictif, prono 1–3.")
        val own = check("Repliée : deux écussons (sinon, style Android)", true)
        val delayed = check("Attendre 5 s, le temps de verrouiller", false)
        SAMPLES.forEach { (name, sample) ->
            list.addView(Button(this).apply {
                text = name
                isAllCaps = false
                setOnClickListener {
                    val notifications = MatchNotifications(applicationContext, own.isChecked)
                    worker.schedule(
                        { sample(notifications, ::team) },
                        if (delayed.isChecked) 5L else 0L, TimeUnit.SECONDS
                    )
                }
            })
        }
        val scroll = ScrollView(this).apply {
            setBackgroundColor(getColor(R.color.nuit))
            addView(list)
        }
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.updatePadding(top = bars.top, bottom = bars.bottom)
            insets
        }
        setContentView(scroll)
    }

    private fun team(id: Int, code: String, name: String): Team {
        val crest = crests.getOrPut(id) {
            Crests(applicationContext).get(id)
        }
        return Team(code, name, crest)
    }

    private companion object {
        val SAMPLES = listOf<Pair<String, (MatchNotifications, (Int, String, String) -> Team) -> Unit>>(
            "But" to { n, team ->
                n.show(MatchCard(1, team(4, "NEW", "Newcastle"), team(12, "MCI", "Man City"), 1 to 2,
                    label = "But, 43’", line = Line("⚽ Haaland 43’ · prono 1–3 jouable"),
                    scorers = "Gordon 12’" to "Foden 28’\n⚽ Haaland 43’",
                    prono = "Ton prono 1–3", verdict = "Encore jouable", scoredBy = Side.AWAY))
            },
            "Coup d’envoi" to { n, team ->
                n.show(MatchCard(1, team(4, "NEW", "Newcastle"), team(12, "MCI", "Man City"), 0 to 0,
                    label = "C’est parti", line = Line("C’est parti ! · Ton prono 1–3"),
                    prono = "Ton prono 1–3", verdict = "Bonne chance"))
            },
            "Mi-temps" to { n, team ->
                n.show(MatchCard(1, team(4, "NEW", "Newcastle"), team(12, "MCI", "Man City"), 1 to 2,
                    label = "Mi-temps", line = Line("Mi-temps · prono 1–3 jouable"),
                    scorers = "Gordon 12’" to "Foden 28’\nHaaland 43’",
                    prono = "Ton prono 1–3", verdict = "Encore jouable"))
            },
            "Fin du match" to { n, team ->
                n.show(MatchCard(1, team(4, "NEW", "Newcastle"), team(12, "MCI", "Man City"), 1 to 3,
                    label = "Terminé", line = Line("Fin · ", "+3 pts", " · Score exact 🎯"),
                    scorers = "Gordon 12’" to "Foden 28’\nHaaland 43’, 78’",
                    prono = "Ton prono 1–3", verdictHit = "Score exact 🎯 +3 pts"))
            },
            "Rappel 1 h avant" to { n, team ->
                n.show(MatchCard(2, team(4, "NEW", "Newcastle"), team(12, "MCI", "Man City"), kickoff = "21:00",
                    label = "Dans 1 h", line = Line("Dans 1 h · ", "prono manquant"),
                    prono = "Tu n’as pas encore pronostiqué", reminder = true))
            },
            "Rappel du matin" to { n, team ->
                n.show(MorningCard(1, "3 pronos à faire", "Premier à 19:00 : Lens – Lille", listOf(
                    MorningCard.Row(team(99, "RCL", "Lens"), "19:00", team(106, "LIL", "Lille")),
                    MorningCard.Row(team(4, "NEW", "Newcastle"), "21:00", team(12, "MCI", "Man City")),
                    MorningCard.Row(team(114, "PSG", "PSG"), "21:05", team(98, "OM", "OM")),
                )))
            },
        )
    }
}
