package fr.martylab.matchday

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** Écussons des clubs, gardés sur le téléphone : une notification ne doit pas attendre le réseau. */
class Crests(context: Context) {

    private val folder = File(context.cacheDir, "crests").apply { mkdirs() }

    /** À appeler hors du fil principal. Null si l'image est indisponible : on affiche le nom seul. */
    fun get(teamId: Int): Bitmap? {
        val file = File(folder, "$teamId.png")
        BitmapFactory.decodeFile(file.path)?.let { return it }
        val bytes = runCatching { download(teamId) }.getOrNull() ?: return null
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null
        runCatching {
            val temp = File.createTempFile("crest", null, folder)
            temp.writeBytes(bytes)
            temp.renameTo(file)
        }
        return bitmap
    }

    private fun download(teamId: Int): ByteArray {
        val connection = URL("https://sports.bzzoiro.com/img/team/$teamId/?bg=transparent").openConnection() as HttpURLConnection
        connection.connectTimeout = TIMEOUT_MS
        connection.readTimeout = TIMEOUT_MS
        return try {
            connection.inputStream.use { it.readBytes() }
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        const val TIMEOUT_MS = 3000
    }
}
