package dev.nullsect0r.obelisk.ui.theme

import android.app.Activity
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import dev.nullsect0r.obelisk.R

/**
 * The shared brand (aricummings.com packages/brand tokens.css, vendored in apps/web/vendor/brand),
 * mapped onto the same token names Lapboard's Compose theme uses. Dark only, 0 radius, IBM Plex
 * Mono/Sans, one accent: Obelisk's magenta (#D9469A / #F07AB8).
 */
@Immutable
data class ObeliskColors(
    val bg: Color,          // --ink
    val panel: Color,       // --ink-2
    val panel2: Color,      // --ink-3
    val fg: Color,          // --bone
    val muted: Color,       // --paper
    val dim: Color,         // --label
    val line: Color,        // --line
    val lineStrong: Color,  // --line-strong
    val accent: Color,      // --accent-obelisk
    val accentBright: Color,// --accent-obelisk-bright (text/lines on the ground)
    val accentInk: Color,   // ink on an accent fill
    val accentSoft: Color,
    val crit: Color,        // --danger
    val ok: Color,          // --ok
    val scrim: Color,       // --scrim
)

val DarkColors = ObeliskColors(
    bg = Color(0xFF070907),
    panel = Color(0xFF0D100D),
    panel2 = Color(0xFF151914),
    fg = Color(0xFFE2DAC2),
    muted = Color(0xFFB2AC94),
    dim = Color(0xFF8C8972),
    line = Color(0xFF262A22),
    lineStrong = Color(0xFF5F6357),
    accent = Color(0xFFD9469A),
    accentBright = Color(0xFFF07AB8),
    accentInk = Color(0xFF070907),
    accentSoft = Color(0x26D9469A),
    crit = Color(0xFFE5705C),
    ok = Color(0xFF6FBF73),
    scrim = Color(0xD1070907),
)

val PlexSans = FontFamily(
    Font(R.font.ibm_plex_sans_regular, FontWeight.Normal),
    Font(R.font.ibm_plex_sans_bold, FontWeight.Bold),
)
val PlexMono = FontFamily(
    Font(R.font.ibm_plex_mono_regular, FontWeight.Normal),
    Font(R.font.ibm_plex_mono_bold, FontWeight.Bold),
)

/** Type roles: Plex Sans for reading, Plex Mono for labels, numbers, codes and the wordmark. */
object ObType {
    val heading = TextStyle(fontFamily = PlexSans, fontWeight = FontWeight.Bold, fontSize = 24.sp, lineHeight = 30.sp, letterSpacing = (-0.01).em)
    val title = TextStyle(fontFamily = PlexSans, fontWeight = FontWeight.Bold, fontSize = 17.sp, lineHeight = 22.sp)
    val body = TextStyle(fontFamily = PlexSans, fontSize = 15.sp, lineHeight = 22.sp)
    val bodySmall = TextStyle(fontFamily = PlexSans, fontSize = 13.sp, lineHeight = 19.sp)
    /** Field/section labels: mono, uppercase, tracked (the web's --tracking-label). */
    val label = TextStyle(fontFamily = PlexMono, fontSize = 11.sp, lineHeight = 16.sp, letterSpacing = 0.08.em)
    val mono = TextStyle(fontFamily = PlexMono, fontSize = 13.sp, lineHeight = 18.sp)
    val control = TextStyle(fontFamily = PlexMono, fontWeight = FontWeight.Bold, fontSize = 13.sp, lineHeight = 18.sp, letterSpacing = 0.04.em)
    val wordmark = TextStyle(fontFamily = PlexMono, fontWeight = FontWeight.Bold, fontSize = 16.sp, letterSpacing = 0.18.em)
}

val LocalOb = staticCompositionLocalOf { DarkColors }

object Ob {
    val c: ObeliskColors @Composable get() = LocalOb.current
}

private val Square = RoundedCornerShape(0.dp)

@Composable
fun ObeliskTheme(content: @Composable () -> Unit) {
    val c = DarkColors
    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = false
                isAppearanceLightNavigationBars = false
            }
        }
    }
    val scheme = darkColorScheme(
        primary = c.accent, onPrimary = c.accentInk, primaryContainer = c.accentSoft, onPrimaryContainer = c.accentBright,
        secondary = c.accentBright, onSecondary = c.accentInk,
        background = c.bg, onBackground = c.fg, surface = c.bg, onSurface = c.fg,
        surfaceVariant = c.panel2, onSurfaceVariant = c.muted, surfaceContainer = c.panel, surfaceContainerHigh = c.panel2,
        surfaceContainerHighest = c.panel2, surfaceContainerLow = c.panel, surfaceContainerLowest = c.bg,
        outline = c.lineStrong, outlineVariant = c.line, error = c.crit, onError = c.accentInk,
        inverseSurface = c.fg, inverseOnSurface = c.bg, scrim = c.scrim,
    )
    val t = Typography().let { d ->
        Typography(
            displayLarge = d.displayLarge.copy(fontFamily = PlexSans), displayMedium = d.displayMedium.copy(fontFamily = PlexSans), displaySmall = d.displaySmall.copy(fontFamily = PlexSans),
            headlineLarge = d.headlineLarge.copy(fontFamily = PlexSans), headlineMedium = d.headlineMedium.copy(fontFamily = PlexSans), headlineSmall = d.headlineSmall.copy(fontFamily = PlexSans),
            titleLarge = d.titleLarge.copy(fontFamily = PlexSans, fontWeight = FontWeight.Bold), titleMedium = d.titleMedium.copy(fontFamily = PlexSans, fontWeight = FontWeight.Bold), titleSmall = d.titleSmall.copy(fontFamily = PlexSans),
            bodyLarge = d.bodyLarge.copy(fontFamily = PlexSans), bodyMedium = d.bodyMedium.copy(fontFamily = PlexSans), bodySmall = d.bodySmall.copy(fontFamily = PlexSans),
            labelLarge = d.labelLarge.copy(fontFamily = PlexMono), labelMedium = d.labelMedium.copy(fontFamily = PlexMono), labelSmall = d.labelSmall.copy(fontFamily = PlexMono),
        )
    }
    CompositionLocalProvider(LocalOb provides c) {
        MaterialTheme(
            colorScheme = scheme,
            typography = t,
            shapes = Shapes(extraSmall = Square, small = Square, medium = Square, large = Square, extraLarge = Square),
            content = content,
        )
    }
}
