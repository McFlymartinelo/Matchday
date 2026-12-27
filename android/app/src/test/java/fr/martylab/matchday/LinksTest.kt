package fr.martylab.matchday

import org.junit.Assert.assertEquals
import org.junit.Test

class LinksTest {
    private val site = "https://matchday.martylab.fr"

    private fun check(expected: LinkTarget, url: String) = assertEquals(url, expected, linkTarget(site, url))

    @Test fun `le site reste dans l'app`() {
        check(LinkTarget.APP, "https://matchday.martylab.fr/?screen=matches&match=3")
        check(LinkTarget.APP, "https://matchday.martylab.fr:443/")
    }

    @Test fun `les autres adresses partent dans le navigateur`() {
        check(LinkTarget.OUTSIDE, "https://www.lequipe.fr/article")
        check(LinkTarget.OUTSIDE, "https://matchday.martylab.fr.pirate.example/")
        check(LinkTarget.OUTSIDE, "https://matchday.martylab.fr@pirate.example/")
        check(LinkTarget.OUTSIDE, "http://matchday.martylab.fr/")
        check(LinkTarget.OUTSIDE, "https://exemple.fr/a|b")
        check(LinkTarget.OUTSIDE, "mailto:a@exemple.fr")
    }

    @Test fun `une notification n'ouvre que le site`() {
        assertEquals("$site/?match=3", siteLink(site, "/?match=3"))
        assertEquals(site, siteLink(site, "https://pirate.example/"))
        assertEquals(site, siteLink(site, ".pirate.example/"))
        assertEquals(site, siteLink(site, ""))
    }

    @Test fun `les schémas inconnus sont ignorés`() {
        check(LinkTarget.BLOCKED, "intent://x#Intent;scheme=https;end")
        check(LinkTarget.BLOCKED, "file:///data/data/fr.martylab.matchday/")
        check(LinkTarget.BLOCKED, "javascript:alert(1)")
    }
}
