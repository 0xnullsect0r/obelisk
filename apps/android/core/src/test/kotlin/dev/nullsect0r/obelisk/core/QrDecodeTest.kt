package dev.nullsect0r.obelisk.core

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class QrDecodeTest {
    private fun frame(text: String, size: Int = 400): ByteArray {
        val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size)
        return ByteArray(size * size) { i -> if (m.get(i % size, i / size)) 0 else 0xFF.toByte() }
    }

    @Test fun decodesTheWebPairingQr() {
        val link = "obelisk://pair?url=https%3A%2F%2Fobelisk.nullsect0r.dev&code=K7QF-M2XA"
        val l = QrDecode.pairing(frame(link), 400, 400, 400)
        assertEquals(Pairing.Link("https://obelisk.nullsect0r.dev", "K7QF-M2XA"), l)
    }

    @Test fun ignoresOtherQrsAndBlankFrames() {
        assertNull(QrDecode.pairing(frame("https://example.com"), 400, 400, 400))
        assertNull(QrDecode.decode(ByteArray(400 * 400) { 0x7F }, 400, 400, 400))
    }
}
