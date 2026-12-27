package fr.martylab.matchday

import android.Manifest
import android.app.NotificationManager
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject

/** Répond au site : autorisation de notifier et jeton du téléphone. À créer dans onCreate. */
class PushBridge(private val activity: ComponentActivity) {

    private val preferences = activity.getSharedPreferences("push", 0)
    private var afterPermission: (() -> Unit)? = null
    private val permission = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        preferences.edit().putBoolean(ASKED, true).apply()
        afterPermission?.invoke()
        afterPermission = null
    }

    /** Demande l'autorisation si Android le permet encore, puis répond comme [status]. */
    fun enable(reply: (JSONObject) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || allowed()) return status(reply)
        afterPermission = { status(reply) }
        permission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    fun status(reply: (JSONObject) -> Unit) {
        val answer = JSONObject().put("permission", permissionState())
        val configured = FirebaseApp.getApps(activity).isNotEmpty()
        answer.put("configured", configured)
        if (!configured || !allowed()) return reply(answer)
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            reply(answer.put("token", if (task.isSuccessful) task.result else JSONObject.NULL))
        }
    }

    fun openSettings() {
        activity.startActivity(
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        )
    }

    private fun allowed() = activity.getSystemService(NotificationManager::class.java).areNotificationsEnabled()

    /** « denied » : Android n'affichera plus la demande, il faut passer par les réglages. */
    private fun permissionState(): String = when {
        allowed() -> "granted"
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> "denied"
        !preferences.getBoolean(ASKED, false) -> "default"
        activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) -> "default"
        else -> "denied"
    }

    private companion object {
        const val ASKED = "asked"
    }
}
