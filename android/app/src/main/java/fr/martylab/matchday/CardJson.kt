package fr.martylab.matchday

import org.json.JSONArray
import org.json.JSONObject

/** Contenu préparé par le serveur (server/lib/androidCards.js). */
sealed interface Card {
    class Match(val card: MatchCard) : Card
    class Morning(val card: MorningCard) : Card
    class Notice(val title: String, val text: String, val url: String) : Card
}

/** Lit une carte ; `crest` fournit l'écusson d'un club. Null si le format est inconnu. */
fun parseCard(json: String, siteUrl: String, crest: (Int) -> android.graphics.Bitmap?): Card? {
    val data = runCatching { JSONObject(json) }.getOrNull() ?: return null
    val url = siteLink(siteUrl, data.text("url"))
    fun team(o: JSONObject) = Team(o.text("code"), o.text("name"), o.optInt("id").takeIf { it > 0 }?.let(crest))
    return runCatching {
        when (data.text("kind")) {
            "match" -> Card.Match(
                MatchCard(
                    id = data.getInt("id"),
                    home = team(data.getJSONObject("home")),
                    away = team(data.getJSONObject("away")),
                    score = data.optJSONArray("score")?.let { it.getInt(0) to it.getInt(1) },
                    kickoff = data.text("kickoff"),
                    label = data.text("label"),
                    line = data.getJSONArray("line").let { Line(it.getString(0), it.getString(1), it.getString(2)) },
                    scorers = data.optJSONArray("scorers")?.let { it.getString(0) to it.getString(1) },
                    prono = data.text("prono").ifEmpty { null },
                    verdict = data.text("verdict"),
                    verdictHit = data.text("verdictHit"),
                    scoredBy = when (data.text("scoredBy")) {
                        "home" -> Side.HOME
                        "away" -> Side.AWAY
                        else -> null
                    },
                    reminder = data.optBoolean("reminder"),
                    url = url,
                )
            )
            "morning" -> Card.Morning(
                MorningCard(
                    id = data.getInt("id"),
                    title = data.text("title"),
                    text = data.text("text"),
                    matches = data.getJSONArray("matches").objects().map {
                        MorningCard.Row(team(it.getJSONObject("home")), it.text("time"), team(it.getJSONObject("away")))
                    },
                    url = url,
                )
            )
            "notice" -> Card.Notice(data.text("title"), data.text("text"), url)
            else -> null
        }
    }.getOrNull()
}

/** optString renvoie « null » pour une valeur nulle : on veut une chaîne vide. */
private fun JSONObject.text(key: String) = if (isNull(key)) "" else optString(key)

private fun JSONArray.objects() = (0 until length()).map(::getJSONObject)
