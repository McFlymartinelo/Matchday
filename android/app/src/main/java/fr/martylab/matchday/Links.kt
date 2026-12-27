package fr.martylab.matchday

import java.net.URI

/** Où doit s'ouvrir une adresse demandée par le site. */
enum class LinkTarget { APP, OUTSIDE, BLOCKED }

private val OUTSIDE_SCHEMES = setOf("http", "https", "mailto", "tel")

/**
 * Seul le site Matchday (même protocole, même domaine, même port) reste dans l'app.
 * Les autres liens partent dans le navigateur, et les schémas inconnus (intent:,
 * file:, javascript:…) sont ignorés : une page ne doit pas pouvoir lancer une autre app.
 */
fun linkTarget(siteUrl: String, url: String): LinkTarget {
    val uri = runCatching { URI(url) }.getOrNull()
    val scheme = (uri?.scheme ?: url.substringBefore(':', "")).lowercase()
    if (uri?.host != null && originOf(uri) == originOf(URI(siteUrl))) return LinkTarget.APP
    return if (scheme in OUTSIDE_SCHEMES) LinkTarget.OUTSIDE else LinkTarget.BLOCKED
}

/** Adresse à ouvrir pour un chemin envoyé par le serveur : toujours sur le site, sinon l'accueil. */
fun siteLink(siteUrl: String, path: String): String {
    val url = if (path.startsWith("/")) siteUrl + path else siteUrl
    return if (linkTarget(siteUrl, url) == LinkTarget.APP) url else siteUrl
}

private fun originOf(uri: URI): String {
    val scheme = uri.scheme.orEmpty().lowercase()
    val port = if (uri.port != -1) uri.port else if (scheme == "https") 443 else 80
    return "$scheme://${uri.host.orEmpty().lowercase()}:$port"
}
