package dev.nullsect0r.obelisk.core

import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import java.io.BufferedReader
import java.io.IOException
import java.io.StringReader
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PairingTest {
    @Test fun parsesTheWebQrLink() {
        val l = Pairing.parseLink("obelisk://pair?url=https%3A%2F%2Fobelisk.nullsect0r.dev&code=K7QF-M2XA")!!
        assertEquals("https://obelisk.nullsect0r.dev", l.url)
        assertEquals("K7QF-M2XA", l.code)
    }

    @Test fun rejectsOtherLinksAndPlainHttp() {
        assertNull(Pairing.parseLink("https://obelisk.nullsect0r.dev/pair?code=K7QFM2XA"))
        assertNull(Pairing.parseLink("obelisk://pair?url=http%3A%2F%2Fevil.example&code=K7QF-M2XA"))
        assertNull(Pairing.parseLink("obelisk://pair?url=https%3A%2F%2Fa.example"))
        assertNull(Pairing.parseLink("lapboard://pair?url=https%3A%2F%2Fa.example&code=K7QF-M2XA"))
    }

    @Test fun normalizesInstanceUrls() {
        assertEquals("https://obelisk.example", Pairing.normalizeUrl(" obelisk.example/ "))
        assertEquals("https://obelisk.example", Pairing.normalizeUrl("https://Obelisk.Example/api/v1/"))
        assertEquals("https://h.example:8443/media", Pairing.normalizeUrl("https://h.example:8443/media/"))
        assertNull(Pairing.normalizeUrl("http://obelisk.example"))
        assertNull(Pairing.normalizeUrl("https://user:pw@obelisk.example"))
        assertNull(Pairing.normalizeUrl(""))
    }

    @Test fun normalizesTypedCodes() {
        assertEquals("K7QF-M2XA", Pairing.normalizeCode("k7qf m2xa"))
        assertEquals("K7QF-M2XA", Pairing.normalizeCode("K7QF-M2XA"))
        assertTrue(Pairing.isPlausibleCode("K7QF-M2XA"))
        assertTrue(!Pairing.isPlausibleCode("K7"))
    }
}

class ApiTest {
    private lateinit var server: MockWebServer
    private var unauthorized = 0
    private var token: String? = "tok123"

    @BeforeEach fun up() { server = MockWebServer(); server.start() }
    @AfterEach fun down() { server.shutdown() }

    private fun api() = ObeliskApi(server.url("/").toString(), { token }, OkHttpClient()) { unauthorized++ }

    @Test fun sendsBearerAndDecodesItems() = runTest {
        server.enqueue(MockResponse().setBody("""{"items":[{"id":"7e62836810fb6190717f1c8a3e977318","type":"album","name":"Music from The Bridge","albumArtist":"Kevin MacLeod","childCount":6,"extra":1}],"total":1}"""))
        val page = api().items("albums")
        val req = server.takeRequest()
        assertEquals("Bearer tok123", req.getHeader("Authorization"))
        assertEquals("/api/v1/library/items?type=albums&sort=name&start=0&limit=100", req.path)
        assertEquals("Music from The Bridge", page.items.single().name)
        assertEquals("Kevin MacLeod", page.items.single().artistLine)
    }

    @Test fun claimIsAPostWithJson() = runTest {
        server.enqueue(MockResponse().setResponseCode(201).setBody("""{"token":"t","deviceId":"d"}"""))
        val c: Claim = api().post("/devices/claim", mapOf("code" to "K7QF-M2XA", "name" to "Pixel", "platform" to "android"))
        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertTrue(req.body.readUtf8().contains("\"code\":\"K7QF-M2XA\""))
        assertEquals("t", c.token)
    }

    @Test fun unauthorizedTriggersUnpairOnce() = runTest {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":"unauthorized"}"""))
        assertFailsWith<UnauthorizedException> { api().home() }
        assertEquals(1, unauthorized)
    }

    @Test fun errorsCarryTheServerMessage() = runTest {
        server.enqueue(MockResponse().setResponseCode(409).setBody("""{"error":"Jellyfin can't play this here (NoCompatibleStream)."}"""))
        val e = assertFailsWith<ApiException> { api().playbackInfo("8130a1f15d088c51ebc61c4c9ecbd9f7", PlaybackRequest(AndroidCaps.caps(true, false))) }
        assertEquals(409, e.status)
        assertTrue(e.message!!.contains("NoCompatibleStream"))
        assertEquals(0, unauthorized)
    }

    @Test fun playbackInfoSendsCapsAndDecodes() = runTest {
        server.enqueue(MockResponse().setBody("""{"itemId":"8130a1f15d088c51ebc61c4c9ecbd9f7","playSessionId":"p","mediaSourceId":"m","mode":"direct","url":"/api/v1/stream/Videos/8130a1f15d088c51ebc61c4c9ecbd9f7/stream.mp4?static=true","hls":false,"startSec":300,"subtitles":[]}"""))
        val a = api()
        val info = a.playbackInfo("8130a1f15d088c51ebc61c4c9ecbd9f7", PlaybackRequest(AndroidCaps.caps(hevc = false, av1 = false)))
        val body = server.takeRequest().body.readUtf8()
        assertTrue(body.contains("\"video\":[\"h264\",\"vp9\"]"), body)
        assertTrue(body.contains("\"containers\":["))
        assertEquals(300.0, info.startSec)
        assertEquals(server.url("/").toString().trimEnd('/') + "/api/v1/stream/Videos/8130a1f15d088c51ebc61c4c9ecbd9f7/stream.mp4?static=true", a.url(info.url))
    }

    @Test fun offlineQueueAndJob() = runTest {
        server.enqueue(MockResponse().setResponseCode(202).setBody("""{"jobId":42}"""))
        server.enqueue(MockResponse().setBody("""{"status":"done","progress":1,"sizeBytes":1234,"ready":true,"file":"/api/v1/offline/jobs/42/file"}"""))
        val a = api()
        assertEquals(42, a.queueOffline("2cb245d083dacd3063d794374ecca2b5", "music-opus"))
        assertEquals("""{"profile":"music-opus"}""", server.takeRequest().body.readUtf8())
        val j = a.offlineJob(42)
        assertTrue(j.ready); assertEquals(1234, j.sizeBytes)
        assertEquals("bytes=100-", a.offlineFileRequest(42, 100).header("Range"))
    }

    @Test fun progressIs204() = runTest {
        server.enqueue(MockResponse().setResponseCode(204))
        api().progress(ProgressReport("stopped", "8130a1f15d088c51ebc61c4c9ecbd9f7", 412.0))
        assertTrue(server.takeRequest().body.readUtf8().contains("\"positionSec\":412.0"))
    }

    @Test fun imageUrlAppendsWidth() {
        val a = api()
        assertTrue(a.imageUrl("/api/v1/library/images/x/Primary?tag=t", 300)!!.endsWith("/api/v1/library/images/x/Primary?tag=t&w=300"))
        assertNull(a.imageUrl(null, 300))
    }

    @Test fun noTokenNoHeader() = runTest {
        token = null
        server.enqueue(MockResponse().setBody("""{"ok":true,"version":"0.1.0"}"""))
        api().health()
        assertNull(server.takeRequest().getHeader("Authorization"))
    }
}

class SseTest {
    @Test fun parsesEventsDataAndRetry() {
        val text = ": hi\nevent: downloads\ndata: {\"items\":[]}\n\nretry: 10000\nevent: unavailable\ndata: {}\n\nevent: discs\ndata: a\ndata: b\n\n"
        val out = mutableListOf<SseEvent>()
        SseParser().readAll(BufferedReader(StringReader(text))) { out += it }
        assertEquals(listOf("downloads", "unavailable", "discs"), out.map { it.event })
        assertEquals(10000, out[1].retryMs)
        assertEquals("a\nb", out[2].data)
    }

    @Test fun defaultsToMessage() {
        val p = SseParser()
        p.line("data:x")
        assertEquals(SseEvent("message", "x"), p.line(""))
        assertNull(p.line(""))
    }
}

class PositionSyncTest {
    private val a = "8130a1f15d088c51ebc61c4c9ecbd9f7"
    private val b = "2cb245d083dacd3063d794374ecca2b5"

    @Test fun keepsOnlyTheNewestPerItem() {
        val l = PositionSync.latestPerItem(listOf(PositionSync.Pending(a, 10.0, 1), PositionSync.Pending(a, 620.0, 5), PositionSync.Pending(b, 30.0, 3)))
        assertEquals(listOf(b to 30.0, a to 620.0), l.map { it.itemId to it.positionSec })
    }

    @Test fun replaysStartThenStopped() = runTest {
        val sent = mutableListOf<ProgressReport>()
        val pend = listOf(PositionSync.Pending(a, 10.0, 1), PositionSync.Pending(a, 620.0, 5))
        val done = PositionSync.flush(pend) { sent += it }
        assertEquals(listOf("start", "stopped"), sent.map { it.event })
        assertEquals(620.0, sent.last().positionSec)
        assertEquals(2, done.size)
    }

    @Test fun stopsWhenStillOffline() = runTest {
        val pend = listOf(PositionSync.Pending(a, 1.0, 1), PositionSync.Pending(b, 2.0, 2))
        val done = PositionSync.flush(pend) { throw IOException("offline") }
        assertTrue(done.isEmpty())
    }

    @Test fun dropsItemsTheServerRejects() = runTest {
        val pend = listOf(PositionSync.Pending(a, 1.0, 1), PositionSync.Pending(b, 2.0, 2))
        val done = PositionSync.flush(pend) { if (it.itemId == a) throw ApiException(404, "gone") }
        assertEquals(setOf(a, b), done.map { it.itemId }.toSet())
    }

    @Test fun unauthorizedPropagates() = runTest {
        assertFailsWith<UnauthorizedException> { PositionSync.flush(listOf(PositionSync.Pending(a, 1.0, 1))) { throw UnauthorizedException() } }
    }
}

class BrowseAndPlanTest {
    private fun item(id: String, type: String, vararg extra: Pair<String, Any?>) = LibraryItem(
        id = id, type = type, name = "n$id",
        seasonId = extra.toMap()["seasonId"] as String?, seriesName = extra.toMap()["seriesName"] as String?,
        seasonNumber = extra.toMap()["seasonNumber"] as Int?, albumId = extra.toMap()["albumId"] as String?, album = extra.toMap()["album"] as String?,
    )

    @Test fun nodeIdsRoundTrip() {
        val id = "7e62836810fb6190717f1c8a3e977318"
        for (n in listOf(Node.Root, Node.Recent, Node.Artists, Node.Albums, Node.Playlists, Node.Downloads, Node.Artist(id), Node.Album(id), Node.Playlist(id), Node.OfflineGroup(id), Node.Playable(id))) {
            assertEquals(n, Node.parse(n.id))
        }
        assertNull(Node.parse("nope"))
        assertEquals(listOf("Recent", "Artists", "Albums", "Playlists", "Downloads"), Node.top.map(Node::title))
    }

    @Test fun expandsAlbumsSeasonsAndSeries() = runTest {
        val tree = mapOf(
            "al" to listOf(item("t1", "track"), item("t2", "track")),
            "se" to listOf(item("s1", "season"), item("s2", "season")),
            "s1" to listOf(item("e1", "episode")),
            "s2" to listOf(item("e2", "episode"), item("e3", "episode")),
        )
        val kids: suspend (String) -> List<LibraryItem> = { tree[it].orEmpty() }
        assertEquals(listOf("t1", "t2"), OfflinePlan.expand(item("al", "album"), kids).map { it.id })
        assertEquals(listOf("e1", "e2", "e3"), OfflinePlan.expand(item("se", "series"), kids).map { it.id })
        assertEquals(listOf("e9"), OfflinePlan.expand(item("e9", "episode"), kids).map { it.id })
        assertTrue(OfflinePlan.expand(item("ar", "artist"), kids).isEmpty())
    }

    @Test fun groupsUnderTheRequestedFolder() {
        val ep = item("e1", "episode", "seasonId" to "s2", "seriesName" to "The Life Of Riley", "seasonNumber" to 2)
        assertEquals("s2" to "The Life Of Riley · Season 2", OfflinePlan.groupOf(ep, ep))
        val tr = item("t1", "track", "albumId" to "al", "album" to "Music from The Bridge")
        assertEquals("al" to "Music from The Bridge", OfflinePlan.groupOf(tr, tr))
        assertEquals("pl" to "npl", OfflinePlan.groupOf(tr, item("pl", "playlist")))
    }

    @Test fun storageCap() {
        assertTrue(OfflinePlan.fits(0, 10, 0))
        assertTrue(OfflinePlan.fits(5, 5, 10))
        assertTrue(!OfflinePlan.fits(6, 5, 10))
    }

    @Test fun profilesByKind() {
        assertEquals(listOf("original", "music-opus", "music-aac"), OfflineProfile.forKind(audio = true).map { it.id })
        assertEquals(listOf("original", "1080p", "720p"), OfflineProfile.forKind(audio = false).map { it.id })
        assertEquals("01:05", Fmt.duration(65).padStart(5, '0'))
        assertEquals("1:02:03", Fmt.duration(3723))
        assertEquals("1.2 GB", Fmt.bytes(1_234_000_000))
    }
}
