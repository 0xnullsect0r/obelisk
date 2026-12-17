package dev.nullsect0r.obelisk.wear

import dev.nullsect0r.obelisk.core.Fmt
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.OfflinePlan
import kotlinx.serialization.Serializable

/*
 * The watch's logic without Android types (unit-tested on the JVM): downloads and the storage cap,
 * the audio output policy, recents, the queue, and the texts the tile and the complication show.
 */

/**
 * One downloaded (or downloading) track, filed under the album or playlist it was downloaded with.
 * [state]: queued → preparing (the server makes the offline copy) → downloading → done; or failed.
 */
@Serializable
data class DownloadEntry(
    val itemId: String,
    val groupId: String,
    val groupName: String,
    /** "album" or "playlist" (or "track" for a single track). */
    val groupType: String = "album",
    val groupArtist: String? = null,
    val name: String,
    val artist: String? = null,
    val album: String? = null,
    val albumId: String? = null,
    val sortIndex: Int = 0,
    val durationSec: Int? = null,
    val profile: String = "music-aac",
    val state: String = QUEUED,
    val jobId: Long? = null,
    val progress: Double = 0.0,
    val bytes: Long = 0,
    val totalBytes: Long? = null,
    val file: String? = null,
    val art: String? = null,
    /** Server artwork path ("/api/v1/library/images/…"), fetched into [art] with the file. */
    val artPath: String? = null,
    val error: String? = null,
    val addedAt: Long = 0,
) {
    val done get() = state == DONE && file != null
    val failed get() = state == FAILED
    val active get() = state == QUEUED || state == PREPARING || state == DOWNLOADING

    companion object {
        const val QUEUED = "queued"; const val PREPARING = "preparing"; const val DOWNLOADING = "downloading"
        const val DONE = "done"; const val FAILED = "failed"
    }
}

/** An album or playlist on the watch, as the Downloads list shows it. */
data class DownloadGroup(
    val id: String,
    val name: String,
    val type: String,
    val artist: String?,
    val tracks: List<DownloadEntry>,
) {
    val done get() = tracks.count { it.done }
    val failed get() = tracks.count { it.failed }
    val active get() = tracks.count { it.active }
    val bytes get() = tracks.sumOf { if (it.done) it.bytes else 0L }
    val complete get() = tracks.isNotEmpty() && done == tracks.size
    /** 0..1 over the whole group (a track in flight counts with its own progress). */
    val progress get() = if (tracks.isEmpty()) 0.0 else tracks.sumOf { if (it.done) 1.0 else if (it.state == DownloadEntry.DOWNLOADING) it.progress.coerceIn(0.0, 1.0) else 0.0 } / tracks.size
    val playable get() = tracks.filter { it.done }.sortedBy { it.sortIndex }
    val art get() = tracks.firstNotNullOfOrNull { it.art }
}

object Downloads {
    fun groups(entries: List<DownloadEntry>): List<DownloadGroup> = entries.groupBy { it.groupId }
        .map { (id, l) -> DownloadGroup(id, l.first().groupName, l.first().groupType, l.first().groupArtist, l.sortedBy { it.sortIndex }) }
        .sortedByDescending { g -> g.tracks.maxOf { it.addedAt } }

    fun usedBytes(entries: List<DownloadEntry>): Long = entries.sumOf { if (it.done) it.bytes else (it.bytes.coerceAtLeast(0)) }

    /** "12 tracks · 84.1 MB", "Downloading 3 of 12", "2 failed · 10 of 12". */
    fun status(g: DownloadGroup): String = when {
        g.active > 0 -> "Downloading ${g.done} of ${g.tracks.size}" + if (g.failed > 0) " · ${g.failed} failed" else ""
        g.failed > 0 -> "${g.failed} failed · ${g.done} of ${g.tracks.size}"
        else -> "${g.tracks.size} ${if (g.tracks.size == 1) "track" else "tracks"} · ${Fmt.bytes(g.bytes)}"
    }

    /** The storage cap (Settings) in bytes; 0 = no cap. */
    fun capBytes(capMb: Int): Long = capMb.coerceAtLeast(0).toLong() * 1_000_000L

    /** True when [incoming] more bytes keep the watch's downloads at or under the cap. */
    fun fits(used: Long, incoming: Long, capMb: Int) = OfflinePlan.fits(used, incoming, capBytes(capMb))

    /** A rough size before the server has made the copy: AAC/Opus at their bitrate, else 1 MB a minute of FLAC-ish. */
    fun estimateBytes(durationSec: Int?, profile: String): Long {
        val s = (durationSec ?: 240).coerceAtLeast(1).toLong()
        return when (profile) {
            "music-aac" -> s * 192_000 / 8
            "music-opus" -> s * 128_000 / 8
            else -> s * 900_000 / 8
        }
    }

    /**
     * New entries for "Download to watch" on [group] (an album or playlist) with its [tracks]. Tracks
     * already done (or in flight) in the same profile are kept as they are; failed ones are retried.
     */
    fun plan(group: LibraryItem, tracks: List<LibraryItem>, existing: List<DownloadEntry>, profile: String, now: Long): List<DownloadEntry> {
        val byId = existing.associateBy { it.itemId }
        return tracks.filter { it.isAudio }.mapIndexedNotNull { i, t ->
            val e = byId[t.id]
            if (e != null && !e.failed && e.profile == profile) return@mapIndexedNotNull null
            DownloadEntry(
                itemId = t.id, groupId = group.id, groupName = group.name, groupType = group.type,
                groupArtist = group.artistLine, name = t.name,
                artist = t.artists.joinToString(", ") { it.name }.ifEmpty { t.artistLine }, album = t.album, albumId = t.albumId,
                // A playlist keeps its own order; an album sorts by disc and track.
                sortIndex = if (group.type == "playlist") i else (t.discNumber ?: 0) * 1000 + (t.trackNumber ?: i),
                durationSec = t.runtimeSec, profile = profile, artPath = t.image ?: group.image, addedAt = now,
            )
        }
    }
}

/** Where the sound goes (PLAN §19): Bluetooth headphones first, the watch speaker only as the fallback. */
object OutputPolicy {
    enum class Decision {
        /** A headset (Bluetooth, BLE audio, wired, hearing aid) is connected: play; Android routes to it. */
        HEADSET,
        /** No headset, the watch has a speaker and the user allows it (Settings): play on the speaker. */
        SPEAKER,
        /** No headset and no speaker (or the speaker is off in Settings): open Wear's output switcher; play once a headset connects. */
        ASK,
    }

    fun decide(headset: Boolean, speaker: Boolean, speakerAllowed: Boolean): Decision = when {
        headset -> Decision.HEADSET
        speaker && speakerAllowed -> Decision.SPEAKER
        else -> Decision.ASK
    }
}

/** "Recent" on the watch: albums, playlists and downloads you played here, newest first. */
@Serializable
data class Recent(val id: String, val type: String, val name: String, val subtitle: String? = null, val image: String? = null, val at: Long = 0)

object Recents {
    const val MAX = 20
    fun push(list: List<Recent>, r: Recent): List<Recent> = (listOf(r) + list.filter { it.id != r.id }).take(MAX)
}

/** What the tile and the complication show (written by the playback service, read by both). */
@Serializable
data class NowPlaying(
    val itemId: String = "",
    val title: String = "",
    val artist: String? = null,
    val album: String? = null,
    val playing: Boolean = false,
    val hasNext: Boolean = false,
    val hasPrevious: Boolean = false,
    val updatedAt: Long = 0,
) {
    val active get() = itemId.isNotEmpty()
}

object Surfaces {
    /** The complication's short text: the title, cut to [max] characters with an ellipsis. */
    fun shortText(np: NowPlaying?, max: Int = 7): String {
        val t = np?.takeIf { it.active }?.title?.trim().orEmpty()
        if (t.isEmpty()) return "—"
        return if (t.length <= max) t else t.take(max - 1).trimEnd() + "…"
    }

    /** The long complication text: "Title · Artist", or "Not playing". */
    fun longText(np: NowPlaying?): String = np?.takeIf { it.active }?.let { listOfNotNull(it.title, it.artist?.takeIf { a -> a.isNotBlank() }).joinToString(" · ") } ?: "Not playing"

    /** The spoken description for the tile / complication (TalkBack). */
    fun spoken(np: NowPlaying?): String = np?.takeIf { it.active }?.let { (if (it.playing) "Playing " else "Paused: ") + longText(it) } ?: "Obelisk: not playing"
}

object Queue {
    /** Moves the item at [from] one step up (-1) or down (+1); returns the target index or null when it can't move. */
    fun moveTarget(from: Int, by: Int, size: Int): Int? {
        val to = from + by
        return if (from !in 0 until size || to !in 0 until size || by == 0) null else to
    }

    /** "3 / 12" under the title. */
    fun position(index: Int, count: Int) = if (count <= 0) "" else "${index + 1} / $count"
}

object Volume {
    /**
     * Crown → volume steps: rotary pixels accumulate until one step's worth ([pxPerStep]); returns
     * the steps to apply now and the remainder to keep.
     */
    fun steps(accumulated: Float, delta: Float, pxPerStep: Float = 48f): Pair<Int, Float> {
        val total = accumulated + delta
        val n = (total / pxPerStep).toInt()
        return n to (total - n * pxPerStep)
    }
}

/** Settings → Storage cap choices in MB (0 = no cap). */
val CAP_CHOICES = listOf(500, 1000, 2000, 4000, 8000, 0)

fun capLabel(mb: Int) = when {
    mb <= 0 -> "No cap"
    mb >= 1000 -> "${mb / 1000} GB"
    else -> "$mb MB"
}

fun nextCap(mb: Int): Int = CAP_CHOICES.indexOf(mb).let { i -> if (i < 0) CAP_CHOICES[0] else CAP_CHOICES[(i + 1) % CAP_CHOICES.size] }
