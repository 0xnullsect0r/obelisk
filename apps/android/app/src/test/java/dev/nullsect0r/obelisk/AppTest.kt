package dev.nullsect0r.obelisk

import android.content.Context
import androidx.media3.common.MediaMetadata
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import dev.nullsect0r.obelisk.core.ObeliskApi
import dev.nullsect0r.obelisk.data.Db
import dev.nullsect0r.obelisk.data.OfflineEntry
import dev.nullsect0r.obelisk.data.PositionEntry
import dev.nullsect0r.obelisk.playback.LibraryTree
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

private const val ALBUM = "7e62836810fb6190717f1c8a3e977318"
private const val ARTIST = "aa2836810fb6190717f1c8a3e977318a"

/** The MediaLibraryService browse tree Android Auto shows (Recent, Artists, Albums, Playlists, Downloads). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LibraryTreeTest {
    private lateinit var server: MockWebServer

    @Before fun up() {
        server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when {
                request.path!!.startsWith("/api/v1/library/home") -> json("""{"latest":{"music":[{"id":"$ALBUM","type":"album","name":"Music from The Bridge","albumArtist":"Kevin MacLeod","image":"/api/v1/library/images/$ALBUM/Primary?tag=t"}]}}""")
                request.path!!.startsWith("/api/v1/library/items?type=artists") -> json("""{"items":[{"id":"$ARTIST","type":"artist","name":"Kevin MacLeod"}],"total":1}""")
                request.path!!.startsWith("/api/v1/library/items?type=albums") -> json("""{"items":[{"id":"$ALBUM","type":"album","name":"Music from The Bridge"}],"total":1}""")
                request.path!!.startsWith("/api/v1/library/items?type=playlists") -> json("""{"items":[],"total":0}""")
                request.path == "/api/v1/library/items/$ARTIST/children" -> json("""{"items":[{"id":"$ALBUM","type":"album","name":"Music from The Bridge"}]}""")
                request.path == "/api/v1/library/items/$ALBUM/children" -> json("""{"items":[
                    {"id":"2cb245d083dacd3063d794374ecca2b5","type":"track","name":"Earth Prelude","trackNumber":1,"runtimeSec":229,"artists":[{"id":"$ARTIST","name":"Kevin MacLeod"}]},
                    {"id":"ef11cda402ca75bdd8bd0c074160ce7b","type":"track","name":"Wizardtorium","trackNumber":2,"runtimeSec":208}]}""")
                else -> MockResponse().setResponseCode(404)
            }
        }
        server.start()
        val api = ObeliskApi(server.url("/").toString(), { "t" }, OkHttpClient())
        LibraryTree.library = { api }
        LibraryTree.offline = {
            listOf(
                OfflineEntry("2cb245d083dacd3063d794374ecca2b5", ALBUM, "Music from The Bridge", "track", "Earth Prelude", artist = "Kevin MacLeod", sortIndex = 1, state = OfflineEntry.DONE, file = "/x.ogg"),
                OfflineEntry("8130a1f15d088c51ebc61c4c9ecbd9f7", "s2", "The Life Of Riley · Season 2", "episode", "Riley's Surprise Package", state = OfflineEntry.DONE, file = "/x.mp4"),
            )
        }
    }

    @After fun down() { server.shutdown() }

    private fun json(s: String) = MockResponse().setHeader("Content-Type", "application/json").setBody(s)

    @Test fun rootHasTheFiveMusicFolders() = runBlocking {
        val root = LibraryTree.children("root")
        assertEquals(listOf("Recent", "Artists", "Albums", "Playlists", "Downloads"), root.map { it.mediaMetadata.title.toString() })
        assertTrue(root.all { it.mediaMetadata.isBrowsable == true && it.mediaMetadata.isPlayable == false })
    }

    @Test fun artistToAlbumToPlayableTracks() = runBlocking {
        val artists = LibraryTree.children("artists")
        assertEquals("artist/$ARTIST", artists.single().mediaId)
        val albums = LibraryTree.children(artists.single().mediaId)
        assertEquals("album/$ALBUM", albums.single().mediaId)
        assertEquals(MediaMetadata.MEDIA_TYPE_ALBUM, albums.single().mediaMetadata.mediaType)
        val tracks = LibraryTree.children(albums.single().mediaId)
        assertEquals(listOf("Earth Prelude", "Wizardtorium"), tracks.map { it.mediaMetadata.title.toString() })
        assertTrue(tracks.all { it.mediaMetadata.isPlayable == true })
        assertEquals("2cb245d083dacd3063d794374ecca2b5", tracks.first().mediaId)
        assertEquals("Kevin MacLeod", tracks.first().mediaMetadata.artist.toString())
    }

    @Test fun recentShowsNewAlbumsWithContentArtwork() = runBlocking {
        val recent = LibraryTree.children("recent")
        assertEquals("Music from The Bridge", recent.single().mediaMetadata.title.toString())
        assertEquals("content", recent.single().mediaMetadata.artworkUri?.scheme)
    }

    @Test fun downloadsListsOnlyOfflineMusicAndWorksWithoutTheServer() = runBlocking {
        server.shutdown()
        val groups = LibraryTree.children("downloads")
        assertEquals(listOf("offline/$ALBUM"), groups.map { it.mediaId })
        val tracks = LibraryTree.children(groups.single().mediaId)
        assertEquals(listOf("Earth Prelude"), tracks.map { it.mediaMetadata.title.toString() })
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class DbTest {
    private lateinit var db: Db

    @Before fun up() { db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), Db::class.java).allowMainThreadQueries().build() }
    @After fun down() { db.close() }

    @Test fun pendingPositionsAreMarkedSentOnlyUpToTheSyncedTime() = runBlocking {
        val p = db.positions()
        p.put(PositionEntry("a", 844.0, 100, pending = true))
        assertEquals(1, p.pending().size)
        p.markSent("a", 99) // an older sync must not clear a newer offline position
        assertEquals(1, p.pending().size)
        p.markSent("a", 100)
        assertTrue(p.pending().isEmpty())
        assertFalse(p.get("a")!!.pending)
    }

    @Test fun usedBytesCountsOnlyFinishedFiles() = runBlocking {
        val o = db.offline()
        o.put(OfflineEntry("a", "g", "G", "track", "A", state = OfflineEntry.DONE, bytes = 100, file = "/a"))
        o.put(OfflineEntry("b", "g", "G", "track", "B", state = OfflineEntry.DOWNLOADING, bytes = 50))
        assertEquals(100L, o.usedBytes())
        assertEquals(listOf("a"), o.done().map { it.itemId })
    }
}
