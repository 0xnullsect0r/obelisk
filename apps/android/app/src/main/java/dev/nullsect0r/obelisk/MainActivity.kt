package dev.nullsect0r.obelisk

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DownloadForOffline
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.VideoLibrary
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.Pairing
import dev.nullsect0r.obelisk.ui.DiscoverScreen
import dev.nullsect0r.obelisk.ui.DiscsScreen
import dev.nullsect0r.obelisk.ui.HomeScreen
import dev.nullsect0r.obelisk.ui.ItemScreen
import dev.nullsect0r.obelisk.ui.LibraryScreen
import dev.nullsect0r.obelisk.ui.ManageScreen
import dev.nullsect0r.obelisk.ui.MiniPlayer
import dev.nullsect0r.obelisk.ui.NowPlayingScreen
import dev.nullsect0r.obelisk.ui.OfflineScreen
import dev.nullsect0r.obelisk.ui.PairScreen
import dev.nullsect0r.obelisk.ui.PendingPair
import dev.nullsect0r.obelisk.ui.PlayerConnection
import dev.nullsect0r.obelisk.ui.SearchScreen
import dev.nullsect0r.obelisk.ui.ServerDownloadsScreen
import dev.nullsect0r.obelisk.ui.SettingsScreen
import dev.nullsect0r.obelisk.ui.VideoScreen
import dev.nullsect0r.obelisk.ui.theme.Ob
import dev.nullsect0r.obelisk.ui.theme.ObType
import dev.nullsect0r.obelisk.ui.theme.ObeliskTheme
import kotlinx.coroutines.flow.MutableStateFlow

class MainActivity : ComponentActivity() {
    private val openRoute = MutableStateFlow<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(0xFF070907.toInt()), SystemBarStyle.dark(0xFF070907.toInt()))
        super.onCreate(savedInstanceState)
        handle(intent)
        PlayerConnection.connect(this)
        if (Build.VERSION.SDK_INT >= 33) registerForActivityResult(ActivityResultContracts.RequestPermission()) {}.launch(Manifest.permission.POST_NOTIFICATIONS)
        setContent { ObeliskTheme { Root(openRoute) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        intent?.data?.toString()?.let(Pairing::parseLink)?.let { link ->
            // A new pairing link replaces the current pairing only if we aren't paired (or it's another instance).
            if (Graph.session.value == null || Graph.session.value?.url != link.url) { Graph.unpaired(null); PendingPair.link.value = link }
        }
        intent?.getStringExtra("open")?.let { openRoute.value = it }
    }
}

/** Items handed from a list to the video screen (so it can show the title before the server answers). */
object NavItems { val map = mutableMapOf<String, LibraryItem>() }

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun Root(openRoute: MutableStateFlow<String?>) {
    val session by Graph.session.collectAsState()
    Box(Modifier.fillMaxSize().background(Ob.c.bg).semantics { testTagsAsResourceId = true }) {
        if (session == null) PairScreen() else Shell(openRoute)
    }
}

private val TABS = listOf(
    Triple("home", "Home", Icons.Filled.Home),
    Triple("library", "Library", Icons.Filled.VideoLibrary),
    Triple("search", "Search", Icons.Filled.Search),
    Triple("offline", "Downloads", Icons.Filled.DownloadForOffline),
    Triple("manage", "Manage", Icons.Filled.Tune),
)

@Composable
private fun Shell(openRoute: MutableStateFlow<String?>) {
    val nav = rememberNavController()
    val back by nav.currentBackStackEntryAsState()
    val route = back?.destination?.route
    val open by openRoute.collectAsState()
    LaunchedEffect(open) { open?.let { nav.navigate(it); openRoute.value = null } }
    val fullScreen = route?.startsWith("video") == true
    val openItem: (LibraryItem) -> Unit = { i -> NavItems.map[i.id] = i; if (i.isVideo) nav.navigate("video/${i.id}") else nav.navigate("item/${i.id}") }
    val playVideo: (LibraryItem) -> Unit = { i -> NavItems.map[i.id] = i; nav.navigate("video/${i.id}") }

    Column(Modifier.fillMaxSize().let { if (fullScreen) it else it.systemBarsPadding() }) {
        Box(Modifier.weight(1f)) {
            NavHost(nav, startDestination = "home") {
                composable("home") { HomeScreen(onOpen = { i -> if (i.isVideo) nav.navigate("item/${i.id}") else openItem(i) }, onOffline = { tab(nav, "offline") }) }
                composable("library") { LibraryScreen(openItem) }
                composable("search") { SearchScreen { i -> nav.navigate("item/${i.id}") } }
                composable("offline") { OfflineScreen(onPlayVideo = { e -> nav.navigate("video/${e.itemId}") }) }
                composable("manage") { ManageScreen { nav.navigate(it) } }
                composable("item/{id}") { e ->
                    ItemScreen(e.arguments!!.getString("id")!!, onBack = { nav.popBackStack() }, onOpen = { i -> nav.navigate("item/${i.id}") }, onPlayVideo = playVideo)
                }
                composable("video/{id}") { e -> val id = e.arguments!!.getString("id")!!; VideoScreen(NavItems.map[id], id) { nav.popBackStack() } }
                composable("nowplaying") { NowPlayingScreen { nav.popBackStack() } }
                composable("discover") { DiscoverScreen { nav.popBackStack() } }
                composable("server-downloads") { ServerDownloadsScreen { nav.popBackStack() } }
                composable("discs") { DiscsScreen { nav.popBackStack() } }
                composable("settings") { SettingsScreen { nav.popBackStack() } }
            }
        }
        if (!fullScreen) {
            if (route != "nowplaying") MiniPlayer { nav.navigate("nowplaying") }
            NavigationBar(containerColor = Ob.c.bg, tonalElevation = androidx.compose.ui.unit.Dp(0f)) {
                TABS.forEach { (r, label, icon) ->
                    val selected = back?.destination?.hierarchy()?.any { it == r } == true || route == r
                    NavigationBarItem(selected, { tab(nav, r) }, { Icon(icon, label) }, Modifier.testTag("tab-$r"),
                        label = { Text(label.uppercase(), style = ObType.label) },
                        colors = NavigationBarItemDefaults.colors(selectedIconColor = Ob.c.accentBright, selectedTextColor = Ob.c.accentBright, indicatorColor = Ob.c.accentSoft, unselectedIconColor = Ob.c.dim, unselectedTextColor = Ob.c.dim))
                }
            }
        }
    }
}

private fun androidx.navigation.NavDestination.hierarchy() = generateSequence(this) { it.parent }.map { it.route }

/** A tab: back to its root when it's already in the stack, else switch (keeping each tab's own stack). */
private fun tab(nav: NavHostController, r: String) {
    if (nav.popBackStack(r, inclusive = false)) return
    nav.navigate(r) {
        popUpTo(nav.graph.startDestinationId) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}
