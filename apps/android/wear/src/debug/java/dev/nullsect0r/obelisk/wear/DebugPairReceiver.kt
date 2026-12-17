package dev.nullsect0r.obelisk.wear

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Base64

/**
 * Debug builds only (src/debug): feeds a Set up watch payload (base64 of the JSON the phone sends)
 * through the same code path as the Data Layer listener, for emulators without a paired phone:
 *   adb shell am broadcast -n dev.nullsect0r.obelisk/dev.nullsect0r.obelisk.wear.DebugPairReceiver --es payload <base64>
 */
class DebugPairReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val b64 = intent.getStringExtra("payload") ?: return
        WatchGraph.init(context.applicationContext as android.app.Application)
        resultData = if (PairListenerService.accept(Base64.decode(b64, Base64.DEFAULT))) "paired" else "rejected"
    }
}
