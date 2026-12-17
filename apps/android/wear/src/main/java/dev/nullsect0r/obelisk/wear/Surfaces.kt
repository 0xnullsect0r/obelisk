package dev.nullsect0r.obelisk.wear

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DimensionBuilders.dp
import androidx.wear.protolayout.DimensionBuilders.expand
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.ModifiersBuilders
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.LongTextComplicationData
import androidx.wear.watchface.complications.data.MonochromaticImage
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import androidx.wear.watchface.complications.datasource.SuspendingComplicationDataSourceService
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** Asks the system to redraw the tile and the complication (track or play state changed). */
object WatchSurfaces {
    fun update(ctx: Context) {
        runCatching { TileService.getUpdater(ctx).requestUpdate(NowPlayingTileService::class.java) }
        runCatching { ComplicationDataSourceUpdateRequester.create(ctx, ComponentName(ctx, NowPlayingComplicationService::class.java)).requestUpdateAll() }
    }

    fun open(ctx: Context, what: String = WearActivity.OPEN_NOW_PLAYING): PendingIntent = PendingIntent.getActivity(
        ctx, what.hashCode(), Intent(ctx, WearActivity::class.java).putExtra(WearActivity.EXTRA_OPEN, what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
}

/**
 * The tile: the current track with previous / play-pause / next, or "Play a download" when nothing
 * is playing (shuffles the watch's downloads; "Browse music" when there are none). Tap the title
 * for Now Playing. Buttons reload the tile with their id; the request then drives the player through
 * a MediaController.
 */
class NowPlayingTileService : TileService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    override fun onTileRequest(requestParams: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> = scope.future {
        WatchGraph.init(application)
        val clicked = requestParams.currentState.lastClickableId
        if (clicked in setOf(ID_TOGGLE, ID_NEXT, ID_PREV) && WatchGraph.prefs.nowPlaying?.active == true) {
            command(clicked)
        }
        val np = WatchGraph.prefs.nowPlaying?.takeIf { it.active }
        val hasDownloads = WatchGraph.downloads.items.value.any { it.done }
        TileBuilders.Tile.Builder()
            .setResourcesVersion(RES_VERSION)
            .setFreshnessIntervalMillis(if (np != null) 0 else 30 * 60 * 1000)
            .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(layout(np, hasDownloads, WatchGraph.session.value != null)))
            .build()
    }

    /** Play/pause/next/previous through the session (the service is running while a track is loaded). */
    private suspend fun command(id: String) {
        // Bound through the application context: the tile service may be destroyed before release.
        val app = applicationContext
        val token = SessionToken(app, ComponentName(app, PlaybackService::class.java))
        val c = withTimeoutOrNull(4000) { MediaController.Builder(app, token).buildAsync().await() } ?: return
        try {
            when (id) {
                ID_TOGGLE -> if (c.playWhenReady) c.pause() else { if (c.playbackState == Player.STATE_IDLE) c.prepare(); c.play() }
                ID_NEXT -> c.seekToNext()
                ID_PREV -> c.seekToPrevious()
            }
            // Let the service publish the new state for this render.
            delay(350)
        } finally {
            c.release()
        }
    }

    override fun onTileResourcesRequest(requestParams: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> = scope.future {
        fun img(res: Int) = ResourceBuilders.ImageResource.Builder()
            .setAndroidResourceByResId(ResourceBuilders.AndroidImageResourceByResId.Builder().setResourceId(res).build()).build()
        ResourceBuilders.Resources.Builder().setVersion(RES_VERSION)
            .addIdToImageMapping("play", img(R.drawable.ic_play))
            .addIdToImageMapping("pause", img(R.drawable.ic_pause))
            .addIdToImageMapping("next", img(R.drawable.ic_next))
            .addIdToImageMapping("prev", img(R.drawable.ic_prev))
            .addIdToImageMapping("mark", img(R.drawable.ic_stat_obelisk))
            .build()
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    private fun text(s: String, size: Float, color: Int, bold: Boolean = false, maxLines: Int = 1) = LayoutElementBuilders.Text.Builder()
        .setText(s).setMaxLines(maxLines)
        .setMultilineAlignment(LayoutElementBuilders.TEXT_ALIGN_CENTER)
        .setOverflow(LayoutElementBuilders.TEXT_OVERFLOW_ELLIPSIZE)
        .setFontStyle(LayoutElementBuilders.FontStyle.Builder().setSize(sp(size)).setColor(argb(color))
            .setWeight(if (bold) LayoutElementBuilders.FONT_WEIGHT_BOLD else LayoutElementBuilders.FONT_WEIGHT_NORMAL).build())
        .build()

    private fun launch(what: String) = ActionBuilders.LaunchAction.Builder().setAndroidActivity(
        ActionBuilders.AndroidActivity.Builder().setPackageName(packageName).setClassName(WearActivity::class.java.name)
            .addKeyToExtraMapping(WearActivity.EXTRA_OPEN, ActionBuilders.AndroidStringExtra.Builder().setValue(what).build()).build(),
    ).build()

    private fun button(id: String, icon: String, size: Float, fill: Int, tint: Int, label: String) = LayoutElementBuilders.Box.Builder()
        .setWidth(dp(size)).setHeight(dp(size))
        .setModifiers(
            ModifiersBuilders.Modifiers.Builder()
                .setBackground(ModifiersBuilders.Background.Builder().setColor(argb(fill)).setCorner(ModifiersBuilders.Corner.Builder().setRadius(dp(size / 2)).build()).build())
                .setClickable(ModifiersBuilders.Clickable.Builder().setId(id).setOnClick(ActionBuilders.LoadAction.Builder().build()).build())
                .setSemantics(ModifiersBuilders.Semantics.Builder().setContentDescription(label).build())
                .build(),
        )
        .addContent(
            LayoutElementBuilders.Image.Builder().setResourceId(icon).setWidth(dp(size * 0.5f)).setHeight(dp(size * 0.5f))
                .setColorFilter(LayoutElementBuilders.ColorFilter.Builder().setTint(argb(tint)).build()).build(),
        )
        .build()

    private fun spacer(w: Float = 0f, h: Float = 0f) = LayoutElementBuilders.Spacer.Builder().apply { if (w > 0) setWidth(dp(w)); if (h > 0) setHeight(dp(h)) }.build()

    private fun layout(np: NowPlaying?, hasDownloads: Boolean, paired: Boolean): LayoutElementBuilders.LayoutElement {
        val col = LayoutElementBuilders.Column.Builder().setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
        col.addContent(text("OBELISK", 11f, LABEL, bold = true))
        col.addContent(spacer(h = 6f))
        val openWhat: String
        if (np != null) {
            openWhat = WearActivity.OPEN_NOW_PLAYING
            col.addContent(LayoutElementBuilders.Box.Builder().setWidth(dp(170f)).addContent(text(np.title, 16f, BONE, bold = true, maxLines = 2)).build())
            np.artist?.takeIf { it.isNotBlank() }?.let { col.addContent(LayoutElementBuilders.Box.Builder().setWidth(dp(150f)).addContent(text(it, 13f, PAPER)).build()) }
            col.addContent(spacer(h = 10f))
            col.addContent(
                LayoutElementBuilders.Row.Builder().setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
                    .addContent(button(ID_PREV, "prev", 40f, INK3, BONE, "Previous"))
                    .addContent(spacer(w = 10f))
                    .addContent(button(ID_TOGGLE, if (np.playing) "pause" else "play", 56f, ACCENT, INK, if (np.playing) "Pause" else "Play"))
                    .addContent(spacer(w = 10f))
                    .addContent(button(ID_NEXT, "next", 40f, INK3, BONE, "Next"))
                    .build(),
            )
        } else {
            // Signed out: only "Set up" (downloads play again once the watch is paired).
            val playDl = paired && hasDownloads
            openWhat = if (playDl) WearActivity.OPEN_PLAY_DOWNLOADS else WearActivity.OPEN_HOME
            col.addContent(text(if (!paired) "Not set up" else "Nothing playing", 15f, PAPER))
            col.addContent(spacer(h = 12f))
            val label = when {
                !paired -> "Set up"
                playDl -> "Play a download"
                else -> "Browse music"
            }
            col.addContent(
                LayoutElementBuilders.Box.Builder().setWidth(dp(150f)).setHeight(dp(48f))
                    .setModifiers(
                        ModifiersBuilders.Modifiers.Builder()
                            .setBackground(ModifiersBuilders.Background.Builder().setColor(argb(ACCENT)).setCorner(ModifiersBuilders.Corner.Builder().setRadius(dp(24f)).build()).build())
                            .setClickable(ModifiersBuilders.Clickable.Builder().setId("start").setOnClick(launch(openWhat)).build())
                            .build(),
                    )
                    .addContent(text(label, 15f, INK, bold = true))
                    .build(),
            )
        }
        return LayoutElementBuilders.Box.Builder()
            .setWidth(expand()).setHeight(expand())
            .setModifiers(
                ModifiersBuilders.Modifiers.Builder()
                    .setClickable(ModifiersBuilders.Clickable.Builder().setId("open").setOnClick(launch(openWhat)).build())
                    .setSemantics(ModifiersBuilders.Semantics.Builder().setContentDescription(Surfaces.spoken(np)).build())
                    .build(),
            )
            .addContent(col.build())
            .build()
    }

    companion object {
        const val RES_VERSION = "1"
        const val ID_TOGGLE = "toggle"
        const val ID_NEXT = "next"
        const val ID_PREV = "prev"
        const val ACCENT = 0xFFD9469A.toInt()
        const val BONE = 0xFFE2DAC2.toInt()
        const val PAPER = 0xFFB2AC94.toInt()
        const val LABEL = 0xFFF07AB8.toInt()
        const val INK = 0xFF070907.toInt()
        const val INK3 = 0xFF151914.toInt()
    }
}

/**
 * Complication: the current track (SHORT_TEXT: the title, cut short, with the mark; LONG_TEXT:
 * "Title · Artist"). Tap opens Now Playing. Updated by the playback service on every track or
 * play/pause change; "—" / "Not playing" when idle.
 */
class NowPlayingComplicationService : SuspendingComplicationDataSourceService() {
    private fun icon() = MonochromaticImage.Builder(Icon.createWithResource(this, R.drawable.ic_stat_obelisk)).build()

    private fun data(type: ComplicationType, np: NowPlaying?): ComplicationData? {
        val tap = WatchSurfaces.open(this)
        return when (type) {
            ComplicationType.SHORT_TEXT -> ShortTextComplicationData.Builder(
                PlainComplicationText.Builder(Surfaces.shortText(np)).build(),
                PlainComplicationText.Builder(Surfaces.spoken(np)).build(),
            ).setMonochromaticImage(icon()).setTapAction(tap).build()
            ComplicationType.LONG_TEXT -> LongTextComplicationData.Builder(
                PlainComplicationText.Builder(Surfaces.longText(np)).build(),
                PlainComplicationText.Builder(Surfaces.spoken(np)).build(),
            ).setTitle(PlainComplicationText.Builder(if (np?.playing == true) "Playing" else "Obelisk").build())
                .setMonochromaticImage(icon()).setTapAction(tap).build()
            else -> null
        }
    }

    override fun getPreviewData(type: ComplicationType): ComplicationData? =
        data(type, NowPlaying(itemId = "preview", title = "Comfortable Mystery", artist = "Kevin MacLeod", playing = true))

    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? = withContext(Dispatchers.IO) {
        WatchGraph.init(application)
        data(request.complicationType, WatchGraph.prefs.nowPlaying)
    }
}
