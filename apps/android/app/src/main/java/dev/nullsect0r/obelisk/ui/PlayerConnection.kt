package dev.nullsect0r.obelisk.ui

import android.content.ComponentName
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.MoreExecutors
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.data.OfflineEntry
import dev.nullsect0r.obelisk.playback.MediaItems
import dev.nullsect0r.obelisk.playback.PlaybackService
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow

/** The UI's MediaController to [PlaybackService] (one per process, connected lazily). */
object PlayerConnection {
    val controller = MutableStateFlow<MediaController?>(null)
    /** The last playback error, shown as a banner. */
    val error = MutableStateFlow<String?>(null)
    private var connecting = false

    fun connect(context: Context) {
        if (controller.value != null || connecting) return
        connecting = true
        val f = MediaController.Builder(context, SessionToken(context, ComponentName(context, PlaybackService::class.java))).buildAsync()
        f.addListener({
            connecting = false
            runCatching { f.get() }.getOrNull()?.let { c ->
                c.addListener(object : Player.Listener {
                    override fun onPlayerError(e: PlaybackException) { error.value = e.cause?.message ?: e.message }
                })
                controller.value = c
            }
        }, MoreExecutors.directExecutor())
    }

    fun play(items: List<MediaItem>, index: Int = 0, positionMs: Long = C.TIME_UNSET) {
        val c = controller.value ?: return
        error.value = null
        c.setMediaItems(items, index, positionMs)
        c.prepare()
        c.play()
    }

    fun playLibrary(items: List<LibraryItem>, index: Int = 0) = play(items.filter { it.isPlayable }.map(MediaItems::playable), items.filter { it.isPlayable }.indexOf(items.getOrNull(index)).coerceAtLeast(0))
    fun playOffline(items: List<OfflineEntry>, index: Int = 0) = play(items.map(MediaItems::offline), index)
    fun enqueue(items: List<LibraryItem>) { controller.value?.addMediaItems(items.filter { it.isPlayable }.map(MediaItems::playable)) }
}

/** A snapshot of the player for Compose, refreshed on every player event and twice a second while playing. */
class PlayerUi(val item: MediaItem?, val isPlaying: Boolean, val positionMs: Long, val durationMs: Long, val index: Int, val count: Int, val buffering: Boolean) {
    val isVideo get() = MediaItems.isVideo(item?.mediaMetadata?.extras?.getString(MediaItems.EXTRA_TYPE))
}

@Composable
fun rememberPlayerUi(): PlayerUi {
    val c by PlayerConnection.controller.collectAsState()
    var tick by remember { mutableLongStateOf(0L) }
    var state by remember { mutableStateOf(PlayerUi(null, false, 0, 0, 0, 0, false)) }
    fun snap(p: Player) = PlayerUi(p.currentMediaItem, p.isPlaying, p.currentPosition, p.duration.takeIf { it != C.TIME_UNSET } ?: 0, p.currentMediaItemIndex, p.mediaItemCount, p.playbackState == Player.STATE_BUFFERING)
    DisposableEffect(c) {
        val p = c
        val l = object : Player.Listener { override fun onEvents(player: Player, events: Player.Events) { state = snap(player) } }
        p?.addListener(l); p?.let { state = snap(it) }
        onDispose { p?.removeListener(l) }
    }
    LaunchedEffect(c, state.isPlaying) {
        while (c != null && state.isPlaying) { delay(500); state = snap(c!!); tick++ }
    }
    return state
}
