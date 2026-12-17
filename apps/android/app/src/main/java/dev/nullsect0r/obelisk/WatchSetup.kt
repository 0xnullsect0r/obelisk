package dev.nullsect0r.obelisk

import android.content.Context
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.Wearable
import dev.nullsect0r.obelisk.core.ApiException
import dev.nullsect0r.obelisk.core.WatchHandover
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Settings → Set up watch (PLAN §19, docs/wear.md). The phone asks the instance for a device token
 * for its watch (POST /devices/watch: "<phone> watch", its own revocable device, replacing this
 * phone's previous watch) and sends it with the instance URL to the Obelisk watch app over the
 * Wearable Data Layer. Device tokens can't make pairing codes; this endpoint is the only thing a
 * phone may mint, and a watch can't.
 */
object WatchSetup {
    sealed class Outcome {
        data class Done(val watches: List<String>, val confirmed: Boolean, val deviceName: String) : Outcome()
        data class Failed(val message: String) : Outcome()
    }

    /** Play services with the Wearable API (absent on phones without Google services). */
    fun available(ctx: Context) = runCatching { GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(ctx) == ConnectionResult.SUCCESS }.getOrDefault(false)

    suspend fun setUp(ctx: Context): Outcome {
        val s = Graph.session.value ?: return Outcome.Failed("This phone isn't paired.")
        if (!available(ctx)) return Outcome.Failed("This phone has no Google Play services, so it can't talk to a watch. Use Pair with a code on the watch.")
        // Watches with the Obelisk watch app (it declares the capability), else any connected watch.
        val withApp = runCatching {
            Wearable.getCapabilityClient(ctx).getCapability(WatchHandover.CAPABILITY, CapabilityClient.FILTER_REACHABLE).await().nodes.toList()
        }.getOrElse {
            // 17 (API_NOT_CONNECTED): no Wear OS companion app / no watch ever paired with this phone.
            return Outcome.Failed(
                if ((it as? com.google.android.gms.common.api.ApiException)?.statusCode == 17)
                    "This phone has no watch set up. Pair your watch in its Wear OS app (Pixel Watch, Galaxy Wearable…) first, or use Pair with a code on the watch."
                else "Couldn't reach the Wear OS service: ${it.message}",
            )
        }
        if (withApp.isEmpty()) {
            val any = runCatching { Wearable.getNodeClient(ctx).connectedNodes.await() }.getOrDefault(emptyList())
            return Outcome.Failed(
                if (any.isEmpty()) "No watch is connected to this phone. Keep it nearby and connected in its Wear OS app, then try again."
                else "Install Obelisk on ${any.first().displayName} (Play Store on the watch), open it once, then try again.",
            )
        }
        val watch = try {
            Graph.requireApi().setUpWatch()
        } catch (e: ApiException) {
            return Outcome.Failed(if (e.status == 404) "Your Obelisk server is too old for watch setup. Update it, or use Pair with a code on the watch." else e.message ?: "Server error")
        } catch (e: java.io.IOException) {
            return Outcome.Failed("Can't reach your server: ${e.message}")
        }
        val payload = WatchHandover.encode(s.url, watch)
        val client = Wearable.getMessageClient(ctx)
        val acked = CompletableDeferred<String>()
        val listener = MessageClient.OnMessageReceivedListener { ev -> if (ev.path == WatchHandover.PATH_PAIRED) acked.complete(ev.sourceNodeId) }
        client.addListener(listener)
        try {
            val sent = withApp.mapNotNull { n -> runCatching { client.sendMessage(n.id, WatchHandover.PATH_PAIR, payload).await(); n.displayName }.getOrNull() }
            if (sent.isEmpty()) return Outcome.Failed("The watch didn't take the message. Open Obelisk on the watch and try again.")
            val ok = withTimeoutOrNull(10_000) { acked.await() } != null
            return Outcome.Done(sent, ok, watch.name)
        } finally {
            client.removeListener(listener)
        }
    }
}
