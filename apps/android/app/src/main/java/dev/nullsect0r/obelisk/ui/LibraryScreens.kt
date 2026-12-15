package dev.nullsect0r.obelisk.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.QueueMusic
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRowDefaults
import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.core.Fmt
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.OfflinePlan
import dev.nullsect0r.obelisk.core.OfflineProfile
import dev.nullsect0r.obelisk.data.OfflineEntry
import dev.nullsect0r.obelisk.ui.theme.Ob
import dev.nullsect0r.obelisk.ui.theme.ObType
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How a tile is drawn: posters 2:3, music square, episodes 16:9. */
private fun ratioFor(type: String) = when (type) { "album", "artist", "playlist", "track" -> 1f; "episode" -> 16f / 9f; else -> 2f / 3f }

@Composable
fun Tile(i: LibraryItem, width: androidx.compose.ui.unit.Dp? = null, onOpen: (LibraryItem) -> Unit) {
    Column(Modifier.let { if (width != null) it.width(width) else it }.clickable { onOpen(i) }.padding(bottom = 6.dp)) {
        Box {
            Art(i.image, i.name, Modifier.fillMaxWidth(), ratioFor(i.type))
            i.userData.percent?.takeIf { it > 0 && !i.userData.played }?.let { Meter((it / 100).toFloat(), Modifier.align(Alignment.BottomStart)) }
        }
        Spacer(Modifier.height(6.dp))
        Text(i.name, style = ObType.bodySmall, color = Ob.c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
        val sub = when (i.type) { "episode" -> listOfNotNull(i.seriesName, i.episodeLabel).joinToString(" · "); "album" -> i.artistLine; else -> i.year?.toString() }
        if (!sub.isNullOrBlank()) Text(sub, style = ObType.label, color = Ob.c.dim, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Shelf(title: String, items: List<LibraryItem>, onOpen: (LibraryItem) -> Unit) {
    if (items.isEmpty()) return
    Label(title, Modifier.padding(start = 16.dp, top = 20.dp, bottom = 8.dp))
    LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        items(items, key = { it.id }) { Tile(it, if (it.type == "episode") 220.dp else 132.dp, onOpen) }
    }
}

@Composable
fun HomeScreen(onOpen: (LibraryItem) -> Unit, onOffline: () -> Unit) {
    val home = load { Graph.requireApi().home() }
    Column(Modifier.fillMaxSize()) {
        TopBar("Obelisk")
        when {
            home.value != null -> LazyColumn(Modifier.fillMaxSize()) {
                item {
                    val h = home.value!!
                    Shelf("Continue watching", h.resume, onOpen)
                    Shelf("Next up", h.nextUp, onOpen)
                    Shelf("New music", h.latest.music, onOpen)
                    Shelf("New films", h.latest.movies, onOpen)
                    Shelf("New shows", h.latest.shows, onOpen)
                    Spacer(Modifier.height(24.dp))
                }
            }
            home.error != null -> Message(home.error, "Open downloads", onOffline)
            else -> Loading()
        }
    }
}

private val TABS = listOf("movies" to "Films", "shows" to "Shows", "artists" to "Artists", "albums" to "Albums", "playlists" to "Playlists")

@Composable
fun LibraryScreen(onOpen: (LibraryItem) -> Unit) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    Column(Modifier.fillMaxSize()) {
        TopBar("Library")
        ScrollableTabRow(selectedTabIndex = tab, containerColor = Ob.c.bg, contentColor = Ob.c.fg, edgePadding = 8.dp,
            indicator = { pos -> TabRowDefaults.SecondaryIndicator(Modifier.tabIndicatorOffset(pos[tab]), color = Ob.c.accent) }, divider = {}) {
            TABS.forEachIndexed { i, (_, label) ->
                Tab(selected = tab == i, onClick = { tab = i }, text = { Text(label.uppercase(), style = ObType.control, color = if (tab == i) Ob.c.fg else Ob.c.dim) })
            }
        }
        val type = TABS[tab].first
        val page = load(type) { Graph.requireApi().items(type, limit = 200) }
        Show(page) { p ->
            if (p.items.isEmpty()) Message("Nothing here yet.")
            else LazyVerticalGrid(GridCells.Adaptive(if (type == "movies" || type == "shows") 110.dp else 140.dp), contentPadding = PaddingValues(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(p.items, key = { it.id }) { Tile(it, null, onOpen) }
            }
        }
    }
}

@Composable
fun SearchScreen(onOpen: (LibraryItem) -> Unit) {
    var q by rememberSaveable { mutableStateOf("") }
    var shown by remember { mutableStateOf("") }
    LaunchedEffect(q) { delay(300); shown = q.trim() }
    Column(Modifier.fillMaxSize()) {
        TopBar("Search")
        OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth().padding(16.dp).testTag("search"), singleLine = true, textStyle = ObType.body,
            placeholder = { Text("Films, shows, artists, albums, tracks", color = Ob.c.dim) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { shown = q.trim() }),
            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ob.c.accentBright, unfocusedBorderColor = Ob.c.lineStrong, cursorColor = Ob.c.accentBright))
        if (shown.length >= 2) {
            val r = load(shown) { Graph.requireApi().search(shown) }
            Show(r) { p ->
                if (p.items.isEmpty()) Message("No matches for “$shown”.")
                else LazyColumn { items(p.items, key = { it.id }) { ItemRow(it) { onOpen(it) } } }
            }
        }
    }
}

@Composable
fun ItemRow(i: LibraryItem, offline: OfflineEntry? = null, onClick: () -> Unit) {
    val sub = listOfNotNull(
        i.type.replaceFirstChar { it.uppercase() },
        i.episodeLabel ?: i.artistLine ?: i.year?.toString(),
        Fmt.duration(i.runtimeSec).ifEmpty { null },
    ).joinToString(" · ")
    ListRow(i.name, sub, leading = { Art(i.image, i.name, Modifier.width(48.dp), ratioFor(i.type), 160) },
        trailing = { if (offline?.done == true) Icon(Icons.Filled.CheckCircle, "Downloaded", tint = Ob.c.accentBright, modifier = Modifier.size(18.dp)) },
        onClick = onClick)
}

/**
 * One item: a film/episode (Play, Download), a series (seasons), a season (episodes, Download), an
 * artist (albums), an album or playlist (tracks, Play, Shuffle, Download).
 */
@Composable
fun ItemScreen(id: String, onBack: () -> Unit, onOpen: (LibraryItem) -> Unit, onPlayVideo: (LibraryItem) -> Unit) {
    val item = load(id) { Graph.requireApi().item(id) }
    val kids = load(id) { if (item.value?.isFolder != false) Graph.requireApi().children(id).items else emptyList() }
    val offline by Graph.offline.all().collectAsState(emptyList())
    val byId = remember(offline) { offline.associateBy { it.itemId } }
    var download by remember { mutableStateOf<LibraryItem?>(null) }
    val scope = rememberCoroutineScope()
    var toast by remember { mutableStateOf<String?>(null) }

    Column(Modifier.fillMaxSize()) {
        TopBar(item.value?.name ?: "", onBack)
        Show(item) { i ->
            val children = kids.value.orEmpty()
            LazyColumn(Modifier.fillMaxSize().testTag("item-list")) {
                item {
                    Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Art(i.image, i.name, Modifier.width(if (ratioFor(i.type) > 1.2f) 200.dp else 128.dp), ratioFor(i.type), 600)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Label(i.type)
                            Text(i.name, style = ObType.heading, color = Ob.c.fg)
                            listOfNotNull(i.seriesName, i.episodeLabel, i.artistLine, i.year?.toString(), Fmt.duration(i.runtimeSec).ifEmpty { null }, i.officialRating)
                                .joinToString(" · ").takeIf { it.isNotBlank() }?.let { Text(it, style = ObType.mono, color = Ob.c.muted) }
                            if (i.userData.positionSec > 0 && i.isVideo) Text("Resume at ${Fmt.duration(i.userData.positionSec)}", style = ObType.mono, color = Ob.c.accentBright)
                        }
                    }
                    FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val playable = if (i.isPlayable) listOf(i) else children.filter { it.isPlayable }
                        if (playable.isNotEmpty()) {
                            PrimaryButton(if (i.userData.positionSec > 0 && i.isVideo) "Resume" else "Play", Modifier.testTag("play"), Icons.Filled.PlayArrow) {
                                if (i.isVideo) onPlayVideo(i) else if (playable.first().isVideo) onPlayVideo(playable.first()) else PlayerConnection.playLibrary(playable)
                            }
                            if (playable.size > 1 && playable.first().isAudio) {
                                SecondaryButton("Shuffle", icon = Icons.Filled.Shuffle) { PlayerConnection.playLibrary(playable.shuffled()) }
                                SecondaryButton("Queue", icon = Icons.Filled.QueueMusic) { PlayerConnection.enqueue(playable); toast = "Added to the queue" }
                            }
                        }
                        if (i.type in OfflinePlan.downloadable) {
                            val ids = if (i.isPlayable) listOf(i.id) else children.filter { it.isPlayable }.map { it.id }
                            val doneCount = ids.count { byId[it]?.done == true }
                            val label = when { ids.isNotEmpty() && doneCount == ids.size -> "Downloaded"; doneCount > 0 -> "Download ($doneCount/${ids.size})"; else -> "Download" }
                            SecondaryButton(label, Modifier.testTag("download"), Icons.Filled.Download) { download = i }
                        }
                    }
                    toast?.let { Text(it, style = ObType.mono, color = Ob.c.accentBright, modifier = Modifier.padding(16.dp, 8.dp)) }
                    i.overview?.takeIf { it.isNotBlank() }?.let { Text(it, style = ObType.body, color = Ob.c.muted, modifier = Modifier.padding(16.dp)) }
                    if (!i.isPlayable && children.isNotEmpty()) Label(childLabel(i.type), Modifier.padding(start = 16.dp, top = 12.dp, bottom = 4.dp))
                }
                if (!i.isPlayable) {
                    if (kids.loading && kids.value == null) item { Loading() }
                    itemsIndexed(children, key = { _, c -> c.id }) { idx, c ->
                        if (c.isAudio) TrackRow(c, byId[c.id]) { PlayerConnection.playLibrary(children, idx) }
                        else ItemRow(c, byId[c.id]) { onOpen(c) }
                    }
                }
                item { Spacer(Modifier.height(24.dp)) }
            }
        }
    }

    download?.let { target ->
        DownloadDialog(target, onDismiss = { download = null }) { profile ->
            download = null
            scope.launch {
                toast = try { "Queued ${Graph.offline.download(target, profile)} for offline" } catch (e: Exception) { describe(e) }
            }
        }
    }
}

private fun childLabel(type: String) = when (type) { "series" -> "Seasons"; "season" -> "Episodes"; "artist" -> "Albums"; else -> "Tracks" }

@Composable
fun TrackRow(t: LibraryItem, offline: OfflineEntry?, onClick: () -> Unit) {
    ListRow(
        t.name, listOfNotNull(t.artists.joinToString(", ") { it.name }.ifEmpty { null }, Fmt.duration(t.runtimeSec)).joinToString(" · "),
        leading = { Text((t.trackNumber ?: 0).toString().padStart(2, '0'), style = ObType.mono, color = Ob.c.dim) },
        trailing = {
            when {
                offline?.done == true -> Icon(Icons.Filled.CheckCircle, "Downloaded", tint = Ob.c.accentBright, modifier = Modifier.size(18.dp))
                offline != null -> Text(offline.state.uppercase(), style = ObType.label, color = Ob.c.dim)
            }
        },
        onClick = onClick,
    )
}

/** Quality choice for an offline copy: the original file, or a server transcode profile. */
@Composable
fun DownloadDialog(item: LibraryItem, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val audio = item.type in setOf("album", "track", "playlist")
    val profiles = OfflineProfile.forKind(audio)
    var pick by remember { mutableStateOf(OfflineProfile.of(if (audio) Graph.prefs.musicProfile else Graph.prefs.videoProfile).takeIf { it in profiles } ?: OfflineProfile.ORIGINAL) }
    AlertDialog(
        onDismissRequest = onDismiss, containerColor = Ob.c.panel, shape = androidx.compose.ui.graphics.RectangleShape,
        title = { Text("Download “${item.name}”", style = ObType.title, color = Ob.c.fg) },
        text = {
            Column {
                Text(if (Graph.prefs.wifiOnly) "Downloads run on Wi-Fi only (Settings)." else "Downloads run on any network.", style = ObType.bodySmall, color = Ob.c.muted)
                Spacer(Modifier.height(8.dp))
                profiles.forEach { p ->
                    Row(Modifier.fillMaxWidth().clickable { pick = p }.padding(vertical = 4.dp).testTag("profile-${p.id}"), verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(pick == p, { pick = p }, colors = RadioButtonDefaults.colors(selectedColor = Ob.c.accent))
                        Text(p.label, style = ObType.body, color = Ob.c.fg)
                    }
                }
            }
        },
        confirmButton = { TextButton({ if (audio) Graph.prefs.musicProfile = pick.id else Graph.prefs.videoProfile = pick.id; onPick(pick.id) }, Modifier.testTag("download-confirm")) { Text("DOWNLOAD", style = ObType.control, color = Ob.c.accentBright) } },
        dismissButton = { TextButton(onDismiss) { Text("CANCEL", style = ObType.control, color = Ob.c.muted) } },
    )
}
