package dev.nullsect0r.obelisk.wear

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.network.okhttp.OkHttpNetworkFetcherFactory

class WearApp : Application(), SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        WatchGraph.init(this)
        // A new process has no player (a killed process never ran PlaybackService.onDestroy): the
        // tile and complication must not show a track as playing.
        if (WatchGraph.prefs.nowPlaying != null) { WatchGraph.prefs.nowPlaying = null; WatchSurfaces.update(this) }
        AudioOutputs.init(this)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_PLAYBACK, "Playback", NotificationManager.IMPORTANCE_LOW))
        nm.createNotificationChannel(NotificationChannel(CH_DOWNLOADS, "Downloads to the watch", NotificationManager.IMPORTANCE_LOW))
        if (WatchGraph.session.value != null) SyncWorker.schedule(this)
    }

    override fun newImageLoader(context: Context): ImageLoader = ImageLoader.Builder(context)
        .components { add(OkHttpNetworkFetcherFactory(callFactory = { WatchGraph.http })) }
        .diskCache { DiskCache.Builder().directory(context.cacheDir.resolve("images")).maxSizeBytes(30L shl 20).build() }
        .build()

    companion object {
        const val CH_PLAYBACK = "playback"
        const val CH_DOWNLOADS = "downloads"
    }
}
