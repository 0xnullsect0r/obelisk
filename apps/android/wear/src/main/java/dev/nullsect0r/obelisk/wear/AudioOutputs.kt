package dev.nullsect0r.obelisk.wear

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * The watch's audio outputs (PLAN §19): Bluetooth headphones first; the watch speaker only when no
 * headset is connected (and Settings → Watch speaker is on); otherwise Wear's output switcher.
 * The same rule Media3's "suppress playback on unsuitable output" and Horologist's audio output
 * repository follow, plus the speaker fallback ([OutputPolicy]).
 */
object AudioOutputs {
    data class State(val headset: String?, val speaker: Boolean) {
        val label get() = headset ?: if (speaker) "Watch speaker" else "No output"
    }

    private lateinit var am: AudioManager
    private lateinit var ctx: Context
    private val _state = MutableStateFlow(State(null, false))
    val state: StateFlow<State> = _state
    /** Called when a headset connects (the service resumes a play that was waiting for one). */
    @Volatile var onHeadsetConnected: (() -> Unit)? = null

    fun init(c: Context) {
        if (::am.isInitialized) return
        ctx = c.applicationContext
        am = ctx.getSystemService(AudioManager::class.java)
        refresh()
        am.registerAudioDeviceCallback(object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
                val had = _state.value.headset != null
                refresh()
                if (!had && _state.value.headset != null) onHeadsetConnected?.invoke()
            }
            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) { refresh() }
        }, Handler(Looper.getMainLooper()))
    }

    fun refresh() {
        val outs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        val headset = outs.firstOrNull { it.type in HEADSET_TYPES }
        val speaker = ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_AUDIO_OUTPUT) && outs.any { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
        _state.value = State(headset?.let { it.productName?.toString()?.takeIf { n -> n.isNotBlank() && n != android.os.Build.MODEL } ?: "Headphones" }, speaker)
    }

    fun decide(): OutputPolicy.Decision {
        refresh()
        val s = _state.value
        return OutputPolicy.decide(headset = s.headset != null, speaker = s.speaker, speakerAllowed = WatchGraph.prefs.useSpeaker)
    }

    /**
     * Wear's output switcher (Bluetooth devices for media), like Media3 and Horologist launch it:
     * the system media output panel when the watch has one, else Bluetooth settings filtered to
     * audio devices that close once one connects. False when neither exists (an emulator).
     */
    fun launchSwitcher(c: Context): Boolean {
        val pm = c.packageManager
        val panel = Intent("com.android.settings.panel.action.MEDIA_OUTPUT")
            .putExtra("com.android.settings.panel.extra.PACKAGE_NAME", c.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val sys = pm.queryIntentActivities(panel, 0).firstOrNull { (it.activityInfo.applicationInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0 }
        val intent = if (sys != null) panel.setClassName(sys.activityInfo.packageName, sys.activityInfo.name) else
            Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
                .putExtra("EXTRA_CONNECTION_ONLY", true)
                .putExtra("EXTRA_CLOSE_ON_CONNECT", true)
                .putExtra("android.bluetooth.devicepicker.extra.FILTER_TYPE", 1)
        return try {
            c.startActivity(intent); true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: SecurityException) {
            false
        }
    }

    private val HEADSET_TYPES = setOf(
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER,
        AudioDeviceInfo.TYPE_BLE_BROADCAST, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID,
    )
}
