package com.hairvision.app.ui.editor

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream

/**
 * Real export pipeline (Phase 7): MediaStore gallery save + share sheet.
 * No stubs — callers get a Result and honest errors.
 */
object MediaExporter {

    enum class Format { PNG, JPEG }

    private fun mimeOf(format: Format) = if (format == Format.PNG) "image/png" else "image/jpeg"
    private fun extOf(format: Format) = if (format == Format.PNG) "png" else "jpg"

    /** Saves into the device gallery under Pictures/HairVision (scoped storage safe). */
    fun saveToGallery(context: Context, bitmap: Bitmap, displayName: String, format: Format, quality: Int): Result<Uri> =
        runCatching {
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, "$displayName.${extOf(format)}")
                put(MediaStore.Images.Media.MIME_TYPE, mimeOf(format))
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/HairVision")
                }
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: error("MediaStore rejected the insert")
            resolver.openOutputStream(uri)?.use { out ->
                if (format == Format.PNG) {
                    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
                } else {
                    bitmap.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(30, 100), out)
                }
            } ?: error("could not open output stream")
            uri
        }

    /** Copies to a FileProvider cache dir and returns a ready-to-fire ACTION_SEND intent. */
    fun shareIntent(context: Context, bitmap: Bitmap, displayName: String, format: Format, quality: Int): Result<Intent> =
        runCatching {
            val dir = File(context.cacheDir, "shared").apply { mkdirs() }
            val file = File(dir, "$displayName.${extOf(format)}")
            FileOutputStream(file).use { out ->
                if (format == Format.PNG) {
                    bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
                } else {
                    bitmap.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(30, 100), out)
                }
            }
            val uri: Uri = FileProvider.getUriForFile(
                context, "${context.packageName}.fileprovider", file
            )
            Intent(Intent.ACTION_SEND).apply {
                type = mimeOf(format)
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        }
}
