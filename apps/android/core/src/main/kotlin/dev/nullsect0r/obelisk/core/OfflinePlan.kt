package dev.nullsect0r.obelisk.core

/**
 * "Download" on an album, season, series, playlist, episode, movie or track → the playable items to
 * fetch (the server makes one offline job per item: POST /offline/{itemId}).
 */
object OfflinePlan {
    val downloadable = setOf("album", "playlist", "season", "series", "episode", "movie", "track", "video")

    suspend fun expand(item: LibraryItem, children: suspend (String) -> List<LibraryItem>): List<LibraryItem> = when (item.type) {
        "track", "episode", "movie", "video" -> listOf(item)
        "album", "playlist", "season" -> children(item.id).filter { it.isPlayable }
        "series" -> children(item.id).filter { it.type == "season" }.flatMap { s -> children(s.id).filter { it.isPlayable } }
        else -> emptyList()
    }

    /** The group an item is filed under in the offline library (album / season / playlist / itself). */
    fun groupOf(item: LibraryItem, requested: LibraryItem): Pair<String, String> = when (requested.type) {
        "album", "playlist", "season" -> requested.id to groupName(requested)
        "series" -> (item.seasonId ?: requested.id) to listOfNotNull(item.seriesName, item.seasonNumber?.let { "Season $it" }).joinToString(" · ").ifEmpty { requested.name }
        else -> when (item.type) {
            "track" -> (item.albumId ?: item.id) to (item.album ?: item.name)
            "episode" -> (item.seasonId ?: item.id) to listOfNotNull(item.seriesName, item.seasonNumber?.let { "Season $it" }).joinToString(" · ").ifEmpty { item.name }
            else -> item.id to item.name
        }
    }

    private fun groupName(i: LibraryItem) = when (i.type) {
        "season" -> listOfNotNull(i.seriesName, i.name).joinToString(" · ")
        else -> i.name
    }

    /** True when [incoming] more bytes keep the offline store at or under [capBytes] (0 = no cap). */
    fun fits(usedBytes: Long, incoming: Long, capBytes: Long) = capBytes <= 0 || usedBytes + incoming <= capBytes
}
