package dev.nullsect0r.obelisk.playback

import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.Node
import dev.nullsect0r.obelisk.data.OfflineEntry

/** LibraryItem / offline entry → Media3 MediaItem (metadata only; the service resolves the URI). */
object MediaItems {
    const val EXTRA_TYPE = "obelisk.type"

    fun playable(i: LibraryItem): MediaItem = MediaItem.Builder().setMediaId(i.id).setMediaMetadata(
        MediaMetadata.Builder()
            .setTitle(i.name)
            .setArtist(if (i.isAudio) i.artists.joinToString(", ") { it.name }.ifEmpty { i.artistLine } else i.seriesName)
            .setAlbumArtist(i.albumArtist)
            .setAlbumTitle(i.album)
            .setSubtitle(i.episodeLabel ?: i.album)
            .setTrackNumber(i.trackNumber ?: i.episodeNumber)
            .setDurationMs(i.runtimeSec?.let { it * 1000L })
            .setArtworkUri(ArtProvider.remote(i.image))
            .setIsPlayable(true).setIsBrowsable(false)
            .setMediaType(mediaType(i.type))
            .setExtras(Bundle().apply { putString(EXTRA_TYPE, i.type) })
            .build(),
    ).build()

    fun offline(e: OfflineEntry): MediaItem = MediaItem.Builder().setMediaId(e.itemId).setMediaMetadata(
        MediaMetadata.Builder()
            .setTitle(e.name)
            .setArtist(if (e.isAudio) e.artist else e.seriesName)
            .setAlbumTitle(e.album)
            .setSubtitle(e.groupName)
            .setDurationMs(e.durationSec?.let { it * 1000L })
            .setArtworkUri(if (e.art != null) ArtProvider.local(e.itemId) else null)
            .setIsPlayable(true).setIsBrowsable(false)
            .setMediaType(mediaType(e.type))
            .setExtras(Bundle().apply { putString(EXTRA_TYPE, e.type) })
            .build(),
    ).build()

    fun folder(id: String, title: String, subtitle: String? = null, art: android.net.Uri? = null, type: Int = MediaMetadata.MEDIA_TYPE_FOLDER_MIXED): MediaItem =
        MediaItem.Builder().setMediaId(id).setMediaMetadata(
            MediaMetadata.Builder().setTitle(title).setSubtitle(subtitle).setArtist(subtitle).setArtworkUri(art)
                .setIsBrowsable(true).setIsPlayable(false).setMediaType(type).build(),
        ).build()

    /** A library folder (artist/album/playlist) as a browse node, or a playable track. */
    fun browse(i: LibraryItem): MediaItem? = when (val n = Node.forItem(i)) {
        is Node.Playable -> playable(i)
        null -> null
        else -> folder(n.id, i.name, i.artistLine, ArtProvider.remote(i.image), when (i.type) {
            "artist" -> MediaMetadata.MEDIA_TYPE_ARTIST
            "album" -> MediaMetadata.MEDIA_TYPE_ALBUM
            "playlist" -> MediaMetadata.MEDIA_TYPE_PLAYLIST
            else -> MediaMetadata.MEDIA_TYPE_FOLDER_MIXED
        })
    }

    fun isVideo(type: String?) = type == "movie" || type == "episode" || type == "video"

    private fun mediaType(type: String) = when (type) {
        "track" -> MediaMetadata.MEDIA_TYPE_MUSIC
        "episode" -> MediaMetadata.MEDIA_TYPE_TV_SHOW
        "movie" -> MediaMetadata.MEDIA_TYPE_MOVIE
        else -> MediaMetadata.MEDIA_TYPE_VIDEO
    }
}
