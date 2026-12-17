package dev.nullsect0r.obelisk.core

import kotlinx.serialization.Serializable

/**
 * Settings → Set up watch (PLAN §19): the phone asks its instance for a token for its watch
 * (POST /devices/watch) and sends this payload to the Obelisk watch app over the Wear Data Layer
 * (message path [PATH_PAIR]; only apps with the same id and signing key can exchange messages).
 * The watch answers on [PATH_PAIRED]. Both sides validate it here.
 */
object WatchHandover {
    const val PATH_PAIR = "/obelisk/pair"
    const val PATH_PAIRED = "/obelisk/paired"
    /** Declared by the watch app (res/values/wear.xml) so the phone finds watches that have it. */
    const val CAPABILITY = "obelisk_wear"

    @Serializable data class Payload(val v: Int = 1, val url: String, val token: String, val deviceId: String, val name: String = "")

    fun encode(url: String, w: WatchToken): ByteArray =
        ObeliskJson.encodeToString(Payload.serializer(), Payload(url = url, token = w.token, deviceId = w.deviceId, name = w.name)).encodeToByteArray()

    /** The payload, or null when it isn't a usable one (unknown version, non-HTTPS instance, odd token). */
    fun parse(bytes: ByteArray): Payload? {
        if (bytes.size > 4096) return null
        val p = runCatching { ObeliskJson.decodeFromString(Payload.serializer(), bytes.decodeToString()) }.getOrNull() ?: return null
        if (p.v != 1) return null
        val url = Pairing.normalizeUrl(p.url) ?: return null
        if (!TOKEN.matches(p.token) || p.deviceId.isBlank() || p.deviceId.length > 64) return null
        return p.copy(url = url, name = p.name.take(80))
    }

    private val TOKEN = Regex("^obd_[A-Za-z0-9_-]{20,120}$")
}
