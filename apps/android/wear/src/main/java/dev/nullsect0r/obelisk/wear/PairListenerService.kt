package dev.nullsect0r.obelisk.wear

import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import dev.nullsect0r.obelisk.core.WatchHandover

/**
 * The phone's Settings → Set up watch: a message on /obelisk/pair with the instance and a device
 * token made for this watch (its own device, revocable on the web, revoked with the phone). Only
 * the Obelisk phone app can send it: the Data Layer joins apps with the same id and signing key.
 */
class PairListenerService : WearableListenerService() {
    override fun onMessageReceived(event: MessageEvent) {
        if (event.path != WatchHandover.PATH_PAIR) return
        WatchGraph.init(application)
        if (accept(event.data)) Wearable.getMessageClient(this).sendMessage(event.sourceNodeId, WatchHandover.PATH_PAIRED, ByteArray(0))
    }

    companion object {
        /** Stores a valid hand-over payload as this watch's session. */
        fun accept(data: ByteArray): Boolean {
            val p = WatchHandover.parse(data) ?: return false
            WatchGraph.paired(Session(p.url, p.deviceId, p.token, via = "phone"))
            return true
        }
    }
}
