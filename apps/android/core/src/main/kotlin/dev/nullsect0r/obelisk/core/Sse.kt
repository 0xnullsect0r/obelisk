package dev.nullsect0r.obelisk.core

import java.io.BufferedReader

/** One server-sent event from /api/v1/events. */
data class SseEvent(val event: String, val data: String, val retryMs: Long? = null)

/**
 * A minimal text/event-stream parser (WHATWG): `event:`, `data:` (joined with \n), `retry:`,
 * comments (`:`) ignored, a blank line dispatches. Events with no data are dropped except
 * `unavailable` (the gateway's "worker down" signal).
 */
class SseParser {
    private var event = ""
    private val data = StringBuilder()
    private var retry: Long? = null
    private var hasData = false

    /** Feed one line (without its terminator); returns an event when the line completed one. */
    fun line(line: String): SseEvent? {
        if (line.isEmpty()) {
            val name = event.ifEmpty { "message" }
            val out = if (hasData || name == "unavailable") SseEvent(name, data.toString(), retry) else null
            event = ""; data.setLength(0); hasData = false; retry = null
            return out
        }
        if (line.startsWith(":")) return null
        val i = line.indexOf(':')
        val field = if (i < 0) line else line.substring(0, i)
        var value = if (i < 0) "" else line.substring(i + 1)
        if (value.startsWith(" ")) value = value.substring(1)
        when (field) {
            "event" -> event = value
            "data" -> { if (hasData) data.append('\n'); data.append(value); hasData = true }
            "retry" -> retry = value.toLongOrNull()
        }
        return null
    }

    /** Reads until EOF, calling [onEvent] for each event. */
    fun readAll(reader: BufferedReader, onEvent: (SseEvent) -> Unit) {
        while (true) {
            val l = reader.readLine() ?: break
            line(l)?.let(onEvent)
        }
    }
}
