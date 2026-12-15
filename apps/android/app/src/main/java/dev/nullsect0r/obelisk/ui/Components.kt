package dev.nullsect0r.obelisk.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.core.ApiException
import dev.nullsect0r.obelisk.ui.theme.Ob
import dev.nullsect0r.obelisk.ui.theme.ObType
import java.io.IOException

/** A screen's top line: back arrow (optional), the title, trailing actions. */
@Composable
fun TopBar(title: String, onBack: (() -> Unit)? = null, actions: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back", tint = Ob.c.fg) }
        else Spacer(Modifier.width(12.dp))
        Text(title, style = ObType.title, color = Ob.c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        actions()
    }
    HorizontalDivider(color = Ob.c.line)
}

@Composable
fun Label(text: String, modifier: Modifier = Modifier) =
    Text(text.uppercase(), style = ObType.label, color = Ob.c.dim, modifier = modifier)

@Composable
fun PrimaryButton(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, enabled: Boolean = true, onClick: () -> Unit) {
    Button(onClick, modifier, enabled = enabled, shape = RectangleShape, contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Ob.c.accent, contentColor = Ob.c.accentInk, disabledContainerColor = Ob.c.panel2, disabledContentColor = Ob.c.dim)) {
        if (icon != null) { Icon(icon, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)) }
        Text(text.uppercase(), style = ObType.control)
    }
}

@Composable
fun SecondaryButton(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, enabled: Boolean = true, danger: Boolean = false, onClick: () -> Unit) {
    val col = if (danger) Ob.c.crit else Ob.c.fg
    OutlinedButton(onClick, modifier, enabled = enabled, shape = RectangleShape, border = BorderStroke(1.dp, if (enabled) Ob.c.lineStrong else Ob.c.line),
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp), colors = ButtonDefaults.outlinedButtonColors(contentColor = col)) {
        if (icon != null) { Icon(icon, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)) }
        Text(text.uppercase(), style = ObType.control)
    }
}

/** Artwork with a flat fallback (the item's name in mono caps). */
@Composable
fun Art(path: String?, name: String, modifier: Modifier = Modifier, ratio: Float = 2f / 3f, width: Int = 400, local: String? = null) {
    Box(modifier.aspectRatio(ratio).background(Ob.c.panel).border(1.dp, Ob.c.line), contentAlignment = Alignment.Center) {
        Text(name.take(24).uppercase(), style = ObType.label, color = Ob.c.dim, modifier = Modifier.padding(6.dp), maxLines = 3)
        val model = local?.let { java.io.File(it) } ?: Graph.api?.imageUrl(path, width)
        if (model != null) AsyncImage(model = model, contentDescription = name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
    }
}

/** A thin progress rule (resume point, download progress). */
@Composable
fun Meter(fraction: Float, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(3.dp).background(Ob.c.line)) {
        Box(Modifier.fillMaxWidth(fraction.coerceIn(0f, 1f)).height(3.dp).background(Ob.c.accent))
    }
}

@Composable
fun ListRow(title: String, subtitle: String? = null, modifier: Modifier = Modifier, leading: @Composable (() -> Unit)? = null, trailing: @Composable (() -> Unit)? = null, onClick: (() -> Unit)? = null) {
    Row(
        modifier.fillMaxWidth().let { if (onClick != null) it.clickable(onClick = onClick) else it }.padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        leading?.invoke()
        Column(Modifier.weight(1f)) {
            Text(title, style = ObType.body, color = Ob.c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!subtitle.isNullOrBlank()) Text(subtitle, style = ObType.mono, color = Ob.c.dim, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        trailing?.invoke()
    }
    HorizontalDivider(color = Ob.c.line)
}

@Composable
fun Centered(content: @Composable () -> Unit) = Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) { content() }

@Composable
fun Loading() = Centered { CircularProgressIndicator(color = Ob.c.accent, strokeWidth = 2.dp) }

@Composable
fun Message(text: String, action: String? = null, onAction: (() -> Unit)? = null) = Centered {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text, style = ObType.body, color = Ob.c.muted)
        if (action != null && onAction != null) { Spacer(Modifier.height(12.dp)); SecondaryButton(action, onClick = onAction) }
    }
}

/** A loading → value | error state for one request; [reload] runs it again. */
class Loaded<T>(val value: T?, val error: String?, val loading: Boolean, val reload: () -> Unit)

fun describe(e: Throwable): String = when (e) {
    is ApiException -> e.message ?: "Server error ${e.status}"
    is IOException -> "Can't reach the server. Downloads still play offline."
    else -> e.message ?: e.toString()
}

@Composable
fun <T> load(vararg keys: Any?, block: suspend () -> T): Loaded<T> {
    var gen by remember { mutableIntStateOf(0) }
    var value by remember(*keys) { mutableStateOf<T?>(null) }
    var error by remember(*keys) { mutableStateOf<String?>(null) }
    var loading by remember(*keys) { mutableStateOf(true) }
    LaunchedEffect(*keys, gen) {
        loading = true
        try { value = block(); error = null } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = describe(e) }
        loading = false
    }
    return Loaded(value, error, loading) { gen++ }
}

/** Standard rendering of a [Loaded]: spinner, error with Retry, or [content]. */
@Composable
fun <T> Show(l: Loaded<T>, content: @Composable (T) -> Unit) {
    val v = l.value
    when {
        v != null -> content(v)
        l.error != null -> Message(l.error, "Retry", l.reload)
        else -> Loading()
    }
}
