package dev.nullsect0r.obelisk.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import dev.nullsect0r.obelisk.BuildConfig
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.Session
import dev.nullsect0r.obelisk.core.Claim
import dev.nullsect0r.obelisk.core.ObeliskApi
import dev.nullsect0r.obelisk.core.Pairing
import dev.nullsect0r.obelisk.core.QrDecode
import dev.nullsect0r.obelisk.ui.theme.Ob
import dev.nullsect0r.obelisk.ui.theme.ObType
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.util.concurrent.Executors

/** A pairing link handed to the app (QR opened by the system camera, or scanned in-app). */
object PendingPair { val link = MutableStateFlow<Pairing.Link?>(null) }

/** Trades a code for a device token (POST /api/v1/devices/claim) and stores it. */
suspend fun claim(url: String, code: String) {
    val api = ObeliskApi(url, { null }, Graph.http)
    val name = listOfNotNull(Build.MANUFACTURER?.replaceFirstChar { it.uppercase() }, Build.MODEL).joinToString(" ").ifBlank { "Android" }
    val c: Claim = api.post("/devices/claim", mapOf("code" to code, "name" to name.take(80), "platform" to "android"))
    Graph.paired(Session(url, c.deviceId, c.token))
}

@Composable
fun PairScreen() {
    val reason by Graph.unpairReason.collectAsState()
    var url by remember { mutableStateOf(Graph.tokens.lastUrl() ?: BuildConfig.DEFAULT_SERVER) }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var scanning by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    val pending by PendingPair.link.collectAsState()

    fun submit(u: String, c: String) {
        val nu = Pairing.normalizeUrl(u)
        val nc = Pairing.normalizeCode(c)
        if (nu == null) { error = "Enter the instance's https:// address."; return }
        if (!Pairing.isPlausibleCode(nc)) { error = "Enter the 8-character code from Settings → Devices."; return }
        busy = true; error = null
        scope.launch {
            try { claim(nu, nc) } catch (e: Exception) { error = if (e is dev.nullsect0r.obelisk.core.ApiException && e.status == 401) "That code is wrong, used or expired. Make a new one." else describe(e) }
            busy = false
        }
    }

    LaunchedEffect(pending) {
        pending?.let { url = it.url; code = it.code; PendingPair.link.value = null; scanning = false; submit(it.url, it.code) }
    }

    val camPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> scanning = ok; if (!ok) error = "Camera permission is needed to scan; you can type the code instead." }

    Column(
        Modifier.fillMaxSize().background(Ob.c.bg).systemBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("OBELISK", style = ObType.wordmark, color = Ob.c.accentBright)
        Text("Pair this phone", style = ObType.heading, color = Ob.c.fg)
        Text("On the web: Settings → Devices → Pair a device. Scan the QR, or type the code.", style = ObType.body, color = Ob.c.muted)
        if (reason != null) Text(reason!!, style = ObType.body, color = Ob.c.crit, modifier = Modifier.testTag("unpair-reason"))

        if (scanning) {
            Scanner(onLink = { PendingPair.link.value = it })
            SecondaryButton("Type the code instead", Modifier.fillMaxWidth()) { scanning = false }
        } else {
            PrimaryButton("Scan QR code", Modifier.fillMaxWidth(), icon = Icons.Filled.QrCodeScanner, enabled = !busy) {
                if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) scanning = true
                else camPerm.launch(Manifest.permission.CAMERA)
            }
        }

        Spacer(Modifier.height(8.dp))
        Label("Instance")
        Field(url, { url = it }, "https://obelisk.example", KeyboardType.Uri, Modifier.testTag("pair-url"))
        Label("Pairing code")
        Field(code, { code = it.uppercase().take(12) }, "XXXX-XXXX", KeyboardType.Ascii, Modifier.testTag("pair-code"), onDone = { submit(url, code) })
        error?.let { Text(it, style = ObType.body, color = Ob.c.crit) }
        PrimaryButton(if (busy) "Pairing…" else "Pair", Modifier.fillMaxWidth().testTag("pair-submit"), enabled = !busy) { submit(url, code) }
        Text("The token is kept in this phone's Keystore. Revoke it any time from Settings → Devices on the web.", style = ObType.bodySmall, color = Ob.c.dim)
    }
}

@Composable
private fun Field(value: String, onChange: (String) -> Unit, hint: String, type: KeyboardType, modifier: Modifier = Modifier, onDone: (() -> Unit)? = null) {
    OutlinedTextField(
        value, onChange, modifier.fillMaxWidth(), singleLine = true, textStyle = ObType.mono,
        placeholder = { Text(hint, style = ObType.mono, color = Ob.c.dim) },
        keyboardOptions = KeyboardOptions(keyboardType = type, capitalization = if (type == KeyboardType.Ascii) KeyboardCapitalization.Characters else KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = if (onDone != null) ImeAction.Done else ImeAction.Next),
        keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Ob.c.accentBright, unfocusedBorderColor = Ob.c.lineStrong, cursorColor = Ob.c.accentBright, focusedTextColor = Ob.c.fg, unfocusedTextColor = Ob.c.fg),
    )
}

/** CameraX preview + a zxing decode of each frame's Y plane (core QrDecode). */
@Composable
private fun Scanner(onLink: (Pairing.Link) -> Unit) {
    val ctx = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val exec = remember { Executors.newSingleThreadExecutor() }
    var found by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth().aspectRatio(1f).border(1.dp, Ob.c.accentBright), contentAlignment = Alignment.Center) {
        AndroidView(factory = { c ->
            PreviewView(c).also { view ->
                val future = ProcessCameraProvider.getInstance(c)
                future.addListener({
                    val provider = future.get()
                    val preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
                    val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
                    analysis.setAnalyzer(exec) { img ->
                        try {
                            if (!found) {
                                val plane = img.planes[0]
                                val buf = plane.buffer
                                val bytes = ByteArray(buf.remaining()).also { buf.get(it) }
                                QrDecode.pairing(bytes, plane.rowStride, img.width, img.height)?.let { found = true; view.post { onLink(it) } }
                            }
                        } finally { img.close() }
                    }
                    runCatching { provider.unbindAll(); provider.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis) }
                }, ContextCompat.getMainExecutor(c))
            }
        }, modifier = Modifier.fillMaxSize())
        Box(Modifier.size(180.dp).border(2.dp, Ob.c.accent))
    }
    DisposableEffect(Unit) {
        onDispose {
            runCatching { ProcessCameraProvider.getInstance(ctx).get().unbindAll() }
            exec.shutdown()
        }
    }
}
