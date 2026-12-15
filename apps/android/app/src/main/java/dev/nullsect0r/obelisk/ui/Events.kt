package dev.nullsect0r.obelisk.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.core.SseEvent
import dev.nullsect0r.obelisk.core.SseParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import java.util.concurrent.TimeUnit

/**
 * Live updates from SSE /api/v1/events while a screen is open (Downloads, Discs). Reconnects after
 * the server's `retry:` (or 5 s) until the collector goes away.
 */
fun events(): Flow<SseEvent> = callbackFlow {
    val client = Graph.http.newBuilder().readTimeout(0, TimeUnit.SECONDS).build()
    var open: okhttp3.Call? = null
    val job = launch(Dispatchers.IO) {
        while (isActive) {
            var retry = 5000L
            val api = Graph.api ?: break
            val call = client.newCall(api.eventsRequest()).also { open = it }
            try {
                runInterruptible {
                    call.execute().use { r ->
                        if (r.isSuccessful) SseParser().readAll(r.body!!.charStream().buffered()) { e ->
                            e.retryMs?.let { retry = it }
                            trySend(e)
                        }
                    }
                }
            } catch (_: Exception) {
                call.cancel()
            }
            delay(retry)
        }
    }
    awaitClose { open?.cancel(); job.cancel() }
}.flowOn(Dispatchers.IO)

/** Calls [onEvent] for the named events while this composable is on screen. */
@Composable
fun OnServerEvents(vararg names: String, onEvent: (SseEvent) -> Unit) {
    LaunchedEffect(Unit) {
        events().collect { if (names.isEmpty() || it.event in names) onEvent(it) }
    }
}
