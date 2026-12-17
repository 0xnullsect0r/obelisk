package dev.nullsect0r.obelisk.wear

import android.app.Application
import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.work.WorkManager
import dev.nullsect0r.obelisk.core.ObeliskApi
import dev.nullsect0r.obelisk.core.ObeliskJson
import dev.nullsect0r.obelisk.core.UnauthorizedException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import java.io.File
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** The paired instance: its URL, this watch's device id and token, and how it was paired ("phone" or "code"). */
data class Session(val url: String, val deviceId: String, val token: String, val via: String = "code")

/** The device token at rest: AES-GCM with a non-exportable Android Keystore key (as on the phone). */
class TokenStore(context: Context) {
    private val prefs = context.getSharedPreferences("pairing", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        return g.generateKey()
    }

    fun load(): Session? {
        val url = prefs.getString("url", null) ?: return null
        val id = prefs.getString("deviceId", null) ?: return null
        val blob = prefs.getString("token", null) ?: return null
        return runCatching {
            val raw = Base64.decode(blob, Base64.NO_WRAP)
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
            Session(url, id, String(c.doFinal(raw, 12, raw.size - 12)), prefs.getString("via", "code") ?: "code")
        }.getOrNull()
    }

    fun save(s: Session) {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val blob = c.iv + c.doFinal(s.token.toByteArray())
        prefs.edit().putString("url", s.url).putString("deviceId", s.deviceId).putString("via", s.via)
            .putString("token", Base64.encodeToString(blob, Base64.NO_WRAP)).apply()
    }

    /** Forget the token (revoked or unpaired); keep the URL as the next pairing's default. */
    fun clear() { prefs.edit().remove("token").remove("deviceId").apply() }
    fun lastUrl(): String? = prefs.getString("url", null)

    private companion object { const val ALIAS = "obelisk-watch-token" }
}

/** Watch settings (Settings on the watch). */
class Prefs(context: Context) {
    private val p = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
    /** Download only on Wi-Fi (else any connection, also through the phone). */
    var wifiOnly: Boolean get() = p.getBoolean("wifiOnly", false); set(v) = p.edit().putBoolean("wifiOnly", v).apply()
    /** Download only while charging. */
    var chargingOnly: Boolean get() = p.getBoolean("chargingOnly", false); set(v) = p.edit().putBoolean("chargingOnly", v).apply()
    /** Storage cap for downloads in MB; 0 = no cap. */
    var capMb: Int get() = p.getInt("capMb", 2000); set(v) = p.edit().putInt("capMb", v).apply()
    /**
     * Download quality: music-opus (default: Ogg Opus 128k, small and seekable), music-aac or original.
     * The server's AAC copies are fragmented MP4 without a seek index, so they can't be seeked.
     */
    var profile: String get() = p.getString("profile", "music-opus")!!; set(v) = p.edit().putString("profile", v).apply()
    /** Play on the watch speaker when no headphones are connected. */
    var useSpeaker: Boolean get() = p.getBoolean("useSpeaker", true); set(v) = p.edit().putBoolean("useSpeaker", v).apply()
    /** Stream at most ~256 kbit/s (the server transcodes bigger files). */
    var dataSaver: Boolean get() = p.getBoolean("dataSaver", false); set(v) = p.edit().putBoolean("dataSaver", v).apply()
    /** The tile/complication snapshot (JSON). */
    var nowPlaying: NowPlaying?
        get() = p.getString("nowPlaying", null)?.let { runCatching { ObeliskJson.decodeFromString(NowPlaying.serializer(), it) }.getOrNull() }
        set(v) = p.edit().putString("nowPlaying", v?.let { ObeliskJson.encodeToString(NowPlaying.serializer(), it) }).apply()
    val version = MutableStateFlow(0)
    fun changed() { version.value++ }
}

/** A small JSON file behind a StateFlow (downloads, recents, positions): a few KB, written whole. */
class JsonStore<T>(private val file: File, private val ser: KSerializer<List<T>>) {
    private val _items = MutableStateFlow(load())
    val items: StateFlow<List<T>> = _items

    private fun load(): List<T> = runCatching { ObeliskJson.decodeFromString(ser, file.readText()) }.getOrDefault(emptyList())

    @Synchronized fun update(f: (List<T>) -> List<T>): List<T> {
        val next = f(_items.value)
        _items.value = next
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeText(ObeliskJson.encodeToString(ser, next))
        tmp.renameTo(file)
        return next
    }
}

/** The last known play position per item; [pending] = not yet reported to the server. */
@kotlinx.serialization.Serializable
data class Position(val itemId: String, val positionSec: Double, val updatedAt: Long, val pending: Boolean)

/** Process-wide singletons (no DI framework: a handful of objects), as in the phone app's Graph. */
object WatchGraph {
    lateinit var app: Application; private set
    lateinit var tokens: TokenStore; private set
    lateinit var prefs: Prefs; private set
    lateinit var downloads: JsonStore<DownloadEntry>; private set
    lateinit var collections: JsonStore<Collection>; private set
    lateinit var recents: JsonStore<Recent>; private set
    lateinit var positions: JsonStore<Position>; private set
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val _session = MutableStateFlow<Session?>(null)
    /** Null = not paired (the UI shows pairing). */
    val session: StateFlow<Session?> = _session

    /** Why we left the paired state ("This watch's access was revoked…"), shown on the pairing screen. */
    val unpairReason = MutableStateFlow<String?>(null)

    val downloadDir: File get() = File(app.filesDir, "music").apply { mkdirs() }

    /**
     * One OkHttp client for API calls, streams, images and downloads. Requests to the paired instance
     * get the bearer token; a 401 from it (revoked token) returns the watch to pairing.
     */
    val http: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .addInterceptor(Interceptor { chain ->
                val s = _session.value
                var req = chain.request()
                val ours = s != null && req.url.toString().startsWith(s.url)
                if (ours && req.header("Authorization") == null) req = req.newBuilder().header("Authorization", "Bearer ${s!!.token}").build()
                val res = chain.proceed(req)
                if (ours && res.code == 401 && !req.url.encodedPath.endsWith("/devices/claim")) unpaired(REVOKED)
                res
            })
            .build()
    }

    val api: ObeliskApi? get() = _session.value?.let { s -> apiFor(s) }
    private var cached: Pair<Session, ObeliskApi>? = null
    @Synchronized private fun apiFor(s: Session): ObeliskApi =
        cached?.takeIf { it.first == s }?.second ?: ObeliskApi(s.url, { _session.value?.token }, http).also { cached = s to it }

    fun requireApi(): ObeliskApi = api ?: throw UnauthorizedException("not paired")

    fun init(a: Application) {
        if (::app.isInitialized) return
        app = a
        tokens = TokenStore(a)
        prefs = Prefs(a)
        downloads = JsonStore(File(a.filesDir, "downloads.json"), ListSerializer(DownloadEntry.serializer()))
        collections = JsonStore(File(a.filesDir, "collections.json"), ListSerializer(Collection.serializer()))
        recents = JsonStore(File(a.filesDir, "recents.json"), ListSerializer(Recent.serializer()))
        positions = JsonStore(File(a.filesDir, "positions.json"), ListSerializer(Position.serializer()))
        _session.value = tokens.load()
    }

    /** The name this watch gives itself when it pairs with a code. */
    fun deviceName(): String = listOfNotNull(Build.MANUFACTURER?.replaceFirstChar { it.uppercase() }, Build.MODEL).joinToString(" ").ifBlank { "Wear OS watch" }.take(80)

    fun paired(s: Session) {
        tokens.save(s)
        unpairReason.value = null
        _session.value = s
        SyncWorker.schedule(app)
        scope.launch { DownloadQueue.requeueUnfinished(app) }
        WatchSurfaces.update(app)
    }

    @Synchronized fun unpaired(reason: String?) {
        if (_session.value == null) return
        tokens.clear()
        unpairReason.value = reason
        _session.value = null
        WorkManager.getInstance(app).cancelAllWorkByTag(TAG_NEEDS_TOKEN)
        WatchSurfaces.update(app)
    }

    const val TAG_NEEDS_TOKEN = "needs-token"
    const val REVOKED = "This watch's access was revoked. Pair it again."
}
