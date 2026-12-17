package dev.nullsect0r.obelisk.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.net.toUri
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import dev.nullsect0r.obelisk.BuildConfig
import dev.nullsect0r.obelisk.ui.theme.Ob

/**
 * The server's settings, as the website's phone layout, in a WebView. The website is the one settings
 * UI (Sources, Quality, Libraries & storage, Devices, Passkeys & sessions, Backups, Services); the app
 * doesn't re-implement it. Those pages are owner-only, so the owner signs in once with the same passkey
 * as on the web (WebView passkeys through Credential Manager; the site's assetlinks.json links it to this
 * app). The phone's device token is never sent to the WebView. The user agent carries
 * "ObeliskAndroid/<version>", which tells the site to drop its own header and bottom bar.
 *
 * Only the instance's own origin loads inside; any other link opens in the browser.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun ServerSettingsWeb(baseUrl: String, modifier: Modifier = Modifier, section: String = "sources") {
    val ctx = LocalContext.current
    val origin = remember(baseUrl) { baseUrl.toUri().let { "${it.scheme}://${it.authority}" } }
    val start = remember(baseUrl, section) { "${baseUrl.trimEnd('/')}/settings/$section" }
    var progress by remember { mutableIntStateOf(0) }
    var failed by remember { mutableStateOf<String?>(null) }
    var canGoBack by remember { mutableStateOf(false) }
    val holder = remember { arrayOfNulls<WebView>(1) }
    var generation by remember { mutableIntStateOf(0) }   // a new WebView after its renderer died
    val bg = Ob.c.bg.toArgb()

    fun openOutside(uri: Uri) = runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }

    BackHandler(enabled = canGoBack) { holder[0]?.goBack() }

    Box(modifier.fillMaxSize()) {
        key(generation) {  // the page; an error overlays it
            AndroidView(
                modifier = Modifier.fillMaxSize().testTag("server-settings"),
                factory = { c ->
                    if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
                    WebView(c).apply {
                        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                        setBackgroundColor(bg)
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.allowFileAccess = false
                        settings.allowContentAccess = false
                        settings.setSupportMultipleWindows(false)
                        settings.mediaPlaybackRequiresUserGesture = true
                        settings.userAgentString = settings.userAgentString + " ObeliskAndroid/" + BuildConfig.VERSION_NAME
                        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
                            WebSettingsCompat.setWebAuthenticationSupport(settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP)
                        }
                        CookieManager.getInstance().setAcceptCookie(true)
                        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
                        webChromeClient = object : WebChromeClient() {   // also gives window.confirm() its dialog (Remove source)
                            override fun onProgressChanged(view: WebView, newProgress: Int) { progress = newProgress }
                        }
                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                val u = request.url
                                if ("${u.scheme}://${u.authority}" == origin) return false
                                openOutside(u)
                                return true
                            }
                            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) { canGoBack = view.canGoBack() }
                            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                                if (request.isForMainFrame) failed = error.description?.toString() ?: "network error"
                            }
                            override fun onPageFinished(view: WebView, url: String?) { CookieManager.getInstance().flush() }
                            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                                // Never take the app down with the page: drop this WebView, offer a fresh one.
                                if (holder[0] === view) holder[0] = null
                                (view.parent as? ViewGroup)?.removeView(view)
                                view.destroy()
                                canGoBack = false
                                failed = "the page stopped"
                                return true
                            }
                        }
                        loadUrl(start)
                        holder[0] = this
                    }
                },
            )
            if (progress in 1..99) LinearProgressIndicator({ progress / 100f }, Modifier.fillMaxWidth().align(Alignment.TopCenter), color = Ob.c.accent, trackColor = Ob.c.bg)
        }
        failed?.let { why ->
            Box(Modifier.fillMaxSize().background(Ob.c.bg)) {
                Message("Couldn't load the server's settings ($why).", "RETRY") { failed = null; holder[0]?.reload() ?: generation++ }
            }
        }
    }
    DisposableEffect(Unit) { onDispose { holder[0]?.destroy(); holder[0] = null } }
}

/** Opens a server-settings page in the browser (the fallback when this WebView can't use passkeys). */
fun openServerSettingsInBrowser(ctx: android.content.Context, baseUrl: String, section: String = "sources") =
    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, "${baseUrl.trimEnd('/')}/settings/$section".toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }

/** True when this device's WebView can run passkey sign-in for the app. */
fun webViewSupportsPasskeys(): Boolean = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)
