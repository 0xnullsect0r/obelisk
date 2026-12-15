package dev.nullsect0r.obelisk.core

import java.net.URI
import java.net.URLDecoder

/**
 * Pairing input (PLAN §5.3): the web's Settings → Devices shows a QR of
 * `obelisk://pair?url=<instance>&code=XXXX-XXXX` and the same code as text. The app trades the code
 * for a device token at POST /api/v1/devices/claim on that instance.
 */
object Pairing {
    const val DEFAULT_URL = "https://obelisk.nullsect0r.dev"

    data class Link(val url: String, val code: String)

    /** A scanned/opened pairing link, or null when it isn't one (or its instance URL is unusable). */
    fun parseLink(raw: String): Link? {
        val uri = runCatching { URI(raw.trim()) }.getOrNull() ?: return null
        if (!uri.scheme.equals("obelisk", true) || !uri.host.equals("pair", true)) return null
        val q = (uri.rawQuery ?: return null).split('&').mapNotNull {
            val i = it.indexOf('=')
            if (i <= 0) null else it.substring(0, i) to URLDecoder.decode(it.substring(i + 1), "UTF-8")
        }.toMap()
        val url = normalizeUrl(q["url"] ?: return null) ?: return null
        val code = q["code"]?.let(::normalizeCode)?.takeIf(::isPlausibleCode) ?: return null
        return Link(url, code)
    }

    /**
     * "obelisk.example" → "https://obelisk.example". Strips a trailing "/" or "/api/v1". HTTPS only:
     * an Obelisk instance always is (passkeys need a secure origin), and the token is a bearer secret.
     */
    fun normalizeUrl(input: String): String? {
        var s = input.trim()
        if (s.isEmpty()) return null
        if (!s.contains("://")) s = "https://$s"
        val u = runCatching { URI(s) }.getOrNull() ?: return null
        if (!u.scheme.equals("https", true)) return null
        val host = u.host?.lowercase() ?: return null
        if (u.userInfo != null) return null
        val port = if (u.port == -1 || u.port == 443) "" else ":${u.port}"
        val path = (u.rawPath ?: "").trimEnd('/').removeSuffix("/api/v1").trimEnd('/')
        return "https://$host$port$path"
    }

    /** "k7qf m2xa" → "K7QF-M2XA" (the server ignores everything but letters and digits). */
    fun normalizeCode(input: String): String {
        val raw = input.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' }
        return if (raw.length == 8) raw.substring(0, 4) + "-" + raw.substring(4) else raw
    }

    fun isPlausibleCode(code: String) = code.count { it.isLetterOrDigit() } in 4..20
}
