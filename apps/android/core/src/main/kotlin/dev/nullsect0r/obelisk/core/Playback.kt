package dev.nullsect0r.obelisk.core

/** What ExoPlayer on Android decodes, sent as `caps` to POST /playback/{id}/info. */
object AndroidCaps {
    /** HEVC/AV1 decoding depends on the phone; [hevc]/[av1] come from MediaCodecList at run time. */
    fun caps(hevc: Boolean, av1: Boolean) = Caps(
        video = listOfNotNull("h264", "hevc".takeIf { hevc }, "vp9", "av1".takeIf { av1 }),
        audio = listOf("aac", "mp3", "opus", "flac", "vorbis", "alac", "ac3", "eac3"),
        containers = listOf("mp4", "m4a", "m4v", "mkv", "webm", "mp3", "flac", "ogg", "ts", "mov"),
    )
}

/** Offline download qualities (POST /offline/{itemId} `profile`). */
enum class OfflineProfile(val id: String, val label: String, val audio: Boolean, val video: Boolean) {
    ORIGINAL("original", "Original file", true, true),
    P1080("1080p", "1080p (H.264/AAC)", false, true),
    P720("720p", "720p (H.264/AAC)", false, true),
    OPUS("music-opus", "Opus 128k", true, false),
    AAC("music-aac", "AAC 192k", true, false);

    companion object {
        fun forKind(audio: Boolean) = entries.filter { if (audio) it.audio else it.video }
        fun of(id: String) = entries.firstOrNull { it.id == id } ?: ORIGINAL
    }
}

/**
 * Positions recorded while offline (or when a report failed) wait in the local DB and are sent once
 * the network is back. Only the newest per item matters; each is replayed as start + stopped so
 * Jellyfin stores it as the resume point.
 */
object PositionSync {
    data class Pending(val itemId: String, val positionSec: Double, val updatedAt: Long)

    fun latestPerItem(pending: List<Pending>): List<Pending> =
        pending.groupBy { it.itemId }.map { (_, v) -> v.maxBy { it.updatedAt } }.sortedBy { it.updatedAt }

    fun reports(p: Pending): List<ProgressReport> = listOf(
        ProgressReport(event = "start", itemId = p.itemId, positionSec = p.positionSec, paused = true, mode = "direct"),
        ProgressReport(event = "stopped", itemId = p.itemId, positionSec = p.positionSec, mode = "direct"),
    )

    /**
     * Sends every pending item; returns the ones that were delivered (to delete). Stops at the first
     * network error (still offline); a 4xx for one item (e.g. deleted on the server) drops just it.
     * A 401 propagates (unpaired).
     */
    suspend fun flush(pending: List<Pending>, send: suspend (ProgressReport) -> Unit): List<Pending> {
        val done = mutableListOf<Pending>()
        for (p in latestPerItem(pending)) {
            try {
                for (r in reports(p)) send(r)
                done += p
            } catch (e: UnauthorizedException) {
                throw e
            } catch (e: ApiException) {
                if (e.status in 400..499) done += p else break
            } catch (e: java.io.IOException) {
                break
            }
        }
        val sentIds = done.map { it.itemId }.toSet()
        // Older duplicates of a delivered item are delivered too.
        return pending.filter { it.itemId in sentIds && done.any { d -> d.itemId == it.itemId && it.updatedAt <= d.updatedAt } }
    }
}

object Fmt {
    fun duration(sec: Int?): String {
        if (sec == null || sec <= 0) return ""
        val h = sec / 3600; val m = (sec % 3600) / 60; val s = sec % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
    }

    fun bytes(n: Long?): String {
        if (n == null || n < 0) return ""
        val u = listOf("B", "KB", "MB", "GB", "TB")
        var v = n.toDouble(); var i = 0
        while (v >= 1000 && i < u.lastIndex) { v /= 1000; i++ }
        return if (i == 0) "$n B" else "%.1f %s".format(v, u[i])
    }

    fun percent(p: Double?) = if (p == null) "" else "${(p * 100).toInt()}%"
}
