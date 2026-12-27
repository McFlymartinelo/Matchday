package fr.martylab.matchday

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CardJsonTest {
    private fun parse(json: String) = parseCard(json, "https://matchday.martylab.fr") { null }

    @Test fun `lit la carte d'un but`() {
        val card = (parse(
            """{"kind":"match","id":7,"home":{"id":4,"code":"NEW","name":"Newcastle"},
            "away":{"id":null,"code":"MCI","name":"Man City"},"score":[1,2],"scoredBy":"away","label":"But, 43'",
            "line":["Fin · ","+3 pts",""],"scorers":null,"prono":null,"verdict":"","verdictHit":"","url":"/?match=7"}"""
        ) as Card.Match).card
        assertEquals(1 to 2, card.score)
        assertEquals(Side.AWAY, card.scoredBy)
        assertEquals("Fin · +3 pts", card.line.toString())
        assertNull(card.prono)
        assertNull(card.scorers)
        assertEquals("https://matchday.martylab.fr/?match=7", card.url)
    }

    @Test fun `ignore un contenu inconnu ou incomplet`() {
        assertNull(parse("pas du json"))
        assertNull(parse("""{"kind":"nouveau"}"""))
        assertNull(parse("""{"kind":"match","id":7}"""))
    }
}
