package dev.nullsect0r.obelisk.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import dev.nullsect0r.obelisk.BuildConfig
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.core.Discs
import dev.nullsect0r.obelisk.core.DownloadItem
import dev.nullsect0r.obelisk.core.Downloads
import dev.nullsect0r.obelisk.core.Fmt
import dev.nullsect0r.obelisk.core.ObeliskJson
import dev.nullsect0r.obelisk.core.Release
import dev.nullsect0r.obelisk.offline.ServerNotifyWorker
import dev.nullsect0r.obelisk.ui.theme.Ob
import dev.nullsect0r.obelisk.ui.theme.ObType
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

@Composable
fun ManageScreen(go: (String) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        TopBar("Manage")
        for ((route, title, sub) in listOf(
            Triple("discover", "Discover", "Find films, shows and music and Get them"),
            Triple("server-downloads", "Downloads queue", "The server's torrents, Soulseek and the arrs"),
            Triple("discs", "Discs", "Drives, Import, Eject, Auto-archive"),
            Triple("settings", "Settings", "Sources, devices, storage, backups, this phone"),
        )) ListRow(title, sub, Modifier.testTag("manage-$route"), trailing = { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = Ob.c.dim) }) { go(route) }
    }
}

// ---------------------------------------------------------------- Discover

@Composable
fun DiscoverScreen(onBack: () -> Unit) {
    var q by rememberSaveable { mutableStateOf("") }
    var kind by rememberSaveable { mutableStateOf("movie") }
    var submitted by remember { mutableStateOf("") }
    val got = remember { mutableStateMapOf<String, String>() }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize()) {
        TopBar("Discover", onBack)
        OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth().padding(16.dp, 12.dp), singleLine = true,
            placeholder = { Text("Search films, shows or music", color = Ob.c.dim) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { submitted = q.trim() }),
            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ob.c.accentBright, unfocusedBorderColor = Ob.c.lineStrong))
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for ((k, l) in listOf("movie" to "Films", "tv" to "Shows", "music" to "Music")) Chip(l, kind == k) { kind = k; if (q.isNotBlank()) submitted = q.trim() }
        }
        if (submitted.isNotEmpty()) {
            val r = load(submitted, kind) { Graph.requireApi().discover(submitted, kind) }
            Show(r) { list ->
                if (list.isEmpty()) Message("No results.")
                else LazyColumn {
                    items(list, key = { it.kind + it.foreignId }) { d ->
                        val status = got[d.kind + d.foreignId] ?: d.status
                        ListRow(d.title, listOfNotNull(d.year?.toString(), d.subtitle?.takeIf { it.isNotBlank() }, d.kind).joinToString(" · "),
                            leading = { Art(d.image, d.title, Modifier.width(48.dp), if (d.kind == "movie" || d.kind == "tv") 2f / 3f else 1f) },
                            trailing = {
                                if (status == "not-added") SecondaryButton("Get") {
                                    scope.launch { got[d.kind + d.foreignId] = try { Graph.requireApi().discoverGet(d.kind, d.foreignId); "wanted" } catch (e: Exception) { "error: " + describe(e) } }
                                } else Text(status.uppercase(), style = ObType.label, color = if (status == "in-library") Ob.c.ok else Ob.c.accentBright)
                            })
                    }
                }
            }
        }
    }
}

@Composable
private fun Chip(label: String, selected: Boolean, onClick: () -> Unit) = FilterChip(selected, onClick, { Text(label.uppercase(), style = ObType.control) },
    shape = androidx.compose.ui.graphics.RectangleShape,
    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Ob.c.accent, selectedLabelColor = Ob.c.accentInk, labelColor = Ob.c.muted))

// ---------------------------------------------------------------- Server downloads queue

@Composable
fun ServerDownloadsScreen(onBack: () -> Unit) {
    var live by remember { mutableStateOf<Downloads?>(null) }
    val first = load { Graph.requireApi().downloads() }
    val scope = rememberCoroutineScope()
    var picking by remember { mutableStateOf<DownloadItem?>(null) }
    var msg by remember { mutableStateOf<String?>(null) }
    OnServerEvents("downloads") { e -> runCatching { ObeliskJson.decodeFromString(Downloads.serializer(), e.data) }.getOrNull()?.let { live = it } }
    Column(Modifier.fillMaxSize()) {
        TopBar("Downloads queue", onBack)
        val d = live ?: first.value
        if (d == null) { Show(first) {}; return@Column }
        d.vpn?.let { v -> Text(if (v.on) "VPN on" + (v.publicIp?.let { " · $it" } ?: "") + (v.forwardedPort?.let { " · port $it" } ?: "") else "VPN off", style = ObType.mono, color = if (v.on) Ob.c.ok else Ob.c.dim, modifier = Modifier.padding(16.dp, 8.dp).testTag("vpn")) }
        msg?.let { Text(it, style = ObType.mono, color = Ob.c.accentBright, modifier = Modifier.padding(horizontal = 16.dp)) }
        if (d.items.isEmpty()) { Message("The queue is empty."); return@Column }
        LazyColumn(Modifier.testTag("queue")) {
            items(d.items, key = { it.source + it.id }) { it ->
                Column(Modifier.padding(16.dp, 10.dp)) {
                    Text(it.title, style = ObType.body, color = Ob.c.fg, maxLines = 2)
                    Text(listOfNotNull(it.source, it.status, Fmt.percent(it.progress), Fmt.bytes(it.sizeBytes), if (it.speedBps > 0) Fmt.bytes(it.speedBps) + "/s" else null, it.etaSec?.let { s -> "ETA " + Fmt.duration(s.toInt()) }).joinToString(" · "),
                        style = ObType.mono, color = Ob.c.dim)
                    it.error?.let { e -> Text(e, style = ObType.bodySmall, color = Ob.c.crit) }
                    Spacer(Modifier.height(6.dp)); Meter(it.progress.toFloat())
                    FlowRow(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        fun act(a: String) = scope.launch { msg = try { Graph.requireApi().downloadAction(it.source, it.id, a); "$a: ${it.title}" } catch (e: Exception) { describe(e) }; first.reload() }
                        if (it.status == "paused") SecondaryButton("Resume") { act("resume") } else if (it.source == "qbit" || it.source == "slskd") SecondaryButton("Pause") { act("pause") }
                        SecondaryButton("Remove", danger = true) { act("remove") }
                        if (it.arr?.name != null && it.arr?.itemId != null) SecondaryButton("Pick release") { picking = it }
                    }
                }
                androidx.compose.material3.HorizontalDivider(color = Ob.c.line)
            }
        }
    }
    picking?.let { p -> ReleasePicker(p, onDismiss = { picking = null }) { msg = it; picking = null } }
}

@Composable
private fun ReleasePicker(item: DownloadItem, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    val arr = item.arr!!.name!!
    val r = load(item.id) { Graph.requireApi().releases(arr, item.arr!!.itemId!!) }
    val scope = rememberCoroutineScope()
    AlertDialog(onDismissRequest = onDismiss, containerColor = Ob.c.panel, shape = androidx.compose.ui.graphics.RectangleShape,
        title = { Text("Pick a release", style = ObType.title, color = Ob.c.fg) },
        text = {
            Show(r) { list ->
                LazyColumn {
                    items(list, key = { it.guid }) { rel: Release ->
                        Column(Modifier.fillMaxWidth().clickable {
                            scope.launch { onDone(try { Graph.requireApi().grab(arr, rel); "Grabbed ${rel.title}" } catch (e: Exception) { describe(e) }) }
                        }.padding(vertical = 8.dp)) {
                            Text(rel.title, style = ObType.bodySmall, color = if (rel.approved) Ob.c.fg else Ob.c.dim)
                            Text(listOfNotNull(rel.quality, Fmt.bytes(rel.sizeBytes).ifEmpty { null }, rel.seeders?.let { "$it seeders" }, rel.indexer, rel.ageDays?.let { "${it}d" }).joinToString(" · "), style = ObType.label, color = Ob.c.dim)
                            if (rel.rejections.isNotEmpty()) Text(rel.rejections.first(), style = ObType.label, color = Ob.c.crit)
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onDismiss) { Text("CLOSE", style = ObType.control, color = Ob.c.muted) } })
}

// ---------------------------------------------------------------- Discs

@Composable
fun DiscsScreen(onBack: () -> Unit) {
    var live by remember { mutableStateOf<Discs?>(null) }
    val first = load { Graph.requireApi().discs() }
    val hist = load { Graph.requireApi().discHistory() }
    val scope = rememberCoroutineScope()
    var msg by remember { mutableStateOf<String?>(null) }
    OnServerEvents("discs") { e -> runCatching { ObeliskJson.decodeFromString(Discs.serializer(), e.data) }.getOrNull()?.let { live = it } }
    Column(Modifier.fillMaxSize()) {
        TopBar("Discs", onBack)
        val d = live ?: first.value
        if (d == null) { Show(first) {}; return@Column }
        LazyColumn(Modifier.testTag("discs")) {
            item {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Auto-archive", style = ObType.title, color = Ob.c.fg)
                        Text(if (d.autoArchive) "Every disc is ripped on insert" else "Wait for Import this disc", style = ObType.bodySmall, color = Ob.c.muted)
                    }
                    Switch(d.autoArchive, { on -> scope.launch { msg = try { Graph.requireApi().setAutoArchive(on); live = d.copy(autoArchive = on); null } catch (e: Exception) { describe(e) } } },
                        Modifier.testTag("auto-archive"), colors = SwitchDefaults.colors(checkedTrackColor = Ob.c.accent, checkedThumbColor = Ob.c.accentInk))
                }
                msg?.let { Text(it, style = ObType.mono, color = Ob.c.accentBright, modifier = Modifier.padding(horizontal = 16.dp)) }
                androidx.compose.material3.HorizontalDivider(color = Ob.c.line)
            }
            items(d.drives, key = { it.id }) { dr ->
                Column(Modifier.padding(16.dp)) {
                    Label(dr.name.ifBlank { dr.id })
                    Text(listOfNotNull(dr.state, dr.media, dr.title ?: dr.label, dr.progress?.let { Fmt.percent(if (it > 1) it / 100 else it) }).joinToString(" · "), style = ObType.body, color = Ob.c.fg, modifier = Modifier.testTag("drive-${dr.id}"))
                    dr.progress?.let { Meter((if (it > 1) it / 100 else it).toFloat(), Modifier.padding(top = 6.dp)) }
                    Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        fun act(a: String) = scope.launch { msg = try { Graph.requireApi().discAction(dr.id, a); "${a.replaceFirstChar { it.uppercase() }} sent to ${dr.name}" } catch (e: Exception) { describe(e) }; first.reload() }
                        PrimaryButton("Import", enabled = dr.state == "loaded") { act("import") }
                        SecondaryButton("Eject", enabled = dr.state != "unavailable") { act("eject") }
                    }
                }
                androidx.compose.material3.HorizontalDivider(color = Ob.c.line)
            }
            item { Label("History", Modifier.padding(16.dp, 16.dp, 16.dp, 4.dp)) }
            items(hist.value?.items.orEmpty(), key = { "h${it.id}" }) { h ->
                ListRow(h.title ?: h.label ?: "Disc", listOfNotNull(h.kind, h.status, DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(h.startedAt)), h.error).joinToString(" · "))
            }
        }
    }
}

// ---------------------------------------------------------------- Settings

@Composable
fun SettingsScreen(onBack: () -> Unit) {
    val api = Graph.requireApi()
    val vpn = load { api.vpn() }
    val services = load { api.services() }
    val devices = load { api.devices() }
    val storage = load { api.storage() }
    val backups = load { api.backups() }
    var refresh by remember { mutableIntStateOf(0) }
    val ctx = LocalContext.current
    val notifPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    var confirmUnpair by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize()) {
        TopBar("Settings", onBack)
        LazyColumn(Modifier.testTag("settings")) {
            item { Section("Sources") }
            item {
                val v = vpn.value
                ListRow("VPN", v?.let { if (!it.configured) "Not configured" else if (it.on) "On" + (it.publicIp?.let { ip -> " · $ip" } ?: "") + (it.healthy?.let { h -> if (h) " · healthy" else " · unhealthy" } ?: "") else "Off (downloads use the normal network)" } ?: vpn.error ?: "…")
            }
            items(services.value?.services.orEmpty(), key = { "s" + it.name }) { s ->
                ListRow(s.name, listOfNotNull(s.state, s.health, s.status).joinToString(" · "), trailing = {
                    Text(if (s.health == "healthy" || (s.health == null && s.state == "running")) "OK" else (s.health ?: s.state ?: "?").uppercase(), style = ObType.label,
                        color = if (s.health == "healthy" || (s.health == null && s.state == "running")) Ob.c.ok else Ob.c.crit)
                })
            }
            services.error?.let { item { ListRow("Services", it) } }

            item { Section("Devices") }
            items(devices.value.orEmpty(), key = { "d" + it.id }) { d ->
                ListRow(d.name + if (d.current) " (this phone)" else "", listOfNotNull(d.platform, d.lastSeenAt?.let { "seen " + DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(it)) }).joinToString(" · "))
            }
            item { Text("Pair or revoke devices from the web (owner only).", style = ObType.bodySmall, color = Ob.c.dim, modifier = Modifier.padding(16.dp, 8.dp)) }

            item { Section("Watch") }
            item {
                var busy by remember { mutableStateOf(false) }
                var result by remember { mutableStateOf<String?>(null) }
                ListRow("Set up watch", result ?: "Gives your Wear OS watch its own access to this server (\"<phone> watch\", revocable on the web). Needs the Obelisk watch app from Google Play.",
                    modifier = Modifier.testTag("setup-watch"),
                    trailing = {
                        TextButton({
                            busy = true; result = "Setting up…"
                            scope.launch {
                                result = when (val r = dev.nullsect0r.obelisk.WatchSetup.setUp(ctx)) {
                                    is dev.nullsect0r.obelisk.WatchSetup.Outcome.Done -> "Sent to ${r.watches.joinToString()} as \"${r.deviceName}\"" + if (r.confirmed) ". The watch is ready." else ". Open Obelisk on the watch."
                                    is dev.nullsect0r.obelisk.WatchSetup.Outcome.Failed -> r.message
                                }
                                busy = false
                                devices.reload()
                            }
                        }, enabled = !busy) { Text(if (busy) "…" else "SET UP", style = ObType.control, color = Ob.c.accentBright) }
                    })
            }

            item { Section("Storage") }
            items(storage.value?.disks?.entries?.toList().orEmpty(), key = { "k" + it.key }) { (path, s) ->
                ListRow(path, "${Fmt.bytes(s.free)} free of ${Fmt.bytes(s.total)}", trailing = { Text(Fmt.percent(if (s.total > 0) s.used.toDouble() / s.total else 0.0), style = ObType.mono, color = Ob.c.dim) })
            }
            storage.value?.snapraid?.let { sr -> item { ListRow("SnapRAID", sr.entries.joinToString(" · ") { (k, v) -> "$k: " + ((v as? kotlinx.serialization.json.JsonObject)?.get("result")?.toString()?.trim('"') ?: v.toString().take(30)) }) } }

            item { Section("Backups") }
            items(backups.value?.runs.orEmpty().take(5), key = { "b" + it.id }) { b ->
                ListRow(b.input ?: "backup", listOfNotNull(b.status, DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(b.createdAt)), b.error).joinToString(" · "))
            }
            if (backups.value?.runs?.isEmpty() == true) item { ListRow("No runs recorded yet") }

            item { Section("This phone") }
            item {
                var wifi by remember { mutableStateOf(Graph.prefs.wifiOnly) }
                Toggle("Download on Wi-Fi only", "Offline copies wait for an unmetered network", wifi, "wifi-only") { wifi = it; Graph.prefs.wifiOnly = it; scope.launch { Graph.offline.requeueUnfinished() } }
            }
            item {
                var cap by remember { mutableIntStateOf(Graph.prefs.storageCapGb) }
                ListRow("Offline storage cap", if (cap == 0) "No cap" else "$cap GB", trailing = {
                    Row { for (g in listOf(2, 8, 32, 0)) TextButton({ cap = g; Graph.prefs.storageCapGb = g }) { Text(if (g == 0) "∞" else "$g", style = ObType.control, color = if (cap == g) Ob.c.accentBright else Ob.c.dim) } }
                })
            }
            item {
                var on by remember { mutableStateOf(Graph.prefs.serverNotifications) }
                Toggle("Rip and import notifications", "Checks the server every 15 minutes (no push service)", on, "notify") {
                    on = it; Graph.prefs.serverNotifications = it; ServerNotifyWorker.apply(ctx, it)
                    if (it && Build.VERSION.SDK_INT >= 33) notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
            item { ListRow("Instance", Graph.session.value?.url) }
            item { ListRow("App version", BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")") }
            item { Row(Modifier.padding(16.dp)) { SecondaryButton("Unpair this phone", danger = true) { confirmUnpair = true } } }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
    if (confirmUnpair) AlertDialog(onDismissRequest = { confirmUnpair = false }, containerColor = Ob.c.panel, shape = androidx.compose.ui.graphics.RectangleShape,
        title = { Text("Unpair?", style = ObType.title, color = Ob.c.fg) },
        text = { Text("The token is forgotten on this phone (revoke it on the web too). Downloads stay.", style = ObType.body, color = Ob.c.muted) },
        confirmButton = { TextButton({ confirmUnpair = false; Graph.unpaired(null) }) { Text("UNPAIR", style = ObType.control, color = Ob.c.crit) } },
        dismissButton = { TextButton({ confirmUnpair = false }) { Text("CANCEL", style = ObType.control, color = Ob.c.muted) } })
}

@Composable
private fun Section(t: String) = Label(t, Modifier.padding(16.dp, 20.dp, 16.dp, 6.dp))

@Composable
private fun Toggle(title: String, sub: String, value: Boolean, tag: String, onChange: (Boolean) -> Unit) =
    ListRow(title, sub, trailing = { Switch(value, onChange, Modifier.testTag(tag), colors = SwitchDefaults.colors(checkedTrackColor = Ob.c.accent, checkedThumbColor = Ob.c.accentInk)) })
