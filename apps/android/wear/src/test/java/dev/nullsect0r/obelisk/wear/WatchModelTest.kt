package dev.nullsect0r.obelisk.wear

import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.Ref
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WatchModelTest {
    private val album = LibraryItem(id = "a1", type = "album", name = "The Slip", albumArtist = "Nine Inch Nails", image = "/img/a1")
    private fun track(id: String, n: Int, disc: Int? = null, sec: Int = 200) =
        LibraryItem(id = id, type = "track", name = "T$n", trackNumber = n, discNumber = disc, runtimeSec = sec, albumId = "a1", album = "The Slip", artists = listOf(Ref("x", "Nine Inch Nails")))

    @Test fun planQueuesNewTracksAndKeepsDoneOnes() {
        val tracks = listOf(track("t1", 1), track("t2", 2), track("t3", 1, disc = 2))
        val existing = listOf(
            DownloadEntry(itemId = "t1", groupId = "a1", groupName = "The Slip", name = "T1", state = DownloadEntry.DONE, file = "/f", profile = "music-aac"),
            DownloadEntry(itemId = "t2", groupId = "a1", groupName = "The Slip", name = "T2", state = DownloadEntry.FAILED, profile = "music-aac"),
        )
        val plan = Downloads.plan(album, tracks + LibraryItem(id = "v", type = "movie"), existing, "music-aac", 5)
        assertEquals(listOf("t2", "t3"), plan.map { it.itemId })            // done kept, failed retried, non-audio skipped
        assertEquals(2001, plan.first { it.itemId == "t3" }.sortIndex)        // disc 2, track 1 sorts after disc 1
        assertEquals("Nine Inch Nails", plan[0].artist)
        assertEquals("/img/a1", plan[0].artPath)
        // A different quality re-downloads everything.
        assertEquals(3, Downloads.plan(album, tracks, existing, "music-opus", 5).size)
    }

    @Test fun playlistsKeepTheirOrder() {
        val pl = LibraryItem(id = "p1", type = "playlist", name = "Mix")
        val plan = Downloads.plan(pl, listOf(track("t9", 9), track("t1", 1)), emptyList(), "music-aac", 0)
        assertEquals(listOf(0, 1), plan.map { it.sortIndex })
        assertEquals("playlist", plan[0].groupType)
    }

    @Test fun groupsAndStatus() {
        val e = listOf(
            DownloadEntry(itemId = "1", groupId = "g", groupName = "G", name = "a", sortIndex = 2, state = DownloadEntry.DONE, file = "/x", bytes = 2_000_000, addedAt = 1),
            DownloadEntry(itemId = "2", groupId = "g", groupName = "G", name = "b", sortIndex = 1, state = DownloadEntry.DOWNLOADING, progress = 0.5, bytes = 500, addedAt = 1),
            DownloadEntry(itemId = "3", groupId = "h", groupName = "H", name = "c", state = DownloadEntry.FAILED, addedAt = 9),
        )
        val gs = Downloads.groups(emptyList(), e)                             // loose entries: by the group they came with
        val g = gs.first { it.id == "g" }
        assertEquals(listOf("2", "1"), g.tracks.map { it.itemId })            // track order
        assertEquals(0.75, g.progress, 1e-9)
        assertEquals("Downloading 1 of 2", Downloads.status(g))
        assertEquals("1 failed · 0 of 1", Downloads.status(gs.first { it.id == "h" }))
        assertEquals(listOf("1"), g.playable.map { it.itemId })
        assertEquals(2_000_500, Downloads.usedBytes(e))
        val doneG = DownloadGroup("x", "X", "album", null, listOf(e[0]))
        assertTrue(doneG.complete)
        assertEquals("1 track · 2.0 MB", Downloads.status(doneG))
    }

    @Test fun storageCap() {
        assertTrue(Downloads.fits(0, 10, 0))                                   // no cap
        assertTrue(Downloads.fits(400_000_000, 100_000_000, 500))
        assertFalse(Downloads.fits(400_000_001, 100_000_000, 500))
        assertEquals(4_800_000, Downloads.estimateBytes(200, "music-aac"))     // 192 kbit/s × 200 s
        assertEquals(1000, nextCap(500)); assertEquals(500, nextCap(0)); assertEquals(500, nextCap(12345))
        assertEquals("2 GB", capLabel(2000)); assertEquals("500 MB", capLabel(500)); assertEquals("No cap", capLabel(0))
    }

    @Test fun outputPolicy() {
        assertEquals(OutputPolicy.Decision.HEADSET, OutputPolicy.decide(headset = true, speaker = true, speakerAllowed = true))
        assertEquals(OutputPolicy.Decision.HEADSET, OutputPolicy.decide(headset = true, speaker = false, speakerAllowed = false))
        assertEquals(OutputPolicy.Decision.SPEAKER, OutputPolicy.decide(headset = false, speaker = true, speakerAllowed = true))
        assertEquals(OutputPolicy.Decision.ASK, OutputPolicy.decide(headset = false, speaker = true, speakerAllowed = false))
        assertEquals(OutputPolicy.Decision.ASK, OutputPolicy.decide(headset = false, speaker = false, speakerAllowed = true))
    }

    @Test fun recentsDedupeAndCap() {
        var l = emptyList<Recent>()
        for (i in 0 until 25) l = Recents.push(l, Recent("id$i", "album", "A$i"))
        assertEquals(Recents.MAX, l.size)
        assertEquals("id24", l.first().id)
        l = Recents.push(l, Recent("id10", "album", "again"))
        assertEquals("again", l.first().name)
        assertEquals(1, l.count { it.id == "id10" })
    }

    @Test fun surfaceTexts() {
        val np = NowPlaying(itemId = "1", title = "Comfortable Mystery", artist = "Kevin MacLeod", playing = true)
        assertEquals("Comfor…", Surfaces.shortText(np))
        assertEquals("Short", Surfaces.shortText(np.copy(title = "Short")))
        assertEquals("—", Surfaces.shortText(null))
        assertEquals("Comfortable Mystery · Kevin MacLeod", Surfaces.longText(np))
        assertEquals("Not playing", Surfaces.longText(NowPlaying()))
        assertEquals("Playing Comfortable Mystery · Kevin MacLeod", Surfaces.spoken(np))
        assertEquals("Paused: Comfortable Mystery", Surfaces.spoken(np.copy(playing = false, artist = " ")))
    }

    @Test fun queueAndVolume() {
        assertEquals(0, Queue.moveTarget(1, -1, 3)); assertNull(Queue.moveTarget(0, -1, 3)); assertNull(Queue.moveTarget(2, 1, 3)); assertNull(Queue.moveTarget(5, 1, 3))
        assertEquals("3 / 12", Queue.position(2, 12)); assertEquals("", Queue.position(0, 0))
        assertEquals(0 to 30f, Volume.steps(0f, 30f))
        assertEquals(1 to 0f, Volume.steps(30f, 30f))
        assertEquals(-1 to 0f, Volume.steps(0f, -100f))                      // one step per event, however fast
        assertEquals(1 to 0f, Volume.steps(0f, 5000f))
    }

    @Test fun aTrackSharedByAnAlbumAndAPlaylistIsStoredOnceAndKeptWhileHeld() {
        val tracks = listOf(track("t1", 1), track("t2", 2))
        val albumC = Downloads.collection(album, tracks, now = 1)
        val pl = LibraryItem(id = "p1", type = "playlist", name = "Mix")
        val plTracks = listOf(track("t9", 9), track("t2", 2))
        val plC = Downloads.collection(pl, plTracks, now = 2)
        val entries = Downloads.plan(album, tracks, emptyList(), "music-aac", 1).map { it.copy(state = DownloadEntry.DONE, file = "/f/" + it.itemId, bytes = 10) }
        // The playlist only needs t9: t2 is already there.
        val more = Downloads.plan(pl, plTracks, entries, "music-aac", 2)
        assertEquals(listOf("t9"), more.map { it.itemId })
        val all = entries + more.map { it.copy(state = DownloadEntry.DONE, file = "/f/t9", bytes = 10) }
        val groups = Downloads.groups(listOf(albumC, plC), all)
        assertEquals(listOf("p1", "a1"), groups.map { it.id })                // newest first
        assertEquals(listOf("t9", "t2"), groups[0].playable.map { it.itemId }) // the playlist's own order, shared track included
        assertTrue(groups[0].complete)
        // Removing the album keeps t2 (the playlist holds it) and deletes t1.
        assertEquals(setOf("t1"), Downloads.toDelete("a1", listOf(albumC, plC), all))
        assertEquals(setOf("t9"), Downloads.toDelete("p1", listOf(albumC, plC), all))
        assertEquals(setOf("t2", "t9"), Downloads.toDelete("p1", listOf(plC), all))
        // A group without a record only takes its own entries, never another album's.
        val loose = DownloadEntry(itemId = "x", groupId = "old", groupName = "Old", name = "x", state = DownloadEntry.DONE, file = "/x")
        assertEquals(setOf("x"), Downloads.toDelete("old", listOf(plC), all + loose))
    }
}
