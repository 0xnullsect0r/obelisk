package dev.nullsect0r.obelisk.offline

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import dev.nullsect0r.obelisk.Graph
import dev.nullsect0r.obelisk.MainActivity
import dev.nullsect0r.obelisk.ObeliskApp
import dev.nullsect0r.obelisk.R
import dev.nullsect0r.obelisk.core.PositionSync
import dev.nullsect0r.obelisk.core.UnauthorizedException
import dev.nullsect0r.obelisk.data.PositionEntry
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Positions recorded offline (or whose report failed) → the server, as soon as there is a network. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val api = Graph.api ?: return Result.success()
        val dao = Graph.db.positions()
        val pending = dao.pending().map { PositionSync.Pending(it.itemId, it.positionSec, it.updatedAt) }
        if (pending.isEmpty()) return Result.success()
        return try {
            val sent = PositionSync.flush(pending) { api.progress(it) }
            sent.groupBy { it.itemId }.forEach { (id, l) -> dao.markSent(id, l.maxOf { it.updatedAt }) }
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
                .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .addTag(Graph.TAG_NEEDS_TOKEN)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("sync-positions", ExistingWorkPolicy.REPLACE, req)
        }

        /** Remember a position locally; [sent] = the server already has it. */
        suspend fun record(itemId: String, positionSec: Double, sent: Boolean) {
            Graph.db.positions().put(PositionEntry(itemId, positionSec, System.currentTimeMillis(), pending = !sent))
            if (!sent) schedule(Graph.app)
        }
    }
}

/**
 * Optional (Settings → This phone → Notifications): every 15 minutes, look at the disc rip history and
 * the arrs' import history and post "Rip done" / "Imported" notifications for new entries. No FCM:
 * nothing leaves the owner's server.
 */
class ServerNotifyWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val api = Graph.api ?: return Result.success()
        val prefs = Graph.prefs
        return try {
            val rips = api.discHistory().items.filter { it.finishedAt != null }
            val lastRip = prefs.lastDiscRipId
            if (lastRip >= 0) rips.filter { it.id > lastRip }.forEach { r ->
                notify(1000 + r.id.toInt(), if (r.status == "done" || r.status == "success") "Rip done" else "Rip ${r.status}", r.title ?: r.label ?: "Disc")
            }
            rips.maxOfOrNull { it.id }?.let { prefs.lastDiscRipId = it }
            val imports = api.downloadHistory().items.filter { it.event.contains("import", true) && !it.failed }
            val lastImp = prefs.lastImportId
            if (lastImp >= 0) imports.filter { it.id > lastImp }.take(5).forEach { h -> notify(5000 + (h.id % 1000).toInt(), "Imported", h.title) }
            imports.maxOfOrNull { it.id }?.let { prefs.lastImportId = it }
            Result.success()
        } catch (_: Exception) {
            Result.success()
        }
    }

    private fun notify(id: Int, title: String, text: String) {
        val ctx = applicationContext
        val pi = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, ObeliskApp.CH_SERVER).setSmallIcon(R.drawable.ic_stat_obelisk)
            .setContentTitle(title).setContentText(text).setContentIntent(pi).setAutoCancel(true).build()
        runCatching { NotificationManagerCompat.from(ctx).notify(id, n) }
    }

    companion object {
        fun apply(context: Context, on: Boolean) {
            val wm = WorkManager.getInstance(context)
            if (!on) { wm.cancelUniqueWork("server-notify"); return }
            val req = PeriodicWorkRequestBuilder<ServerNotifyWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .addTag(Graph.TAG_NEEDS_TOKEN).build()
            wm.enqueueUniquePeriodicWork("server-notify", ExistingPeriodicWorkPolicy.KEEP, req)
        }
    }
}
