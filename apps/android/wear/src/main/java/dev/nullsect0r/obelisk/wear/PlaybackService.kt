package dev.nullsect0r.obelisk.wear

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.core.app.NotificationCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaNotification
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.MediaStyleNotificationHelper
import androidx.wear.ongoing.OngoingActivity
import androidx.wear.ongoing.Status
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.ListenableFuture
import dev.nullsect0r.obelisk.core.AndroidCaps
import dev.nullsect0r.obelisk.core.ApiException
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.PlaybackRequest
import dev.nullsect0r.obelisk.core.ProgressReport
import dev.nullsect0r.obelisk.core.UnauthorizedException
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

/** LibraryItem / download → Media3 MediaItem (metadata only; the service resolves the URI). */
object MediaItems {
    const val EXTRA_ART = "obelisk.art"

    fun track(i: LibraryItem): MediaItem = MediaItem.Builder().setMediaId(i.id).setMediaMetadata(
        MediaMetadata.Builder()
            .setTitle(i.name)
            .setArtist(i.artists.joinToString(", ") { it.name }.ifEmpty { i.artistLine })
            .setAlbumArtist(i.albumArtist)
            .setAlbumTitle(i.album)
            .setTrackNumber(i.trackNumber)
            .setDurationMs(i.runtimeSec?.let { it * 1000L })
            .setIsPlayable(true).setIsBrowsable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .setExtras(Bundle().apply { i.image?.let { putString(EXTRA_ART, it) } })
            .build(),
    ).build()

    fun download(e: DownloadEntry): MediaItem = MediaItem.Builder().setMediaId(e.itemId).setMediaMetadata(
        MediaMetadata.Builder()
            .setTitle(e.name)
            .setArtist(e.artist)
            .setAlbumTitle(e.album ?: e.groupName)
            .setDurationMs(e.durationSec?.let { it * 1000L })
            .setIsPlayable(true).setIsBrowsable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
            .setExtras(Bundle().apply { (e.art ?: e.artPath)?.let { putString(EXTRA_ART, it) } })
            .build(),
    ).build()
}

/**
 * Playback on the watch (PLAN §19): one ExoPlayer behind a MediaSession in a MediaSessionService,
 * so it plays on in the background with an ongoing activity (the watch face's playing chip), and the
 * system media controls, the tile and the app all drive the same player.
 *
 * Media ids are Jellyfin item ids, resolved in [resolve]: the downloaded file when there is one (no
 * network needed), else POST /playback/{id}/info and its /api/v1/stream URL (OkHttp adds the token).
 * Positions go to POST /playback/progress (start / every 10 s / stopped), as on the phone; when that
 * fails they wait locally and [SyncWorker] sends them later.
 *
 * Output: [OutputGuard] lets "play" through only to a headset, or to the speaker as the fallback;
 * otherwise it opens Wear's output switcher and resumes when a headset connects.
 */
@UnstableApi
class PlaybackService : MediaSessionService() {
    private lateinit var exo: ExoPlayer
    private lateinit var player: OutputGuard
    private lateinit var session: MediaSession
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private data class Playing(val playSessionId: String?, val mediaSourceId: String?, val mode: String)
    private val playing = ConcurrentHashMap<String, Playing>()
    private var current: String? = null
    private var lastPosSec = 0.0
    private var ticker: Job? = null

    override fun onCreate() {
        super.onCreate()
        WatchGraph.init(application)
        AudioOutputs.init(this)
        val data = DefaultDataSource.Factory(this, OkHttpDataSource.Factory(WatchGraph.http))
        exo = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(data))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            // A headset that disconnects pauses playback (it doesn't jump to the speaker).
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        player = OutputGuard(exo, this)
        exo.addListener(reporter)
        exo.addListener(surfaces)
        session = MediaSession.Builder(this, player)
            .setId("obelisk")
            .setSessionActivity(openNowPlaying(this))
            .setCallback(Callback())
            .build()
        setMediaNotificationProvider(WearNotificationProvider(this))
        AudioOutputs.onHeadsetConnected = { scope.launch { player.headsetConnected() } }
        // Unpaired or revoked: stop streaming (downloads keep playing only while paired, like the phone).
        scope.launch {
            WatchGraph.session.collect { s -> if (s == null && exo.mediaItemCount > 0) { exo.stop(); exo.clearMediaItems() } }
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!exo.playWhenReady || exo.mediaItemCount == 0) stopSelf()
    }

    override fun onDestroy() {
        current?.let { report("stopped", it, exo.currentPosition / 1000.0, true) }
        ticker?.cancel()
        AudioOutputs.onHeadsetConnected = null
        WatchGraph.prefs.nowPlaying = null
        WatchSurfaces.update(this)
        session.release()
        exo.release()
        scope.cancel()
        super.onDestroy()
    }

    // ---------------------------------------------------------------- resolving media ids

    private data class Resolved(val item: MediaItem, val resumeMs: Long?)

    private suspend fun resolve(requested: MediaItem): Resolved {
        val id = requested.mediaId
        val local = DownloadQueue.localFile(id)
        if (local != null) {
            playing[id] = Playing(null, null, "direct")
            val meta = if (requested.mediaMetadata.title != null) requested.mediaMetadata else MediaItems.download(DownloadQueue.entry(id)!!).mediaMetadata
            return Resolved(requested.buildUpon().setUri(Uri.fromFile(local)).setMediaMetadata(meta).build(), null)
        }
        val api = WatchGraph.api ?: throw UnauthorizedException("not paired")
        val meta = if (requested.mediaMetadata.title != null) requested.mediaMetadata else MediaItems.track(api.item(id)).mediaMetadata
        val info = api.playbackInfo(id, PlaybackRequest(caps = AndroidCaps.caps(hevc = false, av1 = false), maxBitrate = if (WatchGraph.prefs.dataSaver) 256_000 else null))
        playing[id] = Playing(info.playSessionId, info.mediaSourceId, info.mode)
        val item = requested.buildUpon()
            .setUri(api.url(info.url))
            .setMimeType(if (info.hls) MimeTypes.APPLICATION_M3U8 else null)
            .setMediaMetadata(meta)
            .build()
        return Resolved(item, null)
    }

    private suspend fun resolveAll(items: List<MediaItem>): List<Resolved?> = kotlinx.coroutines.coroutineScope {
        items.map { mi -> async { runCatching { resolve(mi) }.onFailure { if (it is UnauthorizedException) throw it }.getOrNull() } }.awaitAll()
    }

    private inner class Callback : MediaSession.Callback {
        override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>): ListenableFuture<List<MediaItem>> =
            scope.future { resolveAll(mediaItems).mapNotNull { it?.item }.ifEmpty { throw IOException("Not available offline") } }

        override fun onSetMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>, startIndex: Int, startPositionMs: Long): ListenableFuture<MediaSession.MediaItemsWithStartPosition> =
            scope.future {
                val r = resolveAll(mediaItems)
                val ok = r.filterNotNull()
                if (ok.isEmpty()) throw IOException("Not available offline")
                val start = startIndex.coerceIn(0, mediaItems.lastIndex)
                // Skip unplayable items before the start so the chosen one stays the start.
                val newIndex = r.take(start).count { it != null }.coerceAtMost(ok.lastIndex)
                MediaSession.MediaItemsWithStartPosition(ok.map { it.item }, newIndex, if (startPositionMs == C.TIME_UNSET) 0L else startPositionMs)
            }
    }

    // ---------------------------------------------------------------- progress reporting (as on the phone)

    private val reporter = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            current?.let { report("stopped", it, lastPosSec, true) }
            current = mediaItem?.mediaId
            lastPosSec = 0.0
            current?.let { report("start", it, exo.currentPosition / 1000.0, !exo.isPlaying) }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            current?.let { report("progress", it, exo.currentPosition / 1000.0, !isPlaying) }
            ticker?.cancel()
            if (isPlaying) ticker = scope.launch {
                while (isActive) {
                    delay(10_000)
                    current?.let { report("progress", it, exo.currentPosition / 1000.0, false) }
                }
            }
        }

        override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
            if (reason == Player.DISCONTINUITY_REASON_SEEK && newPosition.mediaItem?.mediaId == current) {
                current?.let { report("progress", it, newPosition.positionMs / 1000.0, !exo.isPlaying) }
            }
        }

        override fun onPlaybackStateChanged(state: Int) {
            if (state == Player.STATE_ENDED) current?.let { report("stopped", it, exo.currentPosition / 1000.0, true) }
        }
    }

    private fun report(event: String, itemId: String, positionSec: Double, paused: Boolean) {
        if (itemId == current) lastPosSec = positionSec
        val p = playing[itemId]
        scope.launch(Dispatchers.IO) {
            val sent = try {
                WatchGraph.api?.progress(ProgressReport(event, itemId, positionSec, p?.mediaSourceId, p?.playSessionId, paused, p?.mode ?: "direct")) != null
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

    // ---------------------------------------------------------------- tile + complication

    private val surfaces = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            if (events.containsAny(Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_MEDIA_METADATA_CHANGED, Player.EVENT_TIMELINE_CHANGED)) {
                val mi = player.currentMediaItem
                val np = if (mi == null) null else NowPlaying(
                    itemId = mi.mediaId, title = mi.mediaMetadata.title?.toString().orEmpty(), artist = mi.mediaMetadata.artist?.toString(),
                    album = mi.mediaMetadata.albumTitle?.toString(), playing = player.isPlaying || (player.playWhenReady && player.playbackState == Player.STATE_BUFFERING),
                    hasNext = player.hasNextMediaItem(), hasPrevious = player.hasPreviousMediaItem() || player.currentPosition > 3000, updatedAt = System.currentTimeMillis(),
                )
                val old = WatchGraph.prefs.nowPlaying
                if (old?.copy(updatedAt = 0) != np?.copy(updatedAt = 0)) {
                    WatchGraph.prefs.nowPlaying = np
                    WatchSurfaces.update(this@PlaybackService)
                }
            }
        }
    }

    companion object {
        fun openNowPlaying(ctx: Context): PendingIntent = PendingIntent.getActivity(
            ctx, 1, Intent(ctx, WearActivity::class.java).putExtra(WearActivity.EXTRA_OPEN, WearActivity.OPEN_NOW_PLAYING).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}

/**
 * The output rule in front of the player: "play" from anywhere (the app, the tile, the system media
 * controls, a headset button) goes through [OutputPolicy]. With no headset and no speaker fallback it
 * opens Wear's output switcher and plays as soon as a headset connects.
 */
@UnstableApi
class OutputGuard(player: ExoPlayer, private val ctx: Context) : ForwardingPlayer(player) {
    /** A play is waiting for a headset (the switcher is open). */
    @Volatile var waiting = false; private set

    private fun allowed(): Boolean = when (AudioOutputs.decide()) {
        OutputPolicy.Decision.HEADSET, OutputPolicy.Decision.SPEAKER -> { waiting = false; true }
        OutputPolicy.Decision.ASK -> {
            waiting = true
            AudioOutputs.launchSwitcher(ctx)
            false
        }
    }

    override fun play() { if (allowed()) super.play() }

    override fun setPlayWhenReady(playWhenReady: Boolean) {
        if (!playWhenReady) { waiting = false; super.setPlayWhenReady(false) } else if (allowed()) super.setPlayWhenReady(true)
    }

    fun headsetConnected() {
        if (waiting && mediaItemCount > 0) { waiting = false; super.play() }
    }
}

/**
 * The media notification with an ongoing activity: while playing, the watch face shows the Obelisk
 * chip (tap → Now Playing), and the recents list keeps the app. Previous / play-pause / next.
 */
@UnstableApi
class WearNotificationProvider(private val ctx: Context) : MediaNotification.Provider {
    override fun createNotification(
        mediaSession: MediaSession,
        mediaButtonPreferences: ImmutableList<CommandButton>,
        actionFactory: MediaNotification.ActionFactory,
        onNotificationChangedCallback: MediaNotification.Provider.Callback,
    ): MediaNotification {
        val p = mediaSession.player
        val meta = p.mediaMetadata
        val title = meta.title?.toString() ?: "Obelisk"
        val artist = meta.artist?.toString()
        val open = mediaSession.sessionActivity ?: PlaybackService.openNowPlaying(ctx)
        val playingNow = p.playWhenReady && p.playbackState != Player.STATE_ENDED && p.playbackState != Player.STATE_IDLE
        val b = NotificationCompat.Builder(ctx, WearApp.CH_PLAYBACK)
            .setSmallIcon(R.drawable.ic_stat_obelisk)
            .setContentTitle(title)
            .setContentText(artist)
            .setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(playingNow)
            .setSilent(true)
            .setDeleteIntent(actionFactory.createMediaActionPendingIntent(mediaSession, Player.COMMAND_STOP.toLong()))
        b.addAction(actionFactory.createMediaAction(mediaSession, IconCompat.createWithResource(ctx, R.drawable.ic_prev), "Previous", Player.COMMAND_SEEK_TO_PREVIOUS))
        b.addAction(
            if (playingNow) actionFactory.createMediaAction(mediaSession, IconCompat.createWithResource(ctx, R.drawable.ic_pause), "Pause", Player.COMMAND_PLAY_PAUSE)
            else actionFactory.createMediaAction(mediaSession, IconCompat.createWithResource(ctx, R.drawable.ic_play), "Play", Player.COMMAND_PLAY_PAUSE),
        )
        b.addAction(actionFactory.createMediaAction(mediaSession, IconCompat.createWithResource(ctx, R.drawable.ic_next), "Next", Player.COMMAND_SEEK_TO_NEXT))
        b.setStyle(MediaStyleNotificationHelper.MediaStyle(mediaSession).setShowActionsInCompactView(0, 1, 2))
        if (playingNow) {
            OngoingActivity.Builder(ctx, NOTIFICATION_ID, b)
                .setStaticIcon(R.drawable.ic_stat_obelisk)
                .setTouchIntent(open)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
                .setStatus(Status.Builder().addTemplate(listOfNotNull(title, artist).joinToString(" · ")).build())
                .build()
                .apply(ctx)
        }
        return MediaNotification(NOTIFICATION_ID, b.build())
    }

    override fun handleCustomCommand(session: MediaSession, action: String, extras: Bundle): Boolean = false

    companion object { const val NOTIFICATION_ID = 4301 }
}
