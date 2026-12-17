package dev.nullsect0r.obelisk.wear

import android.app.Notification
import android.content.Context
import android.content.pm.ServiceInfo
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import dev.nullsect0r.obelisk.core.ApiException
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.PositionSync
import dev.nullsect0r.obelisk.core.UnauthorizedException
import kotlinx.coroutines.delay
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit

/**
 * "Download to watch" (PLAN §19): an album or playlist becomes one entry per track; each runs as a
 * unique WorkManager job ("dl-<itemId>"): POST /offline/{itemId} with the watch's profile (AAC 192k
 * by default) → poll the server job → fetch the file (Range-resumable) into the app's storage.
 * Wi-Fi-only, charging-only and the storage cap come from the watch's Settings.
 */
object DownloadQueue {
    private val store get() = WatchGraph.downloads

    fun entry(id: String) = store.items.value.firstOrNull { it.itemId == id }
    fun put(e: DownloadEntry) { store.update { l -> l.filter { it.itemId != e.itemId } + e } }
    /** Replaces an existing entry only (a worker never brings back a removed download). */
    fun patch(e: DownloadEntry) { store.update { l -> l.map { if (it.itemId == e.itemId) e else it } } }

    /** A finished local file for [itemId], or null. */
    fun localFile(itemId: String): File? = entry(itemId)?.takeIf { it.done }?.file?.let(::File)?.takeIf { it.exists() }

    /** Records [group] (album or playlist) and queues its tracks not yet on the watch; returns how many were queued. */
    suspend fun download(ctx: Context, group: LibraryItem): Int {
        val api = WatchGraph.requireApi()
        val tracks = api.children(group.id).items.filter { it.isAudio }
        val now = System.currentTimeMillis()
        WatchGraph.collections.update { l -> l.filter { it.id != group.id } + Downloads.collection(group, tracks, now) }
        val plan = Downloads.plan(group, tracks, store.items.value, WatchGraph.prefs.profile, now)
        for (e in plan) {
            entry(e.itemId)?.let { removeFiles(it) }
            put(e)
            enqueue(ctx, e.itemId)
        }
        return plan.size
    }

    fun enqueue(ctx: Context, itemId: String) {
        val p = WatchGraph.prefs
        val req = OneTimeWorkRequestBuilder<DownloadWorker>()
            .setInputData(workDataOf("itemId" to itemId))
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(if (p.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
                    .setRequiresCharging(p.chargingOnly)
                    .setRequiresStorageNotLow(true)
                    .build(),
            )
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 20, TimeUnit.SECONDS)
            .addTag(TAG).addTag(WatchGraph.TAG_NEEDS_TOKEN)
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork("dl-$itemId", ExistingWorkPolicy.REPLACE, req)
    }

    fun retry(ctx: Context, groupId: String) {
        val ids = WatchGraph.collections.items.value.firstOrNull { it.id == groupId }?.trackIds?.toSet()
        store.items.value.filter { (if (ids != null) it.itemId in ids else it.groupId == groupId) && it.failed }.forEach { patch(it.copy(state = DownloadEntry.QUEUED, error = null, jobId = null)); enqueue(ctx, it.itemId) }
    }

    /** Removes an album or playlist; tracks no other downloaded collection holds are deleted. */
    fun removeGroup(ctx: Context, groupId: String) {
        val ids = Downloads.toDelete(groupId, WatchGraph.collections.items.value, store.items.value)
        WatchGraph.collections.update { l -> l.filter { it.id != groupId } }
        val wm = WorkManager.getInstance(ctx)
        store.items.value.filter { it.itemId in ids }.forEach { wm.cancelUniqueWork("dl-${it.itemId}"); removeFiles(it) }
        store.update { l -> l.filter { it.itemId !in ids } }
    }

    /** Re-queue unfinished downloads (after pairing again, or a Settings change). */
    fun requeueUnfinished(ctx: Context) {
        store.items.value.filter { it.active }.forEach { enqueue(ctx, it.itemId) }
    }

    private fun removeFiles(e: DownloadEntry) {
        e.file?.let { File(it).delete() }
        File(WatchGraph.downloadDir, "${e.itemId}.part").delete()
        e.art?.let { a -> File(a).takeIf { f -> f.name.startsWith(e.itemId) }?.delete() }
    }

    const val TAG = "download"
}

class DownloadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun getForegroundInfo(): ForegroundInfo = foreground("Downloading music")

    private fun foreground(text: String, progress: Int = -1): ForegroundInfo {
        val n: Notification = NotificationCompat.Builder(applicationContext, WearApp.CH_DOWNLOADS)
            .setSmallIcon(R.drawable.ic_stat_obelisk).setContentTitle("Obelisk").setContentText(text)
            .setOngoing(true).setSilent(true).setProgress(100, progress.coerceAtLeast(0), progress < 0).build()
        return ForegroundInfo(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    }

    override suspend fun doWork(): Result {
        val id = inputData.getString("itemId") ?: return Result.failure()
        var e = DownloadQueue.entry(id) ?: return Result.success()
        if (e.done) return Result.success()
        val api = WatchGraph.api ?: return Result.failure()
        val prefs = WatchGraph.prefs
        runCatching { setForeground(foreground(e.name)) }
        return try {
            // Refuse early when even the estimate won't fit under the cap.
            val used = Downloads.usedBytes(WatchGraph.downloads.items.value.filter { it.itemId != id })
            if (!Downloads.fits(used, Downloads.estimateBytes(e.durationSec, e.profile), prefs.capMb)) {
                DownloadQueue.patch(e.copy(state = DownloadEntry.FAILED, error = "Over the storage cap (Settings)"))
                return Result.failure()
            }
            // 1. The server-side copy (original or a transcode), shared across devices and retries.
            if (e.jobId == null) {
                val job = api.queueOffline(id, e.profile)
                e = e.copy(jobId = job, state = DownloadEntry.PREPARING, error = null).also(DownloadQueue::patch)
            }
            var jobSize: Long? = null
            while (true) {
                val j = api.offlineJob(e.jobId!!)
                if (j.ready) { jobSize = j.sizeBytes; break }
                if (j.failed) {
                    DownloadQueue.patch(e.copy(jobId = null, state = DownloadEntry.FAILED, error = "Server job ${j.status}"))
                    return Result.failure()
                }
                e = e.copy(state = DownloadEntry.PREPARING, progress = j.progress ?: 0.0).also(DownloadQueue::patch)
                if (isStopped) return Result.retry()
                delay(2500)
            }
            // 2. The file, resuming a partial download with Range.
            val dir = WatchGraph.downloadDir
            val part = File(dir, "$id.part")
            var have = if (part.exists()) part.length() else 0L
            e = e.copy(state = DownloadEntry.DOWNLOADING).also(DownloadQueue::patch)
            WatchGraph.http.newCall(api.offlineFileRequest(e.jobId!!, have)).execute().use { r ->
                if (r.code == 416) { have = 0; part.delete() }
                if (!r.isSuccessful) throw ApiException(r.code, "file HTTP ${r.code}")
                if (r.code == 200) have = 0
                val len = r.body!!.contentLength()
                val total = if (len >= 0) have + len else jobSize
                if (total != null && !Downloads.fits(used, total, prefs.capMb)) {
                    DownloadQueue.patch(e.copy(state = DownloadEntry.FAILED, error = "Over the storage cap (Settings)"))
                    return Result.failure()
                }
                val ext = Regex("filename=\"?[^\"]*\\.([A-Za-z0-9]{2,5})\"?").find(r.header("content-disposition").orEmpty())?.groupValues?.get(1) ?: "m4a"
                RandomAccessFile(part, "rw").use { out ->
                    out.setLength(have); out.seek(have)
                    val buf = ByteArray(64 * 1024)
                    val input = r.body!!.byteStream()
                    var done = have; var last = 0L
                    while (true) {
                        if (isStopped) return Result.retry()
                        val n = input.read(buf); if (n < 0) break
                        out.write(buf, 0, n); done += n
                        val now = System.currentTimeMillis()
                        if (now - last > 800) {
                            last = now
                            val p = total?.let { done.toDouble() / it } ?: 0.0
                            DownloadQueue.patch(e.copy(state = DownloadEntry.DOWNLOADING, bytes = done, totalBytes = total, progress = p))
                            runCatching { setForeground(foreground(e.name, (p * 100).toInt())) }
                        }
                    }
                }
                val file = File(dir, "$id.$ext")
                file.delete(); part.renameTo(file)
                // 3. Artwork for the Downloads list and Now Playing, best effort.
                val art = e.artPath?.let { fetchArt(api.imageUrl(it, 300)!!, File(dir, "$id.art")) }
                DownloadQueue.patch(e.copy(state = DownloadEntry.DONE, file = file.absolutePath, bytes = file.length(), totalBytes = file.length(), progress = 1.0, art = art, error = null))
            }
            Result.success()
        } catch (x: UnauthorizedException) {
            Result.failure()
        } catch (x: ApiException) {
            if (x.status == 429 || x.status >= 500) { DownloadQueue.patch(e.copy(error = x.message)); Result.retry() }
            else { DownloadQueue.patch(e.copy(state = DownloadEntry.FAILED, error = x.message)); Result.failure() }
        } catch (x: IOException) {
            DownloadQueue.patch(e.copy(error = "Waiting for network"))
            Result.retry()
        }
    }

    private fun fetchArt(url: String, to: File): String? = runCatching {
        WatchGraph.http.newCall(okhttp3.Request.Builder().url(url).build()).execute().use { r ->
            if (!r.isSuccessful) return null
            to.outputStream().use { r.body!!.byteStream().copyTo(it) }
            to.absolutePath
        }
    }.getOrNull()

    companion object { const val NOTIF_ID = 4201 }
}

/** Positions recorded offline (or whose report failed) → the server, as soon as there is a network. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val api = WatchGraph.api ?: return Result.success()
        val store = WatchGraph.positions
        val pending = store.items.value.filter { it.pending }.map { PositionSync.Pending(it.itemId, it.positionSec, it.updatedAt) }
        if (pending.isEmpty()) return Result.success()
        return try {
            val sent = PositionSync.flush(pending) { api.progress(it) }
            val newest = sent.groupBy { it.itemId }.mapValues { (_, l) -> l.maxOf { it.updatedAt } }
            store.update { l -> l.map { p -> if (newest[p.itemId]?.let { it >= p.updatedAt } == true) p.copy(pending = false) else p } }
            if (sent.size < pending.size) Result.retry() else Result.success()
        } catch (_: UnauthorizedException) {
            Result.failure()
        } catch (_: IOException) {
            Result.retry()
        }
    }

    companion object {
        fun schedule(context: Context) {
            val req = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .addTag(WatchGraph.TAG_NEEDS_TOKEN)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("sync-positions", ExistingWorkPolicy.REPLACE, req)
        }

        /** Remember a position locally; [sent] = the server already has it. Keeps the newest 200. */
        fun record(itemId: String, positionSec: Double, sent: Boolean) {
            val now = System.currentTimeMillis()
            WatchGraph.positions.update { l -> (l.filter { it.itemId != itemId } + Position(itemId, positionSec, now, pending = !sent)).sortedByDescending { it.updatedAt }.take(200) }
            if (!sent) schedule(WatchGraph.app)
        }
    }
}
