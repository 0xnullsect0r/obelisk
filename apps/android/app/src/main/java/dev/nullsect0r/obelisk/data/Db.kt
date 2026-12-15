package dev.nullsect0r.obelisk.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * One offline copy of a playable item (track / episode / movie), filed under a group (album, season,
 * playlist, or the item itself). [state]: queued → preparing (server job) → downloading → done;
 * or paused / failed.
 */
@Entity(tableName = "offline")
data class OfflineEntry(
    @PrimaryKey val itemId: String,
    val groupId: String,
    val groupName: String,
    val type: String,
    val name: String,
    val artist: String? = null,
    val album: String? = null,
    val seriesName: String? = null,
    val sortIndex: Int = 0,
    val durationSec: Int? = null,
    val profile: String = "original",
    val state: String = QUEUED,
    val jobId: Long? = null,
    val progress: Double = 0.0,
    val bytes: Long = 0,
    val totalBytes: Long? = null,
    val file: String? = null,
    val art: String? = null,
    /** Server artwork path, fetched into [art] after the file. */
    val artPath: String? = null,
    val error: String? = null,
    val createdAt: Long = System.currentTimeMillis(),
) {
    val isAudio get() = type == "track"
    val done get() = state == DONE && file != null

    companion object {
        const val QUEUED = "queued"; const val PREPARING = "preparing"; const val DOWNLOADING = "downloading"
        const val DONE = "done"; const val PAUSED = "paused"; const val FAILED = "failed"
    }
}

/** The last known play position per item; [pending] = not yet reported to the server. */
@Entity(tableName = "positions")
data class PositionEntry(
    @PrimaryKey val itemId: String,
    val positionSec: Double,
    val updatedAt: Long,
    val pending: Boolean,
)

@Dao
interface OfflineDao {
    @Query("SELECT * FROM offline ORDER BY groupName, sortIndex, name") fun all(): Flow<List<OfflineEntry>>
    @Query("SELECT * FROM offline ORDER BY groupName, sortIndex, name") suspend fun list(): List<OfflineEntry>
    @Query("SELECT * FROM offline WHERE itemId = :id") suspend fun get(id: String): OfflineEntry?
    @Query("SELECT * FROM offline WHERE itemId = :id") fun watch(id: String): Flow<OfflineEntry?>
    @Query("SELECT * FROM offline WHERE groupId = :g ORDER BY sortIndex, name") suspend fun group(g: String): List<OfflineEntry>
    @Query("SELECT * FROM offline WHERE state = 'done' ORDER BY groupName, sortIndex") suspend fun done(): List<OfflineEntry>
    @Query("SELECT COALESCE(SUM(CASE WHEN state = 'done' THEN bytes ELSE 0 END), 0) FROM offline") suspend fun usedBytes(): Long
    @Upsert suspend fun put(e: OfflineEntry)
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun insertNew(e: OfflineEntry): Long
    @Query("DELETE FROM offline WHERE itemId = :id") suspend fun delete(id: String)
}

@Dao
interface PositionDao {
    @Query("SELECT * FROM positions WHERE itemId = :id") suspend fun get(id: String): PositionEntry?
    @Query("SELECT * FROM positions WHERE pending = 1") suspend fun pending(): List<PositionEntry>
    @Upsert suspend fun put(p: PositionEntry)
    @Query("UPDATE positions SET pending = 0 WHERE itemId = :id AND updatedAt <= :upTo") suspend fun markSent(id: String, upTo: Long)
}

@Database(entities = [OfflineEntry::class, PositionEntry::class], version = 1, exportSchema = false)
abstract class Db : RoomDatabase() {
    abstract fun offline(): OfflineDao
    abstract fun positions(): PositionDao

    companion object {
        fun open(context: Context): Db = Room.databaseBuilder(context, Db::class.java, "obelisk.db").build()
    }
}
