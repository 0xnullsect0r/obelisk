package dev.nullsect0r.obelisk.offline

import android.app.Notification
import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.ObeliskApp
import dev.nullsect0r.obelisk.R
import dev.nullsect0r.obelisk.core.ApiException
import dev.nullsect0r.obelisk.core.LibraryItem
import dev.nullsect0r.obelisk.core.OfflinePlan
import dev.nullsect0r.obelisk.core.UnauthorizedException
import dev.nullsect0r.obelisk.data.Db
import dev.nullsect0r.obelisk.data.OfflineEntry
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile

/**
 * Offline copies (PLAN §6, §12.2): "Download" on an item queues one entry per playable child; each
 * runs as a unique WorkManager job ("dl-<itemId>"): POST /offline/{itemId} → poll the job → fetch
 * the file (Range-resumable) into app storage. Wi-Fi-only and the storage cap come from Prefs.
 */
class OfflineRepo(private val context: Context, private val db: Db) {
    val dir: File get() = File(context.filesDir, "offline").apply { mkdirs() }
    fun all(): Flow<List<OfflineEntry>> = db.offline().all()
    fun watch(id: String) = db.offline().watch(id)
    suspend fun get(id: String) = db.offline().get(id)

    /** A finished local file for [itemId], or null. */
    suspend fun localFile(itemId: String): File? = db.offline().get(itemId)?.takeIf { it.done }?.file?.let(::File)?.takeIf { it.exists() }

    /** Expands [item] (album, season, series, playlist or a single item) and queues every child. */
    suspend fun download(item: LibraryItem, profile: String): Int {
        val api = Graph.requireApi()
        val items = OfflinePlan.expand(item) { api.children(it).items }
        for (i in items) {
            val (gid, gname) = OfflinePlan.groupOf(i, item)
            val existing = db.offline().get(i.id)
            if (existing != null && existing.state != OfflineEntry.FAILED && existing.profile == profile) {
                if (existing.state == OfflineEntry.PAUSED) resume(i.id)
                continue
            }
            existing?.let { removeFiles(it) }
            db.offline().put(
                OfflineEntry(
                    itemId = i.id, groupId = gid, groupName = gname, type = i.type, name = i.name,
                    artist = i.artistLine, album = i.album, seriesName = i.seriesName,
                    sortIndex = (i.discNumber ?: 0) * 1000 + (i.trackNumber ?: i.episodeNumber ?: 0),
                    durationSec = i.runtimeSec, profile = profile,
                    artPath = (if (i.type == "episode" || i.type == "movie") i.image else null) ?: i.image ?: item.image,
                ),
            )
            enqueue(i.id)
        }
        return items.size
    }

    fun enqueue(itemId: String) {
        val net = if (Graph.prefs.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED
        val req = OneTimeWorkRequestBuilder<DownloadWorker>()
            .setInputData(workDataOf("itemId" to itemId))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(net).setRequiresStorageNotLow(true).build())
            .addTag(TAG).addTag(Graph.TAG_NEEDS_TOKEN)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("dl-$itemId", ExistingWorkPolicy.REPLACE, req)
    }

    suspend fun pause(itemId: String) {
        WorkManager.getInstance(context).cancelUniqueWork("dl-$itemId")
        db.offline().get(itemId)?.takeIf { !it.done }?.let { db.offline().put(it.copy(state = OfflineEntry.PAUSED)) }
    }

    suspend fun resume(itemId: String) {
        db.offline().get(itemId)?.takeIf { !it.done }?.let { db.offline().put(it.copy(state = OfflineEntry.QUEUED, error = null)); enqueue(itemId) }
    }

    suspend fun remove(itemId: String) {
        WorkManager.getInstance(context).cancelUniqueWork("dl-$itemId")
        db.offline().get(itemId)?.let { removeFiles(it) }
        db.offline().delete(itemId)
    }

    suspend fun removeGroup(groupId: String) { db.offline().group(groupId).forEach { remove(it.itemId) } }

    /** Re-queue unfinished downloads (after pairing again, or a Wi-Fi-only change). */
    suspend fun requeueUnfinished() {
        db.offline().list().filter { it.state == OfflineEntry.QUEUED || it.state == OfflineEntry.PREPARING || it.state == OfflineEntry.DOWNLOADING }.forEach { enqueue(it.itemId) }
    }

    private fun removeFiles(e: OfflineEntry) {
        e.file?.let { File(it).delete() }
        File(dir, "${e.itemId}.part").delete()
        e.art?.let { a -> File(a).takeIf { f -> f.name.startsWith(e.itemId) }?.delete() }
    }

    companion object { const val TAG = "offline" }
}

class DownloadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    private val dao = Graph.db.offline()

    override suspend fun getForegroundInfo(): ForegroundInfo = foreground("Downloading for offline")

    private fun foreground(text: String, progress: Int = -1): ForegroundInfo {
        val n: Notification = NotificationCompat.Builder(applicationContext, ObeliskApp.CH_DOWNLOADS)
            .setSmallIcon(R.drawable.ic_stat_obelisk).setContentTitle("Obelisk").setContentText(text)
            .setOngoing(true).setSilent(true).setProgress(100, progress.coerceAtLeast(0), progress < 0).build()
        return if (Build.VERSION.SDK_INT >= 29) ForegroundInfo(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else ForegroundInfo(NOTIF_ID, n)
    }

    override suspend fun doWork(): Result {
        val id = inputData.getString("itemId") ?: return Result.failure()
        var e = dao.get(id) ?: return Result.success()
        if (e.done) return Result.success()
        val api = Graph.api ?: return Result.failure()
        runCatching { setForeground(foreground(e.name)) }
        return try {
            // 1. The server-side job (original file or a transcode), shared across phones and retries.
            if (e.jobId == null) {
                val job = api.queueOffline(id, e.profile)
                e = e.copy(jobId = job, state = OfflineEntry.PREPARING, error = null).also { dao.put(it) }
            }
            var jobSize: Long? = null
            while (true) {
                val j = api.offlineJob(e.jobId!!)
                if (j.ready) { jobSize = j.sizeBytes; break }
                if (j.failed) {
                    // Expired (cache pruned) or failed: ask again once from scratch.
                    dao.put(e.copy(jobId = null, state = OfflineEntry.FAILED, error = "Server job ${j.status}"))
                    return Result.failure()
                }
                dao.put(e.copy(state = OfflineEntry.PREPARING, progress = j.progress ?: 0.0))
                delay(2500)
            }
            // 2. The file, resuming a partial download with Range.
            val part = File(Graph.offline.dir, "$id.part")
            var have = if (part.exists()) part.length() else 0L
            e = e.copy(state = OfflineEntry.DOWNLOADING).also { dao.put(it) }
            val res = Graph.http.newCall(api.offlineFileRequest(e.jobId!!, have)).execute()
            res.use { r ->
                if (r.code == 416) { have = 0; part.delete() }
                if (!r.isSuccessful) throw ApiException(r.code, "file HTTP ${r.code}")
                if (r.code == 200) { have = 0 }
                val len = r.body!!.contentLength()
                // The gateway may stream without Content-Length; the job knows the size.
                val total = if (len >= 0) have + len else jobSize
                val cap = Graph.prefs.storageCapGb.toLong() * 1_000_000_000L
                if (total != null && !OfflinePlan.fits(dao.usedBytes(), total, cap)) {
                    dao.put(e.copy(state = OfflineEntry.FAILED, error = "Over the offline storage cap"))
                    return Result.failure()
                }
                val ext = Regex("filename=\"?[^\"]*\\.([A-Za-z0-9]{2,5})\"?").find(r.header("content-disposition").orEmpty())?.groupValues?.get(1) ?: "bin"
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
                        if (now - last > 700) {
                            last = now
                            val p = total?.let { done.toDouble() / it } ?: 0.0
                            dao.put(e.copy(state = OfflineEntry.DOWNLOADING, bytes = done, totalBytes = total, progress = p))
                            setProgress(workDataOf("p" to p))
                            runCatching { setForeground(foreground(e.name, (p * 100).toInt())) }
                        }
                    }
                }
                val file = File(Graph.offline.dir, "$id.$ext")
                file.delete(); part.renameTo(file)
                // 3. Artwork for the offline library and the lock screen, best effort.
                val art = e.artPath?.let { fetchArt(api.imageUrl(it, 600)!!, File(Graph.offline.dir, "$id.art")) }
                dao.put(e.copy(state = OfflineEntry.DONE, file = file.absolutePath, bytes = file.length(), totalBytes = file.length(), progress = 1.0, art = art, error = null))
            }
            Result.success()
        } catch (x: UnauthorizedException) {
            Result.failure()
        } catch (x: ApiException) {
            if (x.status == 429 || x.status >= 500) { dao.put(e.copy(error = x.message)); Result.retry() }
            else { dao.put(e.copy(state = OfflineEntry.FAILED, error = x.message)); Result.failure() }
        } catch (x: IOException) {
            dao.put(e.copy(error = "Waiting for network"))
            Result.retry()
        }
    }

    private fun fetchArt(url: String, to: File): String? = runCatching {
        Graph.http.newCall(okhttp3.Request.Builder().url(url).build()).execute().use { r ->
            if (!r.isSuccessful) return null
            to.outputStream().use { r.body!!.byteStream().copyTo(it) }
            to.absolutePath
        }
    }.getOrNull()

    companion object { const val NOTIF_ID = 4101 }
}
