package dev.nullsect0r.obelisk

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import dev.nullsect0r.obelisk.core.ObeliskApi
import dev.nullsect0r.obelisk.data.Db
import dev.nullsect0r.obelisk.offline.OfflineRepo
import dev.nullsect0r.obelisk.offline.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class ObeliskApp : Application(), SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        Graph.init(this)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_DOWNLOADS, "Offline downloads", NotificationManager.IMPORTANCE_LOW))
        nm.createNotificationChannel(NotificationChannel(CH_SERVER, "Rips and imports", NotificationManager.IMPORTANCE_DEFAULT))
        if (Graph.session.value != null) SyncWorker.schedule(this)
    }

    override fun newImageLoader(context: Context): ImageLoader = ImageLoader.Builder(context)
        .components { add(OkHttpNetworkFetcherFactory(callFactory = { Graph.http })) }
        .diskCache { DiskCache.Builder().directory(context.cacheDir.resolve("images")).maxSizeBytes(200L shl 20).build() }
        .build()

    companion object {
        const val CH_DOWNLOADS = "downloads"
        const val CH_SERVER = "server"
    }
}

/** The paired instance: its URL, our device id and token. */
data class Session(val url: String, val deviceId: String, val token: String)

/**
 * The device token at rest: AES-GCM with a non-exportable Android Keystore key; only the ciphertext
 * is in SharedPreferences (and backups are off). Survives app restarts, not a reinstall.
 */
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
            Session(url, id, String(c.doFinal(raw, 12, raw.size - 12)))
        }.getOrNull()
    }

    fun save(s: Session) {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val blob = c.iv + c.doFinal(s.token.toByteArray())
        prefs.edit().putString("url", s.url).putString("deviceId", s.deviceId).putString("token", Base64.encodeToString(blob, Base64.NO_WRAP)).apply()
    }

    /** Forget the token (revoked or unpaired); keep the URL as the next pairing's default. */
    fun clear() { prefs.edit().remove("token").remove("deviceId").apply() }
    fun lastUrl(): String? = prefs.getString("url", null)

    private companion object { const val ALIAS = "obelisk-device-token" }
}

/** App settings (Settings → This phone). */
class Prefs(context: Context) {
    private val p = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
    var wifiOnly: Boolean get() = p.getBoolean("wifiOnly", true); set(v) = p.edit().putBoolean("wifiOnly", v).apply()
    /** Offline storage cap in GB; 0 = no cap. */
    var storageCapGb: Int get() = p.getInt("capGb", 8); set(v) = p.edit().putInt("capGb", v).apply()
    var musicProfile: String get() = p.getString("musicProfile", "original")!!; set(v) = p.edit().putString("musicProfile", v).apply()
    var videoProfile: String get() = p.getString("videoProfile", "original")!!; set(v) = p.edit().putString("videoProfile", v).apply()
    var serverNotifications: Boolean get() = p.getBoolean("notify", false); set(v) = p.edit().putBoolean("notify", v).apply()
    var lastDiscRipId: Long get() = p.getLong("lastRip", -1); set(v) = p.edit().putLong("lastRip", v).apply()
    var lastImportId: Long get() = p.getLong("lastImport", -1); set(v) = p.edit().putLong("lastImport", v).apply()
}

/** Process-wide singletons (no DI framework: a handful of objects). */
object Graph {
    lateinit var app: Application; private set
    lateinit var tokens: TokenStore; private set
    lateinit var prefs: Prefs; private set
    lateinit var db: Db; private set
    lateinit var offline: OfflineRepo; private set
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val _session = MutableStateFlow<Session?>(null)
    /** Null = not paired (the UI shows pairing). */
    val session: StateFlow<Session?> = _session

    /** The last reason we left the paired state ("This phone was unpaired…"), shown on the pairing screen. */
    val unpairReason = MutableStateFlow<String?>(null)

    /**
     * One OkHttp client for API calls, media, images and downloads. Requests to the paired instance get
     * the bearer token; a 401 from it (revoked token) unpairs the app, wherever it came from.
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
                if (ours && res.code == 401 && !req.url.encodedPath.endsWith("/devices/claim")) unpaired("This phone's access was revoked. Pair it again.")
                res
            })
            .build()
    }

    /** A client for the paired instance; null when unpaired. */
    val api: ObeliskApi? get() = _session.value?.let { s -> apiFor(s) }
    private var cached: Pair<Session, ObeliskApi>? = null
    @Synchronized private fun apiFor(s: Session): ObeliskApi =
        cached?.takeIf { it.first == s }?.second ?: ObeliskApi(s.url, { _session.value?.token }, http) { }.also { cached = s to it }

    /** For screens that only show while paired. */
    fun requireApi(): ObeliskApi = api ?: throw dev.nullsect0r.obelisk.core.UnauthorizedException("not paired")

    fun init(a: Application) {
        app = a
        tokens = TokenStore(a)
        prefs = Prefs(a)
        db = Db.open(a)
        offline = OfflineRepo(a, db)
        _session.value = tokens.load()
    }

    fun paired(s: Session) {
        tokens.save(s)
        unpairReason.value = null
        _session.value = s
        SyncWorker.schedule(app)
    }

    @Synchronized fun unpaired(reason: String?) {
        if (_session.value == null) return
        tokens.clear()
        unpairReason.value = reason
        _session.value = null
        androidx.work.WorkManager.getInstance(app).cancelAllWorkByTag(TAG_NEEDS_TOKEN)
    }

    const val TAG_NEEDS_TOKEN = "needs-token"
}
