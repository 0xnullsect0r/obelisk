package dev.nullsect0r.obelisk.core

/**
 * Node ids of the media browse tree (MediaLibraryService; Android Auto shows it):
 *
 *     root ─┬─ recent      recently added albums      → album/{id} → tracks
 *           ├─ artists     artist/{id} → album/{id}   → tracks
 *           ├─ albums      album/{id}                 → tracks
 *           ├─ playlists   playlist/{id}              → tracks
 *           └─ downloads   offline/{groupId}          → downloaded tracks (play with no network)
 *
 * Playable leaves use the bare Jellyfin item id as their media id, so the player resolves the same
 * id the phone UI uses (local file when downloaded, else POST /playback/{id}/info).
 */
sealed class Node(val id: String) {
    data object Root : Node("root")
    data object Recent : Node("recent")
    data object Artists : Node("artists")
    data object Albums : Node("albums")
    data object Playlists : Node("playlists")
    data object Downloads : Node("downloads")
    data class Artist(val itemId: String) : Node("artist/$itemId")
    data class Album(val itemId: String) : Node("album/$itemId")
    data class Playlist(val itemId: String) : Node("playlist/$itemId")
    data class OfflineGroup(val groupId: String) : Node("offline/$groupId")
    data class Playable(val itemId: String) : Node(itemId)

    companion object {
        val top = listOf(Recent, Artists, Albums, Playlists, Downloads)
        fun title(n: Node) = when (n) {
            Recent -> "Recent"; Artists -> "Artists"; Albums -> "Albums"; Playlists -> "Playlists"; Downloads -> "Downloads"
            else -> ""
        }

        fun parse(id: String): Node? = when {
            id == "root" -> Root
            id == "recent" -> Recent
            id == "artists" -> Artists
            id == "albums" -> Albums
            id == "playlists" -> Playlists
            id == "downloads" -> Downloads
            id.startsWith("artist/") -> Artist(id.removePrefix("artist/"))
            id.startsWith("album/") -> Album(id.removePrefix("album/"))
            id.startsWith("playlist/") -> Playlist(id.removePrefix("playlist/"))
            id.startsWith("offline/") -> OfflineGroup(id.removePrefix("offline/"))
            ITEM_ID.matches(id) -> Playable(id)
            else -> null
        }

        /** The browse node for a library item (folders), or a playable leaf. */
        fun forItem(i: LibraryItem): Node? = when (i.type) {
            "artist" -> Artist(i.id)
            "album" -> Album(i.id)
            "playlist" -> Playlist(i.id)
            "track" -> Playable(i.id)
            else -> null
        }

        private val ITEM_ID = Regex("^[0-9a-fA-F-]{32,36}$")
    }
}
