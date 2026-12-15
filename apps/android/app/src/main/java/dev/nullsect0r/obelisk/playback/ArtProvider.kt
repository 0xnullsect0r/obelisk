package dev.nullsect0r.obelisk.playback

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import dev.nullsect0r.obelisk.Graph
import kotlinx.coroutines.runBlocking
import okhttp3.Request
import java.io.File
import java.io.FileNotFoundException
import java.security.MessageDigest

/**
 * Artwork for the notification, lock screen and Android Auto. Those load `artworkUri` themselves and
 * can't send the device token, so artwork is handed out as content:// URIs served from here:
 *
 *   content://dev.nullsect0r.obelisk.art/img?p=/api/v1/library/images/{id}/Primary?tag=…&w=512
 *   content://dev.nullsect0r.obelisk.art/local/{itemId}   (an offline copy's saved artwork)
 *
 * Only library image paths are fetched (never any other API path); results are cached on disk.
 */
class ArtProvider : ContentProvider() {
    override fun onCreate() = true

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val f = when (uri.pathSegments.firstOrNull()) {
            "local" -> {
                val id = uri.lastPathSegment ?: throw FileNotFoundException()
                runBlocking { Graph.offline.get(id) }?.art?.let(::File)?.takeIf { it.exists() }
            }
            "img" -> remote(uri.getQueryParameter("p") ?: throw FileNotFoundException())
            else -> null
        } ?: throw FileNotFoundException(uri.toString())
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    private fun remote(path: String): File? {
        if (!path.startsWith("/api/v1/library/images/") || ".." in path) return null
        val api = Graph.api ?: return null
        val dir = File(context!!.cacheDir, "art").apply { mkdirs() }
        val key = MessageDigest.getInstance("SHA-256").digest((api.base.toString() + path).toByteArray()).joinToString("") { "%02x".format(it) }
        val f = File(dir, key)
        if (f.exists() && f.length() > 0) return f
        return runCatching {
            Graph.http.newCall(Request.Builder().url(api.url(path)).build()).execute().use { r ->
                if (!r.isSuccessful) return null
                val tmp = File(dir, "$key.tmp")
                tmp.outputStream().use { r.body!!.byteStream().copyTo(it) }
                tmp.renameTo(f); f
            }
        }.getOrNull()
    }

    override fun getType(uri: Uri) = "image/*"
    override fun query(uri: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, s: String?, a: Array<out String>?) = 0
    override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<out String>?) = 0

    companion object {
        const val AUTHORITY = "dev.nullsect0r.obelisk.art"
        fun remote(path: String?, width: Int = 512): Uri? = path?.let {
            val p = it + (if ('?' in it) "&" else "?") + "w=$width"
            Uri.Builder().scheme("content").authority(AUTHORITY).appendPath("img").appendQueryParameter("p", p).build()
        }
        fun local(itemId: String): Uri = Uri.Builder().scheme("content").authority(AUTHORITY).appendPath("local").appendPath(itemId).build()
    }
}
