package dev.nullsect0r.obelisk.ui

import android.app.Activity
import android.content.pm.ActivityInfo
import android.view.WindowManager
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.C
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import coil3.compose.AsyncImage
import dev.nullsect0r.obelisk.core.Fmt
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.playback.MediaItems
import dev.nullsect0r.obelisk.ui.theme.Ob
import dev.nullsect0r.obelisk.ui.theme.ObType

/** The bar above the bottom navigation while something plays. */
@Composable
fun MiniPlayer(onOpen: () -> Unit) {
    val p = rememberPlayerUi()
    val item = p.item ?: return
    if (p.isVideo) return
    val c by PlayerConnection.controller.collectAsState()
    Column(Modifier.fillMaxWidth().background(Ob.c.panel).clickable(onClick = onOpen).testTag("mini-player")) {
        Meter(if (p.durationMs > 0) p.positionMs.toFloat() / p.durationMs else 0f)
        Row(Modifier.padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(44.dp).background(Ob.c.panel2)) { AsyncImage(item.mediaMetadata.artworkUri, null, Modifier.fillMaxSize()) }
            Column(Modifier.weight(1f)) {
                Text(item.mediaMetadata.title?.toString() ?: "", style = ObType.body, color = Ob.c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(item.mediaMetadata.artist?.toString() ?: "", style = ObType.label, color = Ob.c.dim, maxLines = 1)
            }
            IconButton({ c?.let { if (it.isPlaying) it.pause() else it.play() } }) {
                Icon(if (p.isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow, if (p.isPlaying) "Pause" else "Play", tint = Ob.c.fg)
            }
            IconButton({ c?.seekToNextMediaItem() }, enabled = p.index < p.count - 1) { Icon(Icons.Filled.SkipNext, "Next", tint = Ob.c.fg) }
        }
    }
}

/** Now playing (music): artwork, scrubber, transport and the queue. */
@Composable
fun NowPlayingScreen(onBack: () -> Unit) {
    val p = rememberPlayerUi()
    val c by PlayerConnection.controller.collectAsState()
    val err by PlayerConnection.error.collectAsState()
    var scrub by remember { mutableStateOf<Float?>(null) }
    Column(Modifier.fillMaxSize()) {
        TopBar("Now playing", onBack)
        val item = p.item
        if (item == null) { Message("Nothing is playing."); return@Column }
        LazyColumn(Modifier.fillMaxSize()) {
            item {
                Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(Modifier.fillMaxWidth(0.8f).height(280.dp).background(Ob.c.panel)) { AsyncImage(item.mediaMetadata.artworkUri, null, Modifier.fillMaxSize()) }
                    Spacer(Modifier.height(16.dp))
                    Text(item.mediaMetadata.title?.toString() ?: "", style = ObType.heading, color = Ob.c.fg, maxLines = 2)
                    Text(listOfNotNull(item.mediaMetadata.artist, item.mediaMetadata.albumTitle).joinToString(" · "), style = ObType.mono, color = Ob.c.muted)
                    err?.let { Text(it, style = ObType.bodySmall, color = Ob.c.crit) }
                    Slider(
                        value = scrub ?: (if (p.durationMs > 0) p.positionMs.toFloat() / p.durationMs else 0f),
                        onValueChange = { scrub = it }, onValueChangeFinished = { scrub?.let { f -> c?.seekTo((f * p.durationMs).toLong()) }; scrub = null },
                        modifier = Modifier.testTag("scrubber"),
                        colors = SliderDefaults.colors(thumbColor = Ob.c.accentBright, activeTrackColor = Ob.c.accent, inactiveTrackColor = Ob.c.line),
                    )
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(Fmt.duration((p.positionMs / 1000).toInt()).ifEmpty { "0:00" }, style = ObType.mono, color = Ob.c.dim)
                        Text(Fmt.duration((p.durationMs / 1000).toInt()), style = ObType.mono, color = Ob.c.dim)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(24.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton({ c?.seekToPrevious() }) { Icon(Icons.Filled.SkipPrevious, "Previous", tint = Ob.c.fg, modifier = Modifier.size(36.dp)) }
                        IconButton({ c?.let { if (it.isPlaying) it.pause() else it.play() } }, Modifier.size(72.dp).background(Ob.c.accent)) {
                            Icon(if (p.isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow, if (p.isPlaying) "Pause" else "Play", tint = Ob.c.accentInk, modifier = Modifier.size(40.dp))
                        }
                        IconButton({ c?.seekToNextMediaItem() }) { Icon(Icons.Filled.SkipNext, "Next", tint = Ob.c.fg, modifier = Modifier.size(36.dp)) }
                    }
                }
                Label("Queue", Modifier.padding(start = 16.dp, bottom = 4.dp))
                HorizontalDivider(color = Ob.c.line)
            }
            val ctl = c
            val queue = if (ctl == null) emptyList() else (0 until ctl.mediaItemCount).map { ctl.getMediaItemAt(it) }
            itemsIndexed(queue) { i, m ->
                ListRow(m.mediaMetadata.title?.toString() ?: m.mediaId, m.mediaMetadata.artist?.toString(),
                    leading = { Text(if (i == p.index) "▶" else (i + 1).toString().padStart(2, '0'), style = ObType.mono, color = if (i == p.index) Ob.c.accentBright else Ob.c.dim) },
                    onClick = { c?.seekTo(i, 0); c?.play() })
            }
        }
    }
}

/**
 * Full-screen video: PlayerView bound to the shared MediaController (the session's player), audio and
 * subtitle track pick, landscape while open. Leaving pauses (video doesn't keep playing in the background).
 */
@OptIn(UnstableApi::class)
@Composable
fun VideoScreen(item: LibraryItem?, itemId: String, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val c by PlayerConnection.controller.collectAsState()
    val err by PlayerConnection.error.collectAsState()
    var tracksOpen by remember { mutableStateOf(false) }
    LaunchedEffect(c, itemId) {
        val ctl = c ?: return@LaunchedEffect
        if (ctl.currentMediaItem?.mediaId != itemId) {
            val mi = item?.let(MediaItems::playable) ?: androidx.media3.common.MediaItem.Builder().setMediaId(itemId).build()
            PlayerConnection.play(listOf(mi))
        } else ctl.play()
    }
    DisposableEffect(Unit) {
        val a = ctx as? Activity
        a?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        a?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val bars = a?.window?.let { androidx.core.view.WindowCompat.getInsetsController(it, it.decorView) }
        bars?.systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        bars?.hide(androidx.core.view.WindowInsetsCompat.Type.systemBars())
        onDispose {
            bars?.show(androidx.core.view.WindowInsetsCompat.Type.systemBars())
            a?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            a?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            PlayerConnection.controller.value?.pause()
        }
    }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(factory = { PlayerView(it).apply { setShowSubtitleButton(true); useController = true; keepScreenOn = true } },
            update = { it.player = c }, modifier = Modifier.fillMaxSize().testTag("video"))
        Row(Modifier.align(Alignment.TopEnd).padding(8.dp)) {
            IconButton({ tracksOpen = true }) { Icon(Icons.Filled.Subtitles, "Audio and subtitles", tint = Color.White) }
        }
        err?.let { Text(it, style = ObType.body, color = Ob.c.crit, modifier = Modifier.align(Alignment.Center).padding(24.dp)) }
    }
    if (tracksOpen) c?.let { TrackDialog(it) { tracksOpen = false } }
}

/** Audio-track and subtitle pick from the player's tracks (embedded + the server's external VTT). */
@Composable
private fun TrackDialog(player: androidx.media3.common.Player, onDismiss: () -> Unit) {
    val groups = player.currentTracks.groups
    fun options(type: Int) = groups.filter { it.type == type }.flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it) }.map { g to it } }
    val audio = options(C.TRACK_TYPE_AUDIO)
    val text = options(C.TRACK_TYPE_TEXT)
    fun name(g: Tracks.Group, i: Int) = g.getTrackFormat(i).let { f -> listOfNotNull(f.label, f.language, f.codecs).joinToString(" · ").ifEmpty { "Track ${i + 1}" } }
    AlertDialog(onDismissRequest = onDismiss, containerColor = Ob.c.panel, shape = androidx.compose.ui.graphics.RectangleShape,
        title = { Text("Audio & subtitles", style = ObType.title, color = Ob.c.fg) },
        text = {
            LazyColumn {
                item { Label("Audio") }
                itemsIndexed(audio) { _, (g, i) ->
                    TrackOption(name(g, i), g.isTrackSelected(i)) {
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build(); onDismiss()
                    }
                }
                item { Spacer(Modifier.height(12.dp)); Label("Subtitles") }
                item {
                    TrackOption("Off", text.none { (g, i) -> g.isTrackSelected(i) }) {
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build(); onDismiss()
                    }
                }
                itemsIndexed(text) { _, (g, i) ->
                    TrackOption(name(g, i), g.isTrackSelected(i)) {
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                            .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build(); onDismiss()
                    }
                }
            }
        },
        confirmButton = { TextButton(onDismiss) { Text("DONE", style = ObType.control, color = Ob.c.accentBright) } })
}

@Composable
private fun TrackOption(label: String, selected: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(if (selected) "■" else "□", style = ObType.mono, color = if (selected) Ob.c.accentBright else Ob.c.dim)
        Spacer(Modifier.width(12.dp))
        Text(label, style = ObType.body, color = Ob.c.fg)
    }
}
