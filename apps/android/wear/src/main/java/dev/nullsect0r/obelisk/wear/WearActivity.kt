package dev.nullsect0r.obelisk.wear

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.view.HapticFeedbackConstants
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material3.AlertDialog
import androidx.wear.compose.material3.AlertDialogDefaults
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.ColorScheme
import androidx.wear.compose.material3.FilledIconButton
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.Icon
import androidx.wear.compose.material3.IconButton
import androidx.wear.compose.material3.IconButtonDefaults
import androidx.wear.compose.material3.ListHeader
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.OutlinedButton
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.SwitchButton
import androidx.wear.compose.material3.Text
import androidx.wear.compose.material3.TimeText
import androidx.wear.compose.material3.Typography
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import coil3.compose.AsyncImage
import com.google.common.util.concurrent.MoreExecutors
import dev.nullsect0r.obelisk.core.ApiException
import dev.nullsect0r.obelisk.core.Fmt
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.ObeliskApi
import dev.nullsect0r.obelisk.core.Pairing
import dev.nullsect0r.obelisk.core.UnauthorizedException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.io.File
import java.io.IOException

// ------------------------------------------------------------------ brand

/** Obelisk magenta on ink (the shared design system: dark, IBM Plex, one accent). */
private object Ob {
    val accent = Color(0xFFD9469A)
    val bright = Color(0xFFF07AB8)
    val bone = Color(0xFFE2DAC2)
    val paper = Color(0xFFB2AC94)
    val label = Color(0xFF8C8972)
    val ink = Color(0xFF070907)
    val ink2 = Color(0xFF0D100D)
    val ink3 = Color(0xFF151914)
    val line = Color(0xFF262A22)
    val danger = Color(0xFFE5705C)
    val ok = Color(0xFF6FBF73)
}

private val PlexSans = FontFamily(Font(R.font.ibm_plex_sans_regular, FontWeight.Normal), Font(R.font.ibm_plex_sans_bold, FontWeight.Bold))
private val PlexMono = FontFamily(Font(R.font.ibm_plex_mono_regular, FontWeight.Normal), Font(R.font.ibm_plex_mono_bold, FontWeight.Bold))

@Composable
private fun WearTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = ColorScheme(
            primary = Ob.accent, onPrimary = Ob.ink, primaryContainer = Ob.ink3, onPrimaryContainer = Ob.bone,
            secondary = Ob.bright, onSecondary = Ob.ink,
            surfaceContainer = Ob.ink3, surfaceContainerLow = Ob.ink2, surfaceContainerHigh = Ob.ink3,
            onSurface = Ob.bone, onSurfaceVariant = Ob.paper, background = Color.Black, onBackground = Ob.bone,
            outline = Ob.line, outlineVariant = Ob.line, error = Ob.danger,
        ),
        typography = Typography(defaultFontFamily = PlexSans),
        content = content,
    )
}

private fun android.view.View.confirm() { performHapticFeedback(HapticFeedbackConstants.CONFIRM) }

// ------------------------------------------------------------------ activity

class WearActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WatchGraph.init(application)
        WatchPlayer.connect(this)
        handle(intent)
        setContent { WearRoot() }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    /** The tile, the complication and the notification open Now Playing, Home or "Play a download". */
    private fun handle(i: Intent?) {
        i?.getStringExtra(EXTRA_OPEN)?.let { open.value = it }
    }

    companion object {
        const val EXTRA_OPEN = "open"
        const val OPEN_NOW_PLAYING = "nowplaying"
        const val OPEN_PLAY_DOWNLOADS = "play-downloads"
        const val OPEN_HOME = "home"
        val open = MutableStateFlow<String?>(null)
    }
}

// ------------------------------------------------------------------ player connection

/** The UI's MediaController to [PlaybackService] (one per process, connected lazily). */
object WatchPlayer {
    val controller = MutableStateFlow<MediaController?>(null)
    val error = MutableStateFlow<String?>(null)
    private var connecting = false

    fun connect(context: Context) {
        if (controller.value != null || connecting) return
        connecting = true
        // The application context: the controller outlives any one activity (an activity's binding
        // is torn down with it, and releasing it later would crash).
        val ctx = context.applicationContext
        val f = MediaController.Builder(ctx, SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))).buildAsync()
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

    fun play(items: List<MediaItem>, index: Int = 0, shuffle: Boolean = false) {
        val c = controller.value ?: return
        if (items.isEmpty()) return
        error.value = null
        c.shuffleModeEnabled = shuffle
        c.setMediaItems(items, if (shuffle) (items.indices).random() else index.coerceIn(0, items.lastIndex), C.TIME_UNSET)
        c.prepare()
        c.play()
    }

    fun remember(r: Recent) { WatchGraph.recents.update { Recents.push(it, r.copy(at = System.currentTimeMillis())) } }

    /** The tile's "Play a download": every downloaded track, shuffled. */
    fun playDownloads(): Boolean {
        val all = Downloads.groups(WatchGraph.collections.items.value, WatchGraph.downloads.items.value).flatMap { it.playable }.distinctBy { it.itemId }
        if (all.isEmpty()) return false
        play(all.map(MediaItems::download), shuffle = true)
        return true
    }
}

class PlayerUi(val item: MediaItem?, val isPlaying: Boolean, val positionMs: Long, val durationMs: Long, val index: Int, val count: Int,
               val buffering: Boolean, val shuffle: Boolean, val repeat: Int, val waiting: Boolean)

@Composable
private fun rememberPlayerUi(): PlayerUi {
    val c by WatchPlayer.controller.collectAsState()
    var state by remember { mutableStateOf(PlayerUi(null, false, 0, 0, 0, 0, false, false, Player.REPEAT_MODE_OFF, false)) }
    fun snap(p: Player) = PlayerUi(p.currentMediaItem, p.isPlaying, p.currentPosition,
        // Fragmented MP4 (the server's AAC copies) has no duration: use the library's.
        p.duration.takeIf { it != C.TIME_UNSET } ?: p.mediaMetadata.durationMs ?: 0,
        p.currentMediaItemIndex, p.mediaItemCount, p.playbackState == Player.STATE_BUFFERING, p.shuffleModeEnabled, p.repeatMode, false)
    DisposableEffect(c) {
        val p = c
        val l = object : Player.Listener { override fun onEvents(player: Player, events: Player.Events) { state = snap(player) } }
        p?.addListener(l); p?.let { state = snap(it) }
        onDispose { p?.removeListener(l) }
    }
    LaunchedEffect(c, state.isPlaying) { while (c != null && state.isPlaying) { delay(500); state = snap(c!!) } }
    return state
}

// ------------------------------------------------------------------ navigation

private object Routes {
    const val SETUP = "setup"; const val PAIR = "pair"; const val HOME = "home"; const val NOW = "now"; const val QUEUE = "queue"
    const val DOWNLOADS = "downloads"; const val RECENT = "recent"; const val SETTINGS = "settings"
    fun list(kind: String) = "list/$kind"
    fun artist(id: String, name: String) = "artist/$id/" + Uri.encode(name)
    fun collection(id: String) = "collection/$id"
    fun download(gid: String) = "download/" + Uri.encode(gid)
}

@Composable
private fun WearRoot() {
    val session by WatchGraph.session.collectAsState()
    val paired = session != null
    WearTheme {
        val nav = rememberSwipeDismissableNavController()
        AppScaffold(timeText = { TimeText() }) {
            LaunchedEffect(paired) {
                nav.navigate(if (paired) Routes.HOME else Routes.SETUP) { popUpTo(0) { inclusive = true } }
            }
            val open by WearActivity.open.collectAsState()
            val ctl by WatchPlayer.controller.collectAsState()
            LaunchedEffect(open, paired, ctl) {
                val o = open ?: return@LaunchedEffect
                if (ctl == null) return@LaunchedEffect
                when (o) {
                    WearActivity.OPEN_NOW_PLAYING -> if (ctl!!.mediaItemCount > 0) nav.navigate(Routes.NOW)
                    WearActivity.OPEN_PLAY_DOWNLOADS -> if (WatchPlayer.playDownloads()) nav.navigate(Routes.NOW)
                }
                WearActivity.open.value = null
            }
            SwipeDismissableNavHost(nav, startDestination = if (paired) Routes.HOME else Routes.SETUP) {
                composable(Routes.SETUP) { SetupScreen { nav.navigate(Routes.PAIR) } }
                composable(Routes.PAIR) { PairScreen() }
                composable(Routes.HOME) { HomeScreen { nav.navigate(it) } }
                composable("list/{kind}") { e -> LibraryList(e.arguments?.getString("kind") ?: "albums") { nav.navigate(it) } }
                composable("artist/{id}/{name}") { e -> ArtistScreen(e.arguments?.getString("id") ?: "", e.arguments?.getString("name") ?: "") { nav.navigate(it) } }
                composable("collection/{id}") { e -> CollectionScreen(e.arguments?.getString("id") ?: "") { nav.navigate(Routes.NOW) } }
                composable(Routes.DOWNLOADS) { DownloadsScreen { nav.navigate(it) } }
                composable("download/{gid}") { e -> DownloadGroupScreen(e.arguments?.getString("gid") ?: "", onPlay = { nav.navigate(Routes.NOW) }, onGone = { nav.popBackStack() }) }
                composable(Routes.RECENT) { RecentScreen(onOpen = { nav.navigate(it) }, onPlay = { nav.navigate(Routes.NOW) }) }
                composable(Routes.NOW) { NowPlayingScreen { nav.navigate(Routes.QUEUE) } }
                composable(Routes.QUEUE) { QueueScreen() }
                composable(Routes.SETTINGS) { SettingsScreen() }
            }
        }
    }
}

// ------------------------------------------------------------------ small pieces

@Composable
private fun Header(text: String, color: Color = Ob.bone) {
    ListHeader(Modifier.semantics { heading() }) { Text(text, fontWeight = FontWeight.Bold, color = color, maxLines = 2, textAlign = TextAlign.Center) }
}

@Composable
private fun Note(text: String, color: Color = Ob.paper, size: Int = 13) {
    Text(text, color = color, fontSize = size.sp, lineHeight = (size + 4).sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp))
}

@Composable
private fun Ico(res: Int, desc: String?, size: Int = 22, tint: Color = Color.Unspecified) =
    Icon(painterResource(res), desc, Modifier.size(size.dp), tint = if (tint == Color.Unspecified) androidx.wear.compose.material3.LocalContentColor.current else tint)

@Composable
private fun Art(path: String?, size: Int = 32) {
    val model: Any? = when {
        path == null -> null
        path.startsWith("/") && File(path).exists() -> File(path)
        else -> WatchGraph.api?.imageUrl(path, size * 3)
    }
    if (model == null) Box(Modifier.size(size.dp).clip(RoundedCornerShape(6.dp)).background(Ob.ink3))
    else AsyncImage(model, null, Modifier.size(size.dp).clip(RoundedCornerShape(6.dp)), contentScale = ContentScale.Crop)
}

/** A screen of buttons in a rotary-scrollable ScalingLazyColumn. */
@Composable
private fun ListScreen(content: androidx.wear.compose.foundation.lazy.ScalingLazyListScope.() -> Unit) {
    val state = rememberScalingLazyListState()
    ScreenScaffold(scrollState = state) { padding ->
        ScalingLazyColumn(state = state, modifier = Modifier.fillMaxSize(), contentPadding = padding, verticalArrangement = Arrangement.spacedBy(6.dp), content = content)
    }
}

fun describe(e: Throwable): String = when (e) {
    is UnauthorizedException -> "Signed out"
    is ApiException -> e.message ?: "Server error ${e.status}"
    is IOException -> "Offline"
    else -> e.message ?: e.toString()
}

class Loaded<T>(val value: T?, val error: Throwable?, val reload: () -> Unit) {
    val offline get() = error is IOException && error !is ApiException
}

@Composable
private fun <T> load(vararg keys: Any?, block: suspend () -> T): Loaded<T> {
    var gen by remember { mutableIntStateOf(0) }
    var value by remember(*keys) { mutableStateOf<T?>(null) }
    var error by remember(*keys) { mutableStateOf<Throwable?>(null) }
    LaunchedEffect(*keys, gen) {
        error = null
        try { value = block() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { error = e }
    }
    return Loaded(value, error) { gen++ }
}

@Composable
private fun Loading(l: Loaded<*>, what: String) {
    when {
        l.error != null -> Note(if (l.offline) "Offline. $what needs a connection; Downloads play without one." else describe(l.error), if (l.offline) Ob.paper else Ob.danger)
        l.value == null -> Note("Loading…", Ob.label)
    }
}

// ------------------------------------------------------------------ setup + pairing

@Composable
private fun SetupScreen(onCode: () -> Unit) {
    val reason by WatchGraph.unpairReason.collectAsState()
    ListScreen {
        item { Header("Obelisk") }
        reason?.let { item { Note(it, Ob.danger) } }
        item { Note("Both apps from Google Play: on the phone, open Obelisk → Settings → Set up watch.", Ob.bone, 14) }
        item { Note("Otherwise, pair with a code from the web: Settings → Devices → Pair a device.", Ob.paper) }
        item { Button(onClick = onCode, modifier = Modifier.fillMaxWidth(), label = { Text("Pair with a code") }) }
    }
}

/** The instance address, then the 8-character code; the watch becomes its own device ("<model>", platform wear). */
@Composable
private fun PairScreen() {
    val scope = rememberCoroutineScope()
    val view = LocalView.current
    var address by rememberSaveable { mutableStateOf((WatchGraph.tokens.lastUrl() ?: BuildConfig.DEFAULT_SERVER).removePrefix("https://")) }
    var code by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    fun pair() {
        val u = Pairing.normalizeUrl(address)
        val c = Pairing.normalizeCode(code)
        if (u == null) { error = "That isn't an https address."; return }
        if (!Pairing.isPlausibleCode(c)) { error = "A code has 8 letters and digits."; return }
        busy = true; error = null
        scope.launch {
            try {
                val r = ObeliskApi(u, { null }, WatchGraph.http).claim(c, WatchGraph.deviceName(), "wear")
                view.confirm()
                WatchGraph.paired(Session(u, r.deviceId, r.token, via = "code"))
            } catch (e: Exception) {
                error = if (e is ApiException && e.status == 401) "That code is wrong, used or expired. Make a new one." else "Couldn't pair: ${describe(e)}"
            }
            busy = false
        }
    }
    ListScreen {
        item { Header("Pair with a code") }
        item { Note("Your Obelisk address", Ob.label, 12) }
        item { Field(address, { address = it; error = null }, "obelisk.example.com", KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false, imeAction = ImeAction.Next), KeyboardActions(), tag = "address") }
        item { Note("Code (web: Settings → Devices → Pair a device)", Ob.label, 12) }
        item {
            Field(code, { code = it.uppercase().filter { ch -> ch.isLetterOrDigit() || ch == '-' }.take(9); error = null }, "ABCD-2345",
                KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                KeyboardActions(onDone = { pair() }), mono = true, tag = "code")
        }
        item { Button(onClick = { pair() }, enabled = !busy && code.isNotBlank() && address.isNotBlank(), modifier = Modifier.fillMaxWidth(), label = { Text(if (busy) "Pairing…" else "Pair") }) }
        error?.let { e -> item { Note(e, Ob.danger) } }
    }
}

@Composable
private fun Field(value: String, onChange: (String) -> Unit, placeholder: String, options: KeyboardOptions, actions: KeyboardActions, mono: Boolean = false, tag: String) {
    Box(Modifier.fillMaxWidth().border(1.dp, Ob.line, RoundedCornerShape(14.dp)).background(Ob.ink2, RoundedCornerShape(14.dp)).padding(horizontal = 12.dp, vertical = 10.dp)) {
        BasicTextField(
            value, onChange, singleLine = true,
            textStyle = TextStyle(color = Ob.bone, fontSize = if (mono) 18.sp else 14.sp, letterSpacing = if (mono) 2.sp else 0.sp, fontFamily = if (mono) PlexMono else PlexSans),
            cursorBrush = SolidColor(Ob.bright), keyboardOptions = options, keyboardActions = actions,
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = tag },
            decorationBox = { inner -> Box { if (value.isEmpty()) Text(placeholder, color = Ob.label, fontSize = 14.sp); inner() } },
        )
    }
}

// ------------------------------------------------------------------ home + library

@Composable
private fun HomeScreen(go: (String) -> Unit) {
    val ui = rememberPlayerUi()
    val downloads by WatchGraph.downloads.items.collectAsState()
    val cols by WatchGraph.collections.items.collectAsState()
    val groups = remember(downloads, cols) { Downloads.groups(cols, downloads) }
    ListScreen {
        item { Header("Obelisk", Ob.bright) }
        ui.item?.let { mi ->
            item {
                Button(onClick = { go(Routes.NOW) }, modifier = Modifier.fillMaxWidth(),
                    icon = { Ico(if (ui.isPlaying) R.drawable.ic_pause else R.drawable.ic_play, null) },
                    label = { Text(mi.mediaMetadata.title?.toString() ?: "Now playing", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    secondaryLabel = { Text(if (ui.isPlaying) "Now playing" else "Paused", maxLines = 1) })
            }
        }
        val rows = listOf(
            Triple("Artists", null, Routes.list("artists")), Triple("Albums", null, Routes.list("albums")), Triple("Playlists", null, Routes.list("playlists")),
            Triple("Downloads", if (groups.isEmpty()) "Nothing on the watch yet" else "${groups.size} on the watch", Routes.DOWNLOADS),
            Triple("Recent", null, Routes.RECENT), Triple("Settings", null, Routes.SETTINGS),
        )
        items(rows, key = { it.first }) { (label, sub, route) ->
            FilledTonalButton(onClick = { go(route) }, modifier = Modifier.fillMaxWidth(), label = { Text(label) },
                secondaryLabel = sub?.let { { Text(it, color = Ob.label, maxLines = 1) } })
        }
    }
}

@Composable
private fun LibraryList(kind: String, go: (String) -> Unit) {
    val l = load(kind) { WatchGraph.requireApi().items(kind, limit = 200).items }
    ListScreen {
        item { Header(kind.replaceFirstChar { it.uppercase() }) }
        item { Loading(l, kind.replaceFirstChar { it.uppercase() }) }
        if (l.value?.isEmpty() == true) item { Note("Nothing here yet.", Ob.label) }
        items(l.value.orEmpty(), key = { it.id }) { i -> ItemButton(i, go) }
    }
}

@Composable
private fun ItemButton(i: LibraryItem, go: (String) -> Unit) {
    FilledTonalButton(
        onClick = { go(if (i.type == "artist") Routes.artist(i.id, i.name) else Routes.collection(i.id)) },
        modifier = Modifier.fillMaxWidth(),
        icon = { Art(i.image, 28) },
        label = { Text(i.name, maxLines = 2, overflow = TextOverflow.Ellipsis) },
        secondaryLabel = (if (i.type == "artist") null else listOfNotNull(i.artistLine, i.year?.toString(), i.childCount?.let { "$it tracks" }.takeIf { i.type == "playlist" }).joinToString(" · ").ifEmpty { null })
            ?.let { s -> { Text(s, color = Ob.label, maxLines = 1) } },
    )
}

@Composable
private fun ArtistScreen(id: String, name: String, go: (String) -> Unit) {
    val l = load(id) { WatchGraph.requireApi().children(id).items }
    ListScreen {
        item { Header(name) }
        item { Loading(l, "This artist") }
        items(l.value.orEmpty(), key = { it.id }) { i -> ItemButton(i, go) }
    }
}

/** An album or playlist: Play, Shuffle, Download to watch, and its tracks (from the download when offline). */
@Composable
private fun CollectionScreen(id: String, onPlay: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val view = LocalView.current
    val data = load(id) { WatchGraph.requireApi().let { api -> api.item(id) to api.children(id).items.filter { it.isAudio } } }
    val downloads by WatchGraph.downloads.items.collectAsState()
    val cols by WatchGraph.collections.items.collectAsState()
    val group = remember(downloads, cols, id) { Downloads.groups(cols, downloads).firstOrNull { it.id == id } }
    var msg by remember { mutableStateOf<String?>(null) }
    val item = data.value?.first
    val tracks = data.value?.second
    // Offline: what's on the watch.
    val items: List<MediaItem> = tracks?.map(MediaItems::track) ?: group?.playable?.map(MediaItems::download).orEmpty()
    val title = item?.name ?: group?.name ?: ""
    fun play(index: Int, shuffle: Boolean) {
        WatchPlayer.play(items, index, shuffle)
        WatchPlayer.remember(Recent(id, item?.type ?: group?.type ?: "album", title, item?.artistLine ?: group?.artist, item?.image))
        onPlay()
    }
    ListScreen {
        item { Header(title) }
        (item?.artistLine ?: group?.artist)?.let { a -> item { Note(a, Ob.paper) } }
        if (tracks == null) item { Loading(data, "This album") }
        if (items.isNotEmpty()) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilledIconButton(onClick = { play(0, false) }, modifier = Modifier.semantics { contentDescription = "Play" }) { Ico(R.drawable.ic_play, null) }
                    FilledIconButton(onClick = { play(0, true) }, modifier = Modifier.semantics { contentDescription = "Shuffle" }) { Ico(R.drawable.ic_shuffle, null) }
                }
            }
        }
        if (item != null) item {
            val g = group
            when {
                g == null || (g.complete.not() && g.active == 0 && g.failed == 0) -> Button(
                    onClick = {
                        msg = "Queuing…"
                        scope.launch { msg = try { val n = DownloadQueue.download(ctx, item); view.confirm(); if (n == 0) "Already on the watch" else "Downloading $n tracks" } catch (e: Exception) { describe(e) } }
                    },
                    modifier = Modifier.fillMaxWidth(), icon = { Ico(R.drawable.ic_download, null) }, label = { Text("Download to watch") },
                    secondaryLabel = { Text(WatchGraph.prefs.profile.let { if (it == "original") "Original files" else if (it == "music-aac") "AAC 192k" else "Opus 128k" }, color = Ob.label) },
                )
                g.complete -> FilledTonalButton(onClick = {}, modifier = Modifier.fillMaxWidth(), icon = { Ico(R.drawable.ic_download, null, tint = Ob.ok) },
                    label = { Text("On the watch") }, secondaryLabel = { Text(Downloads.status(g), color = Ob.label) })
                else -> FilledTonalButton(onClick = { if (g.failed > 0) DownloadQueue.retry(ctx, g.id) }, modifier = Modifier.fillMaxWidth(),
                    icon = { Ico(R.drawable.ic_download, null, tint = Ob.bright) },
                    label = { Text(if (g.active > 0) "Downloading ${(g.progress * 100).toInt()}%" else "Retry failed") }, secondaryLabel = { Text(Downloads.status(g), color = Ob.label) })
            }
        }
        msg?.let { item { Note(it, Ob.paper, 12) } }
        if (tracks != null) {
            items(tracks.size, key = { tracks[it].id }) { i ->
                val t = tracks[i]
                val onWatch = downloads.any { it.itemId == t.id && it.done }
                Button(onClick = { play(i, false) }, modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.filledTonalButtonColors(containerColor = Ob.ink2),
                    label = { Text(listOfNotNull(t.trackNumber?.takeIf { item?.type == "album" }?.toString(), t.name).joinToString(". "), maxLines = 2, overflow = TextOverflow.Ellipsis) },
                    secondaryLabel = { Text(listOfNotNull(Fmt.duration(t.runtimeSec).ifEmpty { null }, "on watch".takeIf { onWatch }, t.artistLine.takeIf { item?.type == "playlist" }).joinToString(" · "), color = Ob.label, maxLines = 1) })
            }
        } else group?.playable?.let { pl ->
            items(pl.size, key = { pl[it].itemId }) { i ->
                Button(onClick = { play(i, false) }, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.filledTonalButtonColors(containerColor = Ob.ink2),
                    label = { Text(pl[i].name, maxLines = 2) }, secondaryLabel = { Text(Fmt.duration(pl[i].durationSec), color = Ob.label) })
            }
        }
    }
}

// ------------------------------------------------------------------ downloads

@Composable
private fun DownloadsScreen(go: (String) -> Unit) {
    val downloads by WatchGraph.downloads.items.collectAsState()
    val cols by WatchGraph.collections.items.collectAsState()
    val groups = remember(downloads, cols) { Downloads.groups(cols, downloads) }
    val v by WatchGraph.prefs.version.collectAsState()
    val cap = remember(v) { WatchGraph.prefs.capMb }
    ListScreen {
        item { Header("Downloads") }
        item { Note("${Fmt.bytes(Downloads.usedBytes(downloads))} of ${capLabel(cap)}", Ob.label, 12) }
        if (groups.isEmpty()) item { Note("Open an album or a playlist and choose Download to watch. Downloads play with no phone and no network.", Ob.paper) }
        items(groups, key = { it.id }) { g ->
            FilledTonalButton(onClick = { go(Routes.download(g.id)) }, modifier = Modifier.fillMaxWidth(),
                icon = { Art(g.art, 28) },
                label = { Text(g.name, maxLines = 2, overflow = TextOverflow.Ellipsis) },
                secondaryLabel = { Text(Downloads.status(g), color = if (g.failed > 0) Ob.danger else Ob.label, maxLines = 1) })
        }
    }
}

@Composable
private fun DownloadGroupScreen(gid: String, onPlay: () -> Unit, onGone: () -> Unit) {
    val ctx = LocalContext.current
    val downloads by WatchGraph.downloads.items.collectAsState()
    val cols by WatchGraph.collections.items.collectAsState()
    val g = remember(downloads, cols, gid) { Downloads.groups(cols, downloads).firstOrNull { it.id == gid } }
    var confirm by remember { mutableStateOf(false) }
    LaunchedEffect(g == null) { if (g == null) onGone() }
    if (g == null) return
    fun play(i: Int, shuffle: Boolean) {
        WatchPlayer.play(g.playable.map(MediaItems::download), i, shuffle)
        WatchPlayer.remember(Recent(g.id, "download", g.name, g.artist, g.art))
        onPlay()
    }
    ListScreen {
        item { Header(g.name) }
        item { Note(Downloads.status(g), Ob.label, 12) }
        if (g.playable.isNotEmpty()) item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilledIconButton(onClick = { play(0, false) }, modifier = Modifier.semantics { contentDescription = "Play" }) { Ico(R.drawable.ic_play, null) }
                FilledIconButton(onClick = { play(0, true) }, modifier = Modifier.semantics { contentDescription = "Shuffle" }) { Ico(R.drawable.ic_shuffle, null) }
            }
        }
        if (g.failed > 0) item { Button(onClick = { DownloadQueue.retry(ctx, g.id) }, modifier = Modifier.fillMaxWidth(), label = { Text("Retry ${g.failed} failed") }) }
        items(g.tracks, key = { it.itemId }) { t ->
            val idx = g.playable.indexOf(t)
            Button(onClick = { if (idx >= 0) play(idx, false) }, enabled = t.done, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.filledTonalButtonColors(containerColor = Ob.ink2),
                label = { Text(t.name, maxLines = 2) },
                secondaryLabel = {
                    Text(when {
                        t.done -> Fmt.bytes(t.bytes)
                        t.failed -> t.error ?: "Failed"
                        t.state == DownloadEntry.PREPARING -> "Preparing on the server…"
                        t.state == DownloadEntry.DOWNLOADING -> "${(t.progress * 100).toInt()}%"
                        else -> t.error ?: "Queued"
                    }, color = if (t.failed) Ob.danger else Ob.label, maxLines = 2)
                })
        }
        item { OutlinedButton(onClick = { confirm = true }, modifier = Modifier.fillMaxWidth(), label = { Text("Remove from watch", color = Ob.danger) }) }
    }
    AlertDialog(
        visible = confirm, onDismissRequest = { confirm = false },
        title = { Text("Remove ${g.name}?", textAlign = TextAlign.Center) },
        text = { Text("Frees ${Fmt.bytes(g.bytes)}. You can download it again.", textAlign = TextAlign.Center) },
        confirmButton = { AlertDialogDefaults.ConfirmButton(onClick = { confirm = false; DownloadQueue.removeGroup(ctx, g.id) }) },
        dismissButton = { AlertDialogDefaults.DismissButton(onClick = { confirm = false }) },
    )
}

// ------------------------------------------------------------------ recent

@Composable
private fun RecentScreen(onOpen: (String) -> Unit, onPlay: () -> Unit) {
    val recents by WatchGraph.recents.items.collectAsState()
    val played = load("recent") { WatchGraph.requireApi().items("tracks", sort = "played", limit = 30).items.filter { it.userData.played || it.userData.positionSec > 0 } }
    ListScreen {
        item { Header("Recent") }
        if (recents.isNotEmpty()) item { ListHeader { Text("On this watch", color = Ob.label) } }
        items(recents, key = { "r" + it.id }) { r ->
            FilledTonalButton(onClick = { onOpen(if (r.type == "download") Routes.download(r.id) else Routes.collection(r.id)) }, modifier = Modifier.fillMaxWidth(),
                icon = { Art(r.image, 28) }, label = { Text(r.name, maxLines = 2) }, secondaryLabel = r.subtitle?.let { s -> { Text(s, color = Ob.label, maxLines = 1) } })
        }
        val tracks = played.value.orEmpty()
        if (tracks.isNotEmpty()) item { ListHeader { Text("Recently played", color = Ob.label) } }
        items(tracks.size, key = { "t" + tracks[it].id }) { i ->
            val t = tracks[i]
            Button(onClick = { WatchPlayer.play(tracks.map(MediaItems::track), i); onPlay() }, modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.filledTonalButtonColors(containerColor = Ob.ink2),
                label = { Text(t.name, maxLines = 1, overflow = TextOverflow.Ellipsis) }, secondaryLabel = { Text(t.artistLine ?: "", color = Ob.label, maxLines = 1) })
        }
        if (played.error != null && recents.isEmpty()) item { Loading(played, "Recently played") }
        if (recents.isEmpty() && played.value?.isEmpty() == true) item { Note("Nothing played yet.", Ob.label) }
    }
}

// ------------------------------------------------------------------ now playing

/**
 * Now Playing: title, artist, progress ring, previous / play-pause / next, ±15 s, shuffle, repeat,
 * queue, and where the sound goes (tap for Wear's output switcher). The crown sets the volume.
 */
@Composable
private fun NowPlayingScreen(onQueue: () -> Unit) {
    val ctx = LocalContext.current
    val ui = rememberPlayerUi()
    val c by WatchPlayer.controller.collectAsState()
    val err by WatchPlayer.error.collectAsState()
    val out by AudioOutputs.state.collectAsState()
    val am = remember { ctx.getSystemService(AudioManager::class.java) }
    var vol by remember { mutableIntStateOf(am.getStreamVolume(AudioManager.STREAM_MUSIC)) }
    var volShownAt by remember { mutableStateOf(0L) }
    var acc by remember { mutableFloatStateOf(0f) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    LaunchedEffect(volShownAt) { if (volShownAt > 0) { delay(1500); volShownAt = 0 } }
    val maxVol = remember { am.getStreamMaxVolume(AudioManager.STREAM_MUSIC) }
    val meta = ui.item?.mediaMetadata
    Box(
        Modifier.fillMaxSize()
            .onRotaryScrollEvent { e ->
                val (n, rest) = Volume.steps(acc, e.verticalScrollPixels)
                acc = rest
                if (n != 0) {
                    repeat(kotlin.math.abs(n)) { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, if (n > 0) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER, 0) }
                    vol = am.getStreamVolume(AudioManager.STREAM_MUSIC); volShownAt = System.currentTimeMillis()
                }
                true
            }
            .focusRequester(focus).focusable(),
    ) {
        // Progress ring (or the volume while the crown turns).
        val frac = if (volShownAt > 0) vol.toFloat() / maxVol.coerceAtLeast(1) else if (ui.durationMs > 0) (ui.positionMs.toFloat() / ui.durationMs).coerceIn(0f, 1f) else 0f
        val ringColor = if (volShownAt > 0) Ob.bone else Ob.accent
        Canvas(Modifier.fillMaxSize().padding(3.dp)) {
            val st = Stroke(width = 5.dp.toPx(), cap = StrokeCap.Round)
            val inset = st.width / 2
            drawArc(Ob.line, -90f, 360f, false, Offset(inset, inset), Size(size.width - st.width, size.height - st.width), style = st)
            drawArc(ringColor, -90f, 360f * frac, false, Offset(inset, inset), Size(size.width - st.width, size.height - st.width), style = st)
        }
        Column(Modifier.fillMaxSize().padding(horizontal = 18.dp, vertical = 14.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            // Where the sound goes; tap for Wear's output switcher.
            Row(
                Modifier.clip(RoundedCornerShape(12.dp)).background(Ob.ink3)
                    .then(Modifier.semantics { contentDescription = "Output: ${out.label}. Tap to choose headphones" })
                    .padding(horizontal = 8.dp, vertical = 3.dp)
                    .clickable { AudioOutputs.launchSwitcher(ctx) },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Ico(if (out.headset != null) R.drawable.ic_headphones else R.drawable.ic_volume, null, 12, if (out.headset != null) Ob.bright else Ob.paper)
                Spacer(Modifier.width(4.dp))
                Text(if (volShownAt > 0) "Volume $vol/$maxVol" else out.label, fontSize = 10.sp, color = Ob.paper, maxLines = 1)
            }
            Spacer(Modifier.height(4.dp))
            if (ui.item == null) {
                Text("Nothing playing", color = Ob.paper, fontSize = 14.sp)
            } else {
                Text(meta?.title?.toString() ?: "", color = Ob.bone, fontWeight = FontWeight.Bold, fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
                Text(meta?.artist?.toString() ?: "", color = Ob.paper, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    "${Fmt.duration((ui.positionMs / 1000).toInt()).ifEmpty { "0:00" }} / ${Fmt.duration((ui.durationMs / 1000).toInt()).ifEmpty { "–" }}" + if (ui.count > 1) "  ·  ${Queue.position(ui.index, ui.count)}" else "",
                    color = Ob.label, fontSize = 10.sp, fontFamily = PlexMono,
                )
            }
            err?.let { Text(it, color = Ob.danger, fontSize = 10.sp, maxLines = 2, textAlign = TextAlign.Center) }
            Spacer(Modifier.height(4.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                IconButton(onClick = { c?.seekToPrevious() }, modifier = Modifier.size(40.dp).semantics { contentDescription = "Previous" }) { Ico(R.drawable.ic_prev, null) }
                FilledIconButton(
                    onClick = { c?.let { if (it.playWhenReady) it.pause() else { if (it.playbackState == Player.STATE_IDLE) it.prepare(); it.play() } } },
                    modifier = Modifier.size(52.dp).semantics { contentDescription = if (ui.isPlaying) "Pause" else "Play" },
                ) { Ico(if (c?.playWhenReady == true && ui.item != null) R.drawable.ic_pause else R.drawable.ic_play, null, 28) }
                IconButton(onClick = { c?.seekToNext() }, modifier = Modifier.size(40.dp).semantics { contentDescription = "Next" }) { Ico(R.drawable.ic_next, null) }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                SmallToggle(R.drawable.ic_shuffle, "Shuffle", ui.shuffle) { c?.shuffleModeEnabled = !ui.shuffle }
                SmallText("−15", "Back 15 seconds") { c?.let { it.seekTo((it.currentPosition - 15_000).coerceAtLeast(0)) } }
                SmallToggle(R.drawable.ic_queue, "Queue", false) { onQueue() }
                SmallText("+15", "Forward 15 seconds") { c?.let { it.seekTo((it.currentPosition + 15_000).coerceAtMost(it.duration.takeIf { d -> d > 0 } ?: Long.MAX_VALUE)) } }
                SmallToggle(R.drawable.ic_repeat, when (ui.repeat) { Player.REPEAT_MODE_ONE -> "Repeat one"; Player.REPEAT_MODE_ALL -> "Repeat all"; else -> "Repeat off" }, ui.repeat != Player.REPEAT_MODE_OFF, badge = if (ui.repeat == Player.REPEAT_MODE_ONE) "1" else null) {
                    c?.repeatMode = when (ui.repeat) { Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL; Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
                }
            }
        }
    }
}


@Composable
private fun SmallToggle(res: Int, desc: String, on: Boolean, badge: String? = null, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(32.dp).semantics { contentDescription = desc + if (on) ", on" else "" }) {
        Box(contentAlignment = Alignment.TopEnd) {
            Ico(res, null, 18, if (on) Ob.bright else Ob.paper)
            badge?.let { Text(it, fontSize = 8.sp, color = Ob.bright, fontWeight = FontWeight.Bold) }
        }
    }
}

@Composable
private fun SmallText(t: String, desc: String, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(32.dp).semantics { contentDescription = desc }) {
        Text(t, fontSize = 11.sp, color = Ob.paper, fontFamily = PlexMono, fontWeight = FontWeight.Bold)
    }
}

/** The queue: tap to play from a track; touch and hold to move it or take it out. */
@Composable
private fun QueueScreen() {
    val ui = rememberPlayerUi()
    val c by WatchPlayer.controller.collectAsState()
    var sel by remember { mutableStateOf<Int?>(null) }
    val p = c
    val count = ui.count
    // Read on every player event (ui changes then), so a move or removal shows at once.
    val items = (0 until count).mapNotNull { i -> p?.getMediaItemAt(i) }
    ListScreen {
        item { Header("Queue") }
        if (items.isEmpty()) item { Note("The queue is empty.", Ob.label) }
        items(items.size, key = { "$it:" + items[it].mediaId }) { i ->
            val m = items[i].mediaMetadata
            Button(
                onClick = { p?.seekTo(i, 0); p?.play() },
                onLongClick = { sel = i },
                onLongClickLabel = "Move or remove",
                modifier = Modifier.fillMaxWidth(),
                colors = if (i == ui.index) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors(containerColor = Ob.ink2),
                label = { Text(m.title?.toString() ?: "", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                secondaryLabel = { Text(m.artist?.toString() ?: "", maxLines = 1) },
            )
        }
    }
    AlertDialog(
        visible = sel != null, onDismissRequest = { sel = null },
        title = { Text(sel?.let { items.getOrNull(it)?.mediaMetadata?.title?.toString() } ?: "", maxLines = 2, textAlign = TextAlign.Center) },
        edgeButton = { AlertDialogDefaults.EdgeButton(onClick = { sel = null }) },
    ) {
        val i = sel ?: return@AlertDialog
        item { FilledTonalButton(onClick = { Queue.moveTarget(i, -1, count)?.let { p?.moveMediaItem(i, it) }; sel = null }, enabled = i > 0, modifier = Modifier.fillMaxWidth(), label = { Text("Move up") }) }
        item { FilledTonalButton(onClick = { Queue.moveTarget(i, 1, count)?.let { p?.moveMediaItem(i, it) }; sel = null }, enabled = i < count - 1, modifier = Modifier.fillMaxWidth(), label = { Text("Move down") }) }
        item { FilledTonalButton(onClick = { p?.removeMediaItem(i); sel = null }, modifier = Modifier.fillMaxWidth(), label = { Text("Remove", color = Ob.danger) }) }
    }
}

// ------------------------------------------------------------------ settings

@Composable
private fun SettingsScreen() {
    val ctx = LocalContext.current
    val prefs = WatchGraph.prefs
    val v by prefs.version.collectAsState()
    val session by WatchGraph.session.collectAsState()
    var confirmUnpair by remember { mutableStateOf(false) }
    ListScreen {
        item { Header("Settings") }
        item {
            FilledTonalButton(onClick = { prefs.capMb = nextCap(prefs.capMb); prefs.changed() }, modifier = Modifier.fillMaxWidth(),
                label = { Text("Storage cap") }, secondaryLabel = { Text(remember(v) { capLabel(prefs.capMb) }, color = Ob.bright) })
        }
        item {
            val order = listOf("music-opus", "music-aac", "original")
            FilledTonalButton(onClick = { prefs.profile = order[(order.indexOf(prefs.profile) + 1) % order.size]; prefs.changed() }, modifier = Modifier.fillMaxWidth(),
                label = { Text("Download quality") },
                secondaryLabel = { Text(remember(v) { when (prefs.profile) { "music-aac" -> "AAC 192k (no seeking)"; "original" -> "Original files"; else -> "Opus 128k" } }, color = Ob.bright) })
        }
        item {
            SwitchButton(checked = remember(v) { prefs.wifiOnly }, onCheckedChange = { prefs.wifiOnly = it; prefs.changed(); DownloadQueue.requeueUnfinished(ctx) }, modifier = Modifier.fillMaxWidth(),
                label = { Text("Download on Wi-Fi only") })
        }
        item {
            SwitchButton(checked = remember(v) { prefs.chargingOnly }, onCheckedChange = { prefs.chargingOnly = it; prefs.changed(); DownloadQueue.requeueUnfinished(ctx) }, modifier = Modifier.fillMaxWidth(),
                label = { Text("Download while charging") })
        }
        item {
            SwitchButton(checked = remember(v) { prefs.useSpeaker }, onCheckedChange = { prefs.useSpeaker = it; prefs.changed() }, modifier = Modifier.fillMaxWidth(),
                label = { Text("Watch speaker") }, secondaryLabel = { Text("When no headphones are connected", maxLines = 2) })
        }
        item {
            SwitchButton(checked = remember(v) { prefs.dataSaver }, onCheckedChange = { prefs.dataSaver = it; prefs.changed() }, modifier = Modifier.fillMaxWidth(),
                label = { Text("Data saver") }, secondaryLabel = { Text("Stream at most 256 kbit/s", maxLines = 2) })
        }
        item { FilledTonalButton(onClick = { AudioOutputs.launchSwitcher(ctx) }, modifier = Modifier.fillMaxWidth(), icon = { Ico(R.drawable.ic_headphones, null) }, label = { Text("Headphones") }) }
        item { ListHeader { Text(session?.url?.removePrefix("https://") ?: "", color = Ob.label) } }
        item { Note(if (session?.via == "phone") "Set up from the phone" else "Paired with a code", Ob.label, 12) }
        item {
            OutlinedButton(onClick = { if (confirmUnpair) WatchGraph.unpaired(null) else confirmUnpair = true }, modifier = Modifier.fillMaxWidth(),
                label = { Text(if (confirmUnpair) "Tap again to unpair" else "Unpair this watch", color = Ob.danger) })
        }
        item { Note("Version ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", Ob.label, 11) }
    }
}
