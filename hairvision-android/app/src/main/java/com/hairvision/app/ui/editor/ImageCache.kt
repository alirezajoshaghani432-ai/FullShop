package com.hairvision.app.ui.editor

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Decodes editor image sources (content:// or file paths) with memory-safe
 * downsampling; results are cached per source key for the whole editor session.
 */
object ImageCache {

    private val cache = HashMap<String, ImageBitmap?>()

    suspend fun decode(source: String, maxDim: Int = 2048): ImageBitmap? = withContext(Dispatchers.IO) {
        synchronized(cache) { if (cache.containsKey(source)) return@withContext cache[source] }
        val bmp = runCatching { decodeRaw(source, maxDim) }.getOrNull()
        val img = bmp?.asImageBitmap()
        synchronized(cache) { cache[source] = img }
        img
    }

    private fun decodeRaw(source: String, maxDim: Int): Bitmap? {
        val raw = when {
            source.startsWith("content:") || source.startsWith("file:") -> {
                val context = AppContextHolder.get()
                context.contentResolver.openInputStream(Uri.parse(source))?.use { BitmapFactory.decodeStream(it) }
            }
            else -> BitmapFactory.decodeFile(source)
        } ?: return null
        val largest = maxOf(raw.width, raw.height)
        if (largest <= maxDim) return raw
        val scale = maxDim.toFloat() / largest
        return Bitmap.createScaledBitmap(
            raw, (raw.width * scale).toInt().coerceAtLeast(1),
            (raw.height * scale).toInt().coerceAtLeast(1), true
        )
    }

    fun clear() = synchronized(cache) { cache.clear() }
}

/** Process-wide context holder set once at app start (for non-Android singletons). */
object AppContextHolder {
    @Volatile
    private var appContext: Context? = null

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    fun get(): Context = appContext ?: error("AppContextHolder not initialised")
}
