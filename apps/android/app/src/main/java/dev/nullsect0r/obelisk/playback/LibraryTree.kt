package dev.nullsect0r.obelisk.playback

import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.Node
import dev.nullsect0r.obelisk.core.ObeliskApi
import dev.nullsect0r.obelisk.data.OfflineEntry

/**
 * The browse tree behind MediaLibraryService (Android Auto, other media browsers): see core's [Node].
 * Library nodes come from /api/v1; Downloads comes from the local DB and works with no network.
 */
object LibraryTree {
    /** Seams for tests: where library pages and offline entries come from. */
    var library: () -> ObeliskApi? = { Graph.api }
    var offline: suspend () -> List<OfflineEntry> = { Graph.db.offline().done() }

    suspend fun children(parentId: String): List<MediaItem> {
        val api by lazy { library() }
        fun lib(items: List<LibraryItem>) = items.mapNotNull(MediaItems::browse)
        return when (val n = Node.parse(parentId)) {
            Node.Root -> Node.top.map { MediaItems.folder(it.id, Node.title(it), type = if (it == Node.Downloads) MediaMetadata.MEDIA_TYPE_FOLDER_MIXED else MediaMetadata.MEDIA_TYPE_FOLDER_MIXED) }
            Node.Recent -> lib(api?.home()?.latest?.music.orEmpty())
            Node.Artists -> lib(api?.items("artists", limit = 200)?.items.orEmpty())
            Node.Albums -> lib(api?.items("albums", limit = 200)?.items.orEmpty())
            Node.Playlists -> lib(api?.items("playlists", limit = 200)?.items.orEmpty())
            is Node.Artist, is Node.Album, is Node.Playlist -> lib(api?.children(parentId.substringAfter('/'))?.items.orEmpty())
            Node.Downloads -> offline().filter { it.isAudio }.groupBy { it.groupId }.map { (g, l) ->
                MediaItems.folder(Node.OfflineGroup(g).id, l.first().groupName, l.first().artist, l.firstOrNull { it.art != null }?.let { ArtProvider.local(it.itemId) }, MediaMetadata.MEDIA_TYPE_ALBUM)
            }
            is Node.OfflineGroup -> offline().filter { it.groupId == n.groupId && it.isAudio }.sortedBy { it.sortIndex }.map(MediaItems::offline)
            else -> emptyList()
        }
    }
}
