package fr.martylab.matchday

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/** Affiche le site Matchday ; tout ce qui n'est pas le site s'ouvre dans le navigateur. */
class MainActivity : ComponentActivity() {

    private lateinit var root: FrameLayout
    private lateinit var offline: View
    private lateinit var web: WebView
    private lateinit var push: PushBridge
    private var loadFailed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        val bars = SystemBarStyle.dark(getColor(R.color.nuit))
        enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        push = PushBridge(this)
        root = findViewById(R.id.root)
        offline = findViewById(R.id.offline)

        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.updatePadding(safe.left, safe.top, safe.right, safe.bottom)
            WindowInsetsCompat.CONSUMED
        }

        // Le site range lui-même ses écrans dans l'historique (backNav.js).
        onBackPressedDispatcher.addCallback(this) {
            if (web.canGoBack() && !offline.isVisible) web.goBack() else moveTaskToBack(true)
        }
        findViewById<View>(R.id.retry).setOnClickListener { web.reload() }

        openSite(savedInstanceState)
    }

    private fun openSite(savedState: Bundle?) {
        web = createWebView()
        root.addView(web, 0)
        if (savedState == null || web.restoreState(savedState) == null) {
            web.loadUrl(linkFrom(intent) ?: BuildConfig.SITE_URL)
        }
    }

    /** Notification touchée alors que l'app est déjà ouverte. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        linkFrom(intent)?.let(web::loadUrl)
    }

    /** L'activité est ouverte aux autres apps : on n'accepte que des adresses du site. */
    private fun linkFrom(intent: Intent?): String? =
        intent?.dataString?.takeIf { linkTarget(BuildConfig.SITE_URL, it) == LinkTarget.APP }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView() = WebView(this).apply {
        layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        )
        setBackgroundColor(getColor(R.color.nuit))
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            userAgentString = "$userAgentString MatchdayAndroid/${BuildConfig.VERSION_NAME}"
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        webViewClient = SiteClient()
        addSiteBridge(this)
    }

    /** Messages que le script ci-dessous peut envoyer à l'app, depuis le site seul. */
    private fun addSiteBridge(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        ) return
        val origins = setOf(BuildConfig.SITE_URL)
        WebViewCompat.addWebMessageListener(view, "matchdayApp", origins) { _, message, _, isMainFrame, reply ->
            val data = runCatching { JSONObject(message.data.orEmpty()) }.getOrNull()
            if (!isMainFrame || data == null) return@addWebMessageListener
            val answer = { result: JSONObject -> reply.postMessage(result.put("id", data.optInt("id")).toString()) }
            when (data.optString("type")) {
                "push-status" -> push.status(answer)
                "push-enable" -> push.enable(answer)
                "push-settings" -> { push.openSettings(); answer(JSONObject()) }
                "share" -> share(data.optString("text"), data.optString("url"))
                "script-missing" -> showOffline()
            }
        }
        WebViewCompat.addDocumentStartJavaScript(view, SITE_SCRIPT, origins)
    }

    private fun share(vararg parts: String) {
        val text = parts.filter { it.isNotBlank() }.joinToString("\n")
        if (text.isBlank()) return
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        startActivity(Intent.createChooser(send, null))
    }

    private fun showOffline() {
        loadFailed = true
        offline.isVisible = true
    }

    private fun openOutside(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: ActivityNotFoundException) {
            // Aucune app pour ce lien : rien à ouvrir.
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onDestroy() {
        root.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    private inner class SiteClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            return when (linkTarget(BuildConfig.SITE_URL, request.url.toString())) {
                LinkTarget.APP -> false
                LinkTarget.OUTSIDE -> { openOutside(request.url); true }
                LinkTarget.BLOCKED -> true
            }
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            loadFailed = false
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) showOffline()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (!loadFailed) offline.isVisible = false
        }

        /** Android peut tuer le moteur web en arrière-plan : on rouvre le site au lieu de planter. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            root.removeView(view)
            view.destroy()
            openSite(null)
            return true
        }
    }

    private companion object {
        /**
         * - navigator.share n'existe pas dans une WebView : on le branche sur le partage Android.
         * - matchdayPush : notifications, utilisé par public/js/androidApp.js.
         * - Le service worker garde la page du site en cache, mais pas son code : sans réseau
         *   l'écran resterait vide, et seul l'échec du script le révèle.
         */
        const val SITE_SCRIPT = """
            (() => {
              const send = (message) => matchdayApp.postMessage(JSON.stringify(message));
              if (!navigator.share) {
                navigator.share = async (data) => send({ type: 'share', text: data?.text ?? '', url: data?.url ?? '' });
              }
              const waiting = new Map();
              let lastId = 0;
              matchdayApp.onmessage = (event) => {
                const { id, ...answer } = JSON.parse(event.data);
                waiting.get(id)?.(answer);
                waiting.delete(id);
              };
              window.matchdayPush = (type) => new Promise((resolve) => {
                waiting.set(++lastId, resolve);
                send({ type, id: lastId });
              });
              window.addEventListener('error', (event) => {
                if (event.target instanceof HTMLScriptElement) send({ type: 'script-missing' });
              }, true);
            })();
        """
    }
}
