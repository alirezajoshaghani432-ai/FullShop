package com.hairvision.app.ui.editor

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Decode helpers — always sampled on a background dispatcher (memory safety). */
object BitmapUtils {

    /** Downloads and decodes an image URL; null on failure (callers surface honest errors). */
    suspend fun fromUrl(url: String, maxDim: Int = 2048): Bitmap? = withContext(Dispatchers.IO) {
        runCatching {
            val raw = BitmapFactory.decodeStream(URL(url).openStream()) ?: return@runCatching null
            val w = raw.width; val h = raw.height
            val largest = maxOf(w, h)
            if (largest <= maxDim) raw
            else {
                val scale = maxDim.toFloat() / largest
                Bitmap.createScaledBitmap(raw, (w * scale).toInt().coerceAtLeast(1),
                    (h * scale).toInt().coerceAtLeast(1), true)
            }
        }.getOrNull()
    }
}
