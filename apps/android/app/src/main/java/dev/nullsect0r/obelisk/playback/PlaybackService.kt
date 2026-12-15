package dev.nullsect0r.obelisk.playback

import android.app.PendingIntent
import android.content.Intent
import android.media.MediaCodecList
import android.net.Uri
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.MainActivity
import dev.nullsect0r.obelisk.R
import dev.nullsect0r.obelisk.core.AndroidCaps
import dev.nullsect0r.obelisk.core.ApiException
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.Node
import dev.nullsect0r.obelisk.core.PlaybackRequest
import dev.nullsect0r.obelisk.core.ProgressReport
import dev.nullsect0r.obelisk.core.UnauthorizedException
import dev.nullsect0r.obelisk.offline.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * All playback (music and video) runs here: one ExoPlayer behind a MediaLibrarySession, so the
 * notification, lock screen, headset buttons and Android Auto all drive the same player.
 *
 * Media ids are Jellyfin item ids. [resolve] turns one into something playable: the offline copy
 * when there is one (no network needed), else POST /playback/{id}/info with Android's caps and its
 * /api/v1/stream URL (progressive or HLS; OkHttp adds the bearer token).
 * Positions go to POST /playback/progress (start / every 10 s / stopped); when that fails (offline)
 * they wait in the local DB and SyncWorker sends them later.
 */
@UnstableApi
class PlaybackService : MediaLibraryService() {
    private lateinit var player: ExoPlayer
    private lateinit var session: MediaLibrarySession
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** Server playback session per item (null for offline copies). */
    private data class Playing(val itemId: String, val playSessionId: String?, val mediaSourceId: String?, val mode: String, val local: Boolean)
    private val playing = ConcurrentHashMap<String, Playing>()
    private var current: String? = null
    private var lastPosSec = 0.0
    private var ticker: Job? = null
    private val searches = ConcurrentHashMap<String, List<MediaItem>>()

    override fun onCreate() {
        super.onCreate()
        val http = OkHttpDataSource.Factory(Graph.http)
        val data = DefaultDataSource.Factory(this, http)
        player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(data))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        player.addListener(reporter)
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).putExtra("open", "nowplaying"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        session = MediaLibrarySession.Builder(this, player, Callback())
            .setSessionActivity(open)
            .setBitmapLoader(CacheBitmapLoader(DataSourceBitmapLoader(MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor()), DefaultDataSource.Factory(this))))
            .build()
        setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.ic_stat_obelisk) })
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady || player.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        current?.let { report("stopped", it, player.currentPosition / 1000.0, true) }
        ticker?.cancel()
        session.release()
        player.release()
        scope.cancel()
        super.onDestroy()
    }

    // ---------------------------------------------------------------- resolving media ids

    private val caps by lazy {
        val names = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder }.flatMap { it.supportedTypes.toList() }.toSet()
        AndroidCaps.caps(hevc = MimeTypes.VIDEO_H265 in names, av1 = MimeTypes.VIDEO_AV1 in names)
    }

    private data class Resolved(val item: MediaItem, val resumeMs: Long?)

    private suspend fun resolve(requested: MediaItem): Resolved {
        val id = requested.mediaId
        val type = requested.mediaMetadata.extras?.getString(MediaItems.EXTRA_TYPE)
        val off = Graph.offline.get(id)?.takeIf { it.done && it.file != null && File(it.file).exists() }
        val pos = Graph.db.positions().get(id)
        if (off != null) {
            playing[id] = Playing(id, null, null, "direct", local = true)
            val meta = if (requested.mediaMetadata.title != null) requested.mediaMetadata else MediaItems.offline(off).mediaMetadata
            val item = requested.buildUpon().setUri(Uri.fromFile(File(off.file!!))).setMediaMetadata(meta).build()
            return Resolved(item, pos?.positionSec?.let { (it * 1000).toLong() })
        }
        val api = Graph.api ?: throw UnauthorizedException("not paired")
        val meta = if (requested.mediaMetadata.title != null) requested.mediaMetadata else MediaItems.playable(api.item(id)).mediaMetadata
        val info = api.playbackInfo(id, PlaybackRequest(caps = caps))
        playing[id] = Playing(id, info.playSessionId, info.mediaSourceId, info.mode, local = false)
        val subs = info.subtitles.map { s ->
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(api.url(s.url)))
                .setMimeType(MimeTypes.TEXT_VTT).setLanguage(s.language).setLabel(s.title).setId("ext-${s.index}")
                .setSelectionFlags((if (s.default) C.SELECTION_FLAG_DEFAULT else 0) or (if (s.forced) C.SELECTION_FLAG_FORCED else 0))
                .build()
        }
        val item = requested.buildUpon()
            .setUri(api.url(info.url))
            .setMimeType(if (info.hls) MimeTypes.APPLICATION_M3U8 else null)
            .setSubtitleConfigurations(subs)
            .setMediaMetadata(meta)
            .build()
        // A position recorded offline that the server hasn't heard about yet wins over the server's.
        val resume = if (pos?.pending == true) pos.positionSec else info.startSec
        return Resolved(item, (resume * 1000).toLong().takeIf { it > 0 })
    }

    private suspend fun resolveAll(items: List<MediaItem>): List<Resolved?> = kotlinx.coroutines.coroutineScope {
        items.map { mi -> async { runCatching { resolve(mi) }.onFailure { if (it is UnauthorizedException) throw it }.getOrNull() } }.awaitAll()
    }

    // ---------------------------------------------------------------- session callback (controllers + Android Auto)

    private inner class Callback : MediaLibrarySession.Callback {
        override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> =
            com.google.common.util.concurrent.Futures.immediateFuture(LibraryResult.ofItem(MediaItems.folder(Node.Root.id, "Obelisk"), params))

        override fun onGetChildren(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, parentId: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            scope.future {
                val all = runCatching { LibraryTree.children(parentId) }.getOrElse { emptyList() }
                val from = (page * pageSize).coerceAtMost(all.size)
                LibraryResult.ofItemList(ImmutableList.copyOf(all.subList(from, (from + pageSize).coerceAtMost(all.size))), params)
            }

        override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> = scope.future {
            val n = Node.parse(mediaId)
            val item = when (n) {
                is Node.Playable -> Graph.offline.get(mediaId)?.takeIf { it.done }?.let(MediaItems::offline) ?: Graph.api?.let { runCatching { MediaItems.playable(it.item(mediaId)) }.getOrNull() }
                null -> null
                else -> MediaItems.folder(n.id, Node.title(n))
            }
            if (item != null) LibraryResult.ofItem(item, null) else LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
        }

        override fun onSearch(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> = scope.future {
            val found = runCatching { Graph.api?.search(query)?.items.orEmpty().filter { it.type in setOf("track", "album", "artist", "playlist") }.mapNotNull(MediaItems::browse) }.getOrElse { emptyList() }
            searches[query] = found
            session.notifySearchResultChanged(browser, query, found.size, params)
            LibraryResult.ofVoid()
        }

        override fun onGetSearchResult(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, page: Int, pageSize: Int, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val all = searches[query].orEmpty()
            val from = (page * pageSize).coerceAtMost(all.size)
            return com.google.common.util.concurrent.Futures.immediateFuture(LibraryResult.ofItemList(ImmutableList.copyOf(all.subList(from, (from + pageSize).coerceAtMost(all.size))), params))
        }

        override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>): ListenableFuture<List<MediaItem>> =
            scope.future { resolveAll(mediaItems).mapNotNull { it?.item }.ifEmpty { throw IOException("Not available offline") } }

        override fun onSetMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<MediaSession.MediaItemsWithStartPosition> =
            scope.future {
                // Android Auto (or another browser) picks one track: play its album / offline group from there.
                val (items, startAt) = if (mediaItems.size == 1 && controller.packageName != packageName) expandTrack(mediaItems[0]) else mediaItems to startIndex
                val r = resolveAll(items)
                val ok = r.filterNotNull()
                if (ok.isEmpty()) throw IOException("Not available offline")
                val start = startAt.coerceAtLeast(0).coerceAtMost(items.lastIndex)
                // Skip unplayable items before the start so the chosen one stays the start.
                val newIndex = r.take(start).count { it != null }.coerceAtMost(ok.lastIndex)
                val first = ok[newIndex]
                val isVideo = MediaItems.isVideo(first.item.mediaMetadata.extras?.getString(MediaItems.EXTRA_TYPE))
                val pos = when {
                    startPositionMs != C.TIME_UNSET -> startPositionMs
                    isVideo && first.resumeMs != null && (first.item.mediaMetadata.durationMs ?: Long.MAX_VALUE) - first.resumeMs > 30_000 -> first.resumeMs
                    else -> 0L
                }
                MediaSession.MediaItemsWithStartPosition(ok.map { it.item }, newIndex, pos)
            }
    }

    private suspend fun expandTrack(mi: MediaItem): Pair<List<MediaItem>, Int> = runCatching {
        val id = mi.mediaId
        Graph.offline.get(id)?.takeIf { it.done && it.isAudio }?.let { e ->
            val group = Graph.db.offline().group(e.groupId).filter { it.done }
            return group.map(MediaItems::offline) to group.indexOfFirst { it.itemId == id }
        }
        val api = Graph.api ?: return listOf(mi) to 0
        val item = api.item(id)
        val album = item.albumId?.takeIf { item.isAudio } ?: return listOf(mi) to 0
        val tracks = api.children(album).items.filter { it.isAudio }
        val i = tracks.indexOfFirst { it.id == id }
        if (i < 0) listOf(mi) to 0 else tracks.map(MediaItems::playable) to i
    }.getOrElse { listOf(mi) to 0 }

    // ---------------------------------------------------------------- progress reporting

    private val reporter = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            current?.let { report("stopped", it, lastPosSec, true) }
            current = mediaItem?.mediaId
            lastPosSec = 0.0
            current?.let { report("start", it, player.currentPosition / 1000.0, !player.isPlaying) }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            current?.let { report("progress", it, player.currentPosition / 1000.0, !isPlaying) }
            ticker?.cancel()
            if (isPlaying) ticker = scope.launch {
                while (isActive) {
                    delay(10_000)
                    current?.let { report("progress", it, player.currentPosition / 1000.0, false) }
                }
            }
        }

        override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
            if (reason == Player.DISCONTINUITY_REASON_SEEK && newPosition.mediaItem?.mediaId == current) {
                current?.let { report("progress", it, newPosition.positionMs / 1000.0, !player.isPlaying) }
            }
        }

        override fun onPlaybackStateChanged(state: Int) {
            if (state == Player.STATE_ENDED) current?.let { report("stopped", it, player.currentPosition / 1000.0, true) }
        }
    }

    private fun report(event: String, itemId: String, positionSec: Double, paused: Boolean) {
        if (itemId == current) lastPosSec = positionSec
        val p = playing[itemId]
        scope.launch(Dispatchers.IO) {
            val sent = try {
                Graph.api?.progress(ProgressReport(event, itemId, positionSec, p?.mediaSourceId, p?.playSessionId, paused, p?.mode ?: "direct")) != null
            } catch (_: UnauthorizedException) {
                false
            } catch (_: ApiException) {
                true // the server answered; retrying won't help
            } catch (_: IOException) {
                false
            }
            SyncWorker.record(itemId, positionSec, sent)
        }
    }
}
