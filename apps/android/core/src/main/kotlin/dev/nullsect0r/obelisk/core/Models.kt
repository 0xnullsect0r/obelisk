package dev.nullsect0r.obelisk.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/**
 * /api/v1 shapes (docs/api.yaml). Only the fields the app reads; unknown keys are ignored so a newer
 * server never breaks an older app.
 */
val ObeliskJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    encodeDefaults = true
}

@Serializable data class Health(val ok: Boolean = false, val version: String = "")
@Serializable data class Me(val signedIn: Boolean = false, val kind: String? = null)
@Serializable data class Claim(val token: String, val deviceId: String)
@Serializable data class ClaimRequest(val code: String, val name: String, val platform: String)
@Serializable data class WatchToken(val token: String, val deviceId: String, val name: String = "")
@Serializable class Empty

@Serializable data class Device(
    val id: String,
    val name: String = "",
    val platform: String? = null,
    val createdAt: Long = 0,
    val lastSeenAt: Long? = null,
    val current: Boolean = false,
    /** For a watch: the phone that set it up. */
    val parentId: String? = null,
)

@Serializable data class Ref(val id: String = "", val name: String = "")

@Serializable data class UserData(
    val positionSec: Int = 0,
    val played: Boolean = false,
    val percent: Double? = null,
    val favorite: Boolean = false,
    val unplayed: Int? = null,
)

@Serializable data class LibraryItem(
    val id: String,
    val type: String = "",
    val name: String = "",
    val year: Int? = null,
    val overview: String? = null,
    val runtimeSec: Int? = null,
    val parentId: String? = null,
    val seriesId: String? = null,
    val seriesName: String? = null,
    val seasonId: String? = null,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val trackNumber: Int? = null,
    val discNumber: Int? = null,
    val albumId: String? = null,
    val album: String? = null,
    val artists: List<Ref> = emptyList(),
    val albumArtist: String? = null,
    val image: String? = null,
    val backdrop: String? = null,
    val userData: UserData = UserData(),
    val childCount: Int? = null,
    val genres: List<String> = emptyList(),
    val officialRating: String? = null,
    val isFolder: Boolean = false,
    // ItemDetail only
    val mediaSourceId: String? = null,
    val container: String? = null,
    val sizeBytes: Long? = null,
    val streams: Streams? = null,
    val people: List<Person> = emptyList(),
) {
    val isAudio get() = type == "track"
    val isVideo get() = type == "movie" || type == "episode" || type == "video"
    val isPlayable get() = isAudio || isVideo
    /** "Kevin MacLeod", or the first artist. */
    val artistLine get() = albumArtist ?: artists.firstOrNull()?.name
    /** "S2 · E5" for episodes. */
    val episodeLabel get() = if (type == "episode") listOfNotNull(seasonNumber?.let { "S$it" }, episodeNumber?.let { "E$it" }).joinToString(" · ") else null
}

@Serializable data class Person(val name: String = "", val role: String? = null, val kind: String? = null)

@Serializable data class VideoStream(val index: Int = 0, val title: String = "", val codec: String? = null, val width: Int? = null, val height: Int? = null)
@Serializable data class AudioStream(val index: Int = 0, val title: String = "", val language: String? = null, val codec: String? = null, val channels: Int? = null, val default: Boolean = false)
@Serializable data class SubtitleStream(val index: Int = 0, val title: String = "", val language: String? = null, val forced: Boolean = false, val external: Boolean = false, val text: Boolean = true)
@Serializable data class Streams(
    val video: List<VideoStream> = emptyList(),
    val audio: List<AudioStream> = emptyList(),
    val subtitle: List<SubtitleStream> = emptyList(),
)

@Serializable data class ItemPage(val items: List<LibraryItem> = emptyList(), val total: Int = 0)
@Serializable data class Latest(val movies: List<LibraryItem> = emptyList(), val shows: List<LibraryItem> = emptyList(), val music: List<LibraryItem> = emptyList())
@Serializable data class Home(val resume: List<LibraryItem> = emptyList(), val nextUp: List<LibraryItem> = emptyList(), val latest: Latest = Latest())

@Serializable data class Caps(val video: List<String>, val audio: List<String>, val containers: List<String>)

@Serializable data class PlaybackRequest(
    val caps: Caps,
    val mediaSourceId: String? = null,
    val audioIndex: Int? = null,
    val subtitleIndex: Int? = null,
    val startSec: Double? = null,
    val maxBitrate: Int? = null,
    val forceTranscode: Boolean? = null,
)

@Serializable data class SubtitleTrack(val index: Int = 0, val title: String = "", val language: String? = null, val forced: Boolean = false, val default: Boolean = false, val url: String = "")

@Serializable data class PlaybackInfo(
    val itemId: String,
    val playSessionId: String = "",
    val mediaSourceId: String = "",
    val mode: String = "direct",
    val url: String,
    val hls: Boolean = false,
    val container: String? = null,
    val durationSec: Int? = null,
    val startSec: Double = 0.0,
    val audioIndex: Int? = null,
    val subtitleIndex: Int = -1,
    val streams: Streams = Streams(),
    val subtitles: List<SubtitleTrack> = emptyList(),
)

@Serializable data class ProgressReport(
    val event: String,
    val itemId: String,
    val positionSec: Double,
    val mediaSourceId: String? = null,
    val playSessionId: String? = null,
    val paused: Boolean? = null,
    val mode: String? = null,
)

@Serializable data class DiscoverResult(
    val kind: String = "",
    val foreignId: String = "",
    val title: String = "",
    val year: Int? = null,
    val overview: String? = null,
    val image: String? = null,
    val subtitle: String? = null,
    val status: String = "not-added",
)
@Serializable data class DiscoverPage(val items: List<DiscoverResult> = emptyList())
@Serializable data class GetRequest(val kind: String, val foreignId: String)
@Serializable data class GetResult(val arr: String? = null, val id: Int? = null, val already: Boolean = false)

@Serializable data class VpnState(val on: Boolean = false, val configured: Boolean = false, val healthy: Boolean? = null, val publicIp: String? = null, val country: String? = null, val forwardedPort: Int? = null)
@Serializable data class ArrRef(val name: String? = null, val queueId: Long? = null, val itemId: Long? = null)
@Serializable data class DownloadItem(
    val id: String,
    val source: String = "",
    val title: String = "",
    val kind: String = "other",
    val status: String = "",
    val progress: Double = 0.0,
    val sizeBytes: Long = 0,
    val speedBps: Long = 0,
    val etaSec: Long? = null,
    val arr: ArrRef? = null,
    val error: String? = null,
)
@Serializable data class Downloads(val items: List<DownloadItem> = emptyList(), val vpn: VpnState? = null)
@Serializable data class HistoryItem(val arr: String = "", val id: Long = 0, val date: String? = null, val event: String = "", val title: String = "", val quality: String? = null, val failed: Boolean = false, val message: String? = null)
@Serializable data class History(val items: List<HistoryItem> = emptyList())
@Serializable data class Release(
    val guid: String,
    val indexerId: Int,
    val indexer: String? = null,
    val title: String = "",
    val sizeBytes: Long? = null,
    val seeders: Int? = null,
    val leechers: Int? = null,
    val protocol: String? = null,
    val quality: String? = null,
    val ageDays: Int? = null,
    val approved: Boolean = false,
    val rejections: List<String> = emptyList(),
)
@Serializable data class Releases(val items: List<Release> = emptyList())
@Serializable data class GrabRequest(val guid: String, val indexerId: Int)

@Serializable data class Drive(
    val id: String,
    val name: String = "",
    val state: String = "unavailable",
    val media: String? = null,
    val label: String? = null,
    val title: String? = null,
    val progress: Double? = null,
    val updatedAt: Long? = null,
)
@Serializable data class Discs(val drives: List<Drive> = emptyList(), val autoArchive: Boolean = false)
@Serializable data class DiscRip(val id: Long = 0, val driveId: String? = null, val kind: String? = null, val label: String? = null, val title: String? = null, val status: String = "", val error: String? = null, val startedAt: Long = 0, val finishedAt: Long? = null)
@Serializable data class DiscHistory(val items: List<DiscRip> = emptyList())
@Serializable data class OnOff(val on: Boolean)

@Serializable data class DiskSpace(val total: Long = 0, val used: Long = 0, val free: Long = 0)
@Serializable data class LibraryFolder(val name: String = "", val type: String? = null, val paths: List<String> = emptyList())
@Serializable data class Storage(val disks: Map<String, DiskSpace>? = null, val snapraid: JsonObject? = null, val libraries: List<LibraryFolder>? = null)
@Serializable data class Service(val name: String = "", val state: String? = null, val health: String? = null, val image: String? = null, val status: String? = null)
@Serializable data class Services(val services: List<Service> = emptyList(), val workerVersion: String? = null)
@Serializable data class BackupRun(val id: Long = 0, val status: String = "", val input: String? = null, val error: String? = null, val createdAt: Long = 0, val finishedAt: Long? = null)
@Serializable data class Backups(val runs: List<BackupRun> = emptyList())

@Serializable data class OfflineRequest(val profile: String)
@Serializable data class OfflineQueued(val jobId: Long)
@Serializable data class OfflineJob(val status: String = "", val progress: Double? = null, val sizeBytes: Long? = null, val ready: Boolean = false, val file: String? = null) {
    val failed get() = status == "failed" || status == "expired"
}

@Serializable data class ApiError(val error: String = "")
