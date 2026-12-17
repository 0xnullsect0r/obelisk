package dev.nullsect0r.obelisk.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.serializer
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException

/** Any non-2xx answer. [message] is the server's `{error}` when it sent one. */
open class ApiException(val status: Int, message: String) : IOException(message)

/** 401: the device token is unknown or was revoked; the app goes back to pairing. */
class UnauthorizedException(message: String = "unauthorized") : ApiException(401, message)

/**
 * The Obelisk /api/v1 client (docs/api.yaml). Every call sends `Authorization: Bearer <device token>`;
 * a 401 anywhere calls [onUnauthorized] once and throws [UnauthorizedException]. Network failures
 * surface as plain [IOException] (callers treat those as "offline").
 */
class ObeliskApi(
    baseUrl: String,
    private val token: () -> String?,
    val http: OkHttpClient,
    private val onUnauthorized: () -> Unit = {},
) {
    val base: HttpUrl = baseUrl.trimEnd('/').toHttpUrl()

    /** An absolute URL for a server path ("/api/v1/stream/…", "/api/v1/library/images/…"). */
    fun url(path: String): String = if (path.startsWith("http://") || path.startsWith("https://")) path else base.toString().trimEnd('/') + "/" + path.trimStart('/')

    /** Headers every request (and the media/image loaders) must carry. */
    fun authHeaders(): Map<String, String> = token()?.let { mapOf("Authorization" to "Bearer $it") } ?: emptyMap()

    fun request(path: String): Request.Builder = Request.Builder().url(url(path)).apply { authHeaders().forEach { (k, v) -> header(k, v) } }

    @PublishedApi internal suspend fun <T> call(method: String, path: String, body: String?, de: KSerializer<T>?): T? = withContext(Dispatchers.IO) {
        val rb = body?.toRequestBody(JSON) ?: if (method == "GET" || method == "DELETE") null else "".toRequestBody(JSON)
        val req = request("/api/v1$path").method(method, rb).header("Accept", "application/json").build()
        http.newCall(req).execute().use { res -> handle(res, de) }
    }

    private fun <T> handle(res: Response, de: KSerializer<T>?): T? {
        val text = res.body?.string().orEmpty()
        if (res.code == 401) {
            onUnauthorized()
            throw UnauthorizedException(errorText(text) ?: "unauthorized")
        }
        if (!res.isSuccessful) throw ApiException(res.code, errorText(text) ?: "HTTP ${res.code}")
        if (de == null || text.isBlank()) return null
        return ObeliskJson.decodeFromString(de, text)
    }

    private fun errorText(s: String): String? = runCatching { ObeliskJson.decodeFromString(ApiError.serializer(), s).error }.getOrNull()?.takeIf { it.isNotBlank() }

    suspend inline fun <reified T> get(path: String): T = call("GET", path, null, serializer<T>())!!
    suspend inline fun <reified B, reified T> post(path: String, body: B): T = call("POST", path, ObeliskJson.encodeToString(serializer<B>(), body), serializer<T>())!!
    suspend inline fun <reified B> postNoContent(path: String, body: B) { call<Unit>("POST", path, ObeliskJson.encodeToString(serializer<B>(), body), null) }
    suspend fun postEmpty(path: String) { call<Unit>("POST", path, null, null) }
    suspend inline fun <reified B> putNoContent(path: String, body: B) { call<Unit>("PUT", path, ObeliskJson.encodeToString(serializer<B>(), body), null) }

    // --- auth / devices
    suspend fun health(): Health = get("/health")
    suspend fun me(): Me = get("/auth/me")
    suspend fun devices(): List<Device> = get<DeviceList>("/devices").items
    /** Trades a pairing code for a device token (public; a wrong code is a 401 that does not mean "revoked"). */
    suspend fun claim(code: String, name: String, platform: String): Claim = post("/devices/claim", ClaimRequest(code, name.take(80), platform))
    /** The phone's Settings → Set up watch: a token for this phone's watch ("<phone> watch"), replacing its previous watch. */
    suspend fun setUpWatch(): WatchToken = post("/devices/watch", Empty())

    // --- library
    suspend fun home(): Home = get("/library/home")
    suspend fun items(type: String, parentId: String? = null, sort: String = "name", start: Int = 0, limit: Int = 100): ItemPage =
        get("/library/items?" + query("type" to type, "parentId" to parentId, "sort" to sort, "start" to start.toString(), "limit" to limit.toString()))
    suspend fun item(id: String): LibraryItem = get("/library/items/${seg(id)}")
    suspend fun children(id: String): ItemPage = get("/library/items/${seg(id)}/children")
    suspend fun search(q: String): ItemPage = get("/library/search?" + query("q" to q))

    /** Artwork URL for an item ("…/Primary?tag=…") at a width; null when the item has none. */
    fun imageUrl(path: String?, width: Int): String? = path?.let { url(it + (if ('?' in it) "&" else "?") + "w=$width") }

    // --- playback
    suspend fun playbackInfo(id: String, req: PlaybackRequest): PlaybackInfo = post("/playback/${seg(id)}/info", req)
    suspend fun progress(r: ProgressReport) = postNoContent("/playback/progress", r)

    // --- discover
    suspend fun discover(q: String, kind: String): List<DiscoverResult> = get<DiscoverPage>("/discover/search?" + query("q" to q, "kind" to kind)).items
    suspend fun discoverGet(kind: String, foreignId: String): GetResult = post("/discover/get", GetRequest(kind, foreignId))

    // --- downloads (server queue)
    suspend fun downloads(): Downloads = get("/downloads")
    suspend fun downloadAction(source: String, id: String, action: String) = postEmpty("/downloads/${seg(source)}/${seg(id)}/${seg(action)}")
    suspend fun downloadHistory(): History = get("/downloads/history")
    suspend fun releases(arr: String, itemId: Long): List<Release> = get<Releases>("/downloads/${seg(arr)}/$itemId/releases").items
    suspend fun grab(arr: String, r: Release) = postNoContent("/downloads/${seg(arr)}/releases/grab", GrabRequest(r.guid, r.indexerId))

    // --- discs
    suspend fun discs(): Discs = get("/discs")
    suspend fun discAction(drive: String, action: String) = postEmpty("/discs/${seg(drive)}/${seg(action)}")
    suspend fun setAutoArchive(on: Boolean) { putNoContent("/discs/auto-archive", OnOff(on)) }
    suspend fun discHistory(): DiscHistory = get("/discs/history")

    // --- settings (the subset a device token may read)
    suspend fun vpn(): VpnState = get("/settings/vpn")
    suspend fun storage(): Storage = get("/settings/storage")
    suspend fun services(): Services = get("/settings/services")
    suspend fun backups(): Backups = get("/settings/backups")

    // --- offline copies
    suspend fun queueOffline(itemId: String, profile: String): Long = post<OfflineRequest, OfflineQueued>("/offline/${seg(itemId)}", OfflineRequest(profile)).jobId
    suspend fun offlineJob(jobId: Long): OfflineJob = get("/offline/jobs/$jobId")
    fun offlineFileRequest(jobId: Long, from: Long): Request = request("/api/v1/offline/jobs/$jobId/file").apply { if (from > 0) header("Range", "bytes=$from-") }.build()

    /** The SSE feed request (/api/v1/events); read it with [SseReader]. */
    fun eventsRequest(): Request = request("/api/v1/events").header("Accept", "text/event-stream").build()

    @kotlinx.serialization.Serializable data class DeviceList(val items: List<Device> = emptyList())

    companion object {
        val JSON = "application/json".toMediaType()
        private fun seg(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
        fun query(vararg kv: Pair<String, String?>) = kv.filter { it.second != null }.joinToString("&") { (k, v) -> "$k=${seg(v!!)}" }
    }
}
