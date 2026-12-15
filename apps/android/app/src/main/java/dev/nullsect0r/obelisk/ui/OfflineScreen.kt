package dev.nullsect0r.obelisk.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.core.Fmt
import dev.nullsect0r.obelisk.data.OfflineEntry
import dev.nullsect0r.obelisk.ui.theme.Ob
import dev.nullsect0r.obelisk.ui.theme.ObType
import kotlinx.coroutines.launch

/**
 * Offline library: everything downloaded to this phone, grouped by album / season / playlist. Plays
 * local files only, so it works in airplane mode. Unfinished entries show progress with
 * pause / resume / remove.
 */
@Composable
fun OfflineScreen(onPlayVideo: (OfflineEntry) -> Unit) {
    val all by Graph.offline.all().collectAsState(emptyList())
    val scope = rememberCoroutineScope()
    val used = all.filter { it.done }.sumOf { it.bytes }
    val cap = Graph.prefs.storageCapGb
    Column(Modifier.fillMaxSize()) {
        TopBar("Downloads")
        if (all.isEmpty()) { Message("Nothing downloaded yet. Use Download on an album, season, playlist, episode or film."); return@Column }
        Text("${Fmt.bytes(used)} used" + (if (cap > 0) " of $cap GB" else "") + (if (Graph.prefs.wifiOnly) " · Wi-Fi only" else ""),
            style = ObType.mono, color = Ob.c.dim, modifier = Modifier.padding(16.dp, 8.dp))
        LazyColumn(Modifier.fillMaxSize().testTag("offline-list")) {
            all.groupBy { it.groupId }.forEach { (gid, entries) ->
                item(key = "g-$gid") {
                    val ready = entries.filter { it.done }
                    Row(Modifier.padding(start = 16.dp, top = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(entries.first().groupName, style = ObType.title, color = Ob.c.fg)
                            Text("${ready.size}/${entries.size} ready · ${Fmt.bytes(ready.sumOf { it.bytes })}", style = ObType.label, color = Ob.c.dim)
                        }
                        if (ready.isNotEmpty()) IconButton({ if (ready.first().isAudio) PlayerConnection.playOffline(ready) else onPlayVideo(ready.first()) }, Modifier.testTag("play-group-${entries.first().groupName}")) {
                            Icon(Icons.Filled.PlayArrow, "Play", tint = Ob.c.accentBright)
                        }
                        IconButton({ scope.launch { Graph.offline.removeGroup(gid) } }) { Icon(Icons.Filled.Delete, "Remove", tint = Ob.c.muted) }
                    }
                }
                items(entries, key = { it.itemId }) { e ->
                    val ready = entries.filter { it.done }
                    ListRow(
                        e.name,
                        status(e),
                        leading = { Art(null, e.name, Modifier.width(44.dp), if (e.isAudio) 1f else 16f / 9f, local = e.art) },
                        trailing = {
                            Row {
                                when (e.state) {
                                    OfflineEntry.DONE -> {}
                                    OfflineEntry.PAUSED, OfflineEntry.FAILED -> IconButton({ scope.launch { Graph.offline.resume(e.itemId) } }) { Icon(Icons.Filled.Refresh, "Resume", tint = Ob.c.fg) }
                                    else -> IconButton({ scope.launch { Graph.offline.pause(e.itemId) } }) { Icon(Icons.Filled.Pause, "Pause", tint = Ob.c.fg) }
                                }
                                IconButton({ scope.launch { Graph.offline.remove(e.itemId) } }) { Icon(Icons.Filled.Delete, "Remove", tint = Ob.c.dim) }
                            }
                        },
                        onClick = if (e.done) ({ if (e.isAudio) PlayerConnection.playOffline(ready, ready.indexOf(e)) else onPlayVideo(e) }) else null,
                    )
                    if (!e.done && e.state != OfflineEntry.PAUSED && e.state != OfflineEntry.FAILED) Meter(e.progress.toFloat())
                }
            }
        }
    }
}

private fun status(e: OfflineEntry): String = when (e.state) {
    OfflineEntry.DONE -> listOfNotNull(Fmt.duration(e.durationSec).ifEmpty { null }, Fmt.bytes(e.bytes), e.profile).joinToString(" · ")
    OfflineEntry.PREPARING -> "Preparing on the server ${Fmt.percent(e.progress)}"
    OfflineEntry.DOWNLOADING -> "Downloading ${Fmt.percent(e.progress)} · ${Fmt.bytes(e.bytes)}"
    OfflineEntry.FAILED -> "Failed: ${e.error ?: "unknown"}"
    OfflineEntry.PAUSED -> "Paused"
    else -> e.error ?: "Queued"
}
