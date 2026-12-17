package dev.nullsect0r.obelisk.core

import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class WatchHandoverTest {
    private val tok = "obd_" + "A".repeat(43)

    @Test fun roundTrip() {
        val p = WatchHandover.parse(WatchHandover.encode("https://obelisk.example/", WatchToken(tok, "dev-1", "Pixel 9 watch")))
        assertNotNull(p)
        assertEquals("https://obelisk.example", p.url)
        assertEquals(tok, p.token)
        assertEquals("dev-1", p.deviceId)
        assertEquals("Pixel 9 watch", p.name)
    }

    @Test fun refusesBadPayloads() {
        fun raw(s: String) = WatchHandover.parse(s.encodeToByteArray())
        assertNull(raw("not json"))
        assertNull(raw("""{"v":1,"url":"http://obelisk.example","token":"$tok","deviceId":"d"}"""))   // not HTTPS
        assertNull(raw("""{"v":2,"url":"https://obelisk.example","token":"$tok","deviceId":"d"}"""))  // unknown version
        assertNull(raw("""{"v":1,"url":"https://obelisk.example","token":"short","deviceId":"d"}"""))
        assertNull(raw("""{"v":1,"url":"https://obelisk.example","token":"$tok","deviceId":""}"""))
        assertNull(raw("""{"v":1,"url":"https://u:p@obelisk.example","token":"$tok","deviceId":"d"}"""))
        assertNull(WatchHandover.parse(ByteArray(5000) { 'a'.code.toByte() }))
    }

    @Test fun setUpWatchAndClaimCalls() = runTest {
        val s = MockWebServer()
        s.enqueue(MockResponse().setResponseCode(201).setBody("""{"token":"$tok","deviceId":"w1","name":"Tab watch"}"""))
        s.enqueue(MockResponse().setResponseCode(201).setBody("""{"token":"$tok","deviceId":"d2"}"""))
        s.start()
        val api = ObeliskApi(s.url("/").toString(), { "obd_phone" }, OkHttpClient())
        assertEquals("Tab watch", api.setUpWatch().name)
        val r1 = s.takeRequest()
        assertEquals("POST", r1.method); assertEquals("/api/v1/devices/watch", r1.path); assertEquals("Bearer obd_phone", r1.getHeader("Authorization"))
        assertEquals("d2", api.claim("ABCD-2345", "Pixel Watch", "wear").deviceId)
        val r2 = s.takeRequest()
        assertEquals("/api/v1/devices/claim", r2.path)
        assertEquals("""{"code":"ABCD-2345","name":"Pixel Watch","platform":"wear"}""", r2.body.readUtf8())
        s.shutdown()
    }
}
