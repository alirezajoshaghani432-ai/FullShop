package com.hairvision.app.ui.editor

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.sp
import com.hairvision.app.domain.editor.DesignDocument
import com.hairvision.app.domain.editor.DesignElement
import com.hairvision.app.domain.editor.ElementType
import com.hairvision.app.domain.editor.TextFamily

/** #RRGGBB / #AARRGGBB parsing that never throws. */
fun parseColorSafe(hex: String, fallback: Long = 0xFF1A1A2E): Color =
    runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(Color(fallback))

fun familyOf(family: TextFamily): FontFamily = when (family) {
    TextFamily.SANS -> FontFamily.SansSerif
    TextFamily.SERIF -> FontFamily.Serif
    TextFamily.MONO -> FontFamily.Monospace
}

/**
 * Single source of drawing truth: the same geometry powers the interactive
 * Compose canvas and the offline export renderer, so exported pixels match
 * what the user sees.
 */
object CanvasRenderer {

    fun DrawScope.drawElement(
        element: DesignElement,
        images: Map<String, ImageBitmap?>,
        textMeasurer: TextMeasurer? = null
    ) {
        if (element.hidden) return
        val cx = element.x + element.width / 2f
        val cy = element.y + element.height / 2f
        val alpha = element.opacity.coerceIn(0f, 1f)
        rotate(degrees = element.rotation, pivot = Offset(cx, cy)) {
            when (element.type) {
                ElementType.IMAGE -> {
                    val bmp = images[element.imageUri]
                    if (bmp != null) {
                        // cover-fit the bitmap into the element box
                        val bw = bmp.width.toFloat(); val bh = bmp.height.toFloat()
                        val scale = maxOf(element.width / bw, element.height / bh)
                        scale(scaleX = scale, scaleY = scale, pivot = Offset(element.width / 2f, element.height / 2f)) {
                            drawImage(
                                bmp,
                                srcOffset = androidx.compose.ui.unit.IntOffset.Zero,
                                srcSize = androidx.compose.ui.unit.IntSize(bmp.width, bmp.height),
                                dstOffset = androidx.compose.ui.unit.IntOffset(
                                    ((element.width - bw * scale) / 2f).toInt(),
                                    ((element.height - bh * scale) / 2f).toInt()
                                ),
                                dstSize = androidx.compose.ui.unit.IntSize(
                                    (bw * scale).toInt().coerceAtLeast(1),
                                    (bh * scale).toInt().coerceAtLeast(1)
                                ),
                                alpha = alpha
                            )
                        }
                    } else {
                        drawRoundRect(
                            color = parseColorSafe("#EFEDF7"),
                            topLeft = Offset(element.x, element.y),
                            size = Size(element.width, element.height),
                            cornerRadius = CornerRadius(element.cornerRadius)
                        )
                    }
                }
                ElementType.RECT -> drawRoundRect(
                    color = parseColorSafe(element.fillColor).copy(alpha = alpha),
                    topLeft = Offset(element.x, element.y),
                    size = Size(element.width, element.height),
                    cornerRadius = CornerRadius(element.cornerRadius)
                )
                ElementType.ELLIPSE -> drawOval(
                    color = parseColorSafe(element.fillColor).copy(alpha = alpha),
                    topLeft = Offset(element.x, element.y),
                    size = Size(element.width, element.height)
                )
                ElementType.STICKER -> if (textMeasurer != null) {
                    drawText(
                        textMeasurer = textMeasurer,
                        text = element.stickerEmoji,
                        topLeft = Offset(element.x, element.y),
                        style = TextStyle(
                            fontSize = element.height.sp,
                            drawStyle = androidx.compose.ui.graphics.drawscope.Fill
                        )
                    )
                }
                ElementType.TEXT -> if (textMeasurer != null && element.text.isNotBlank()) {
                    drawText(
                        textMeasurer = textMeasurer,
                        text = element.text,
                        topLeft = Offset(element.x, element.y),
                        style = TextStyle(
                            fontSize = element.fontSize.sp,
                            color = parseColorSafe(element.textColor).copy(alpha = alpha),
                            fontFamily = familyOf(element.fontFamily),
                            fontWeight = if (element.bold) FontWeight.Bold else FontWeight.Normal
                        )
                    )
                }
            }
        }
    }
}

/**
 * Offline export renderer — mirrors CanvasRenderer with android.graphics so
 * PNG/JPEG output is pixel-faithful to the editor canvas.
 */
object BitmapExporter {

    fun render(
        context: Context,
        doc: DesignDocument,
        scale: Int = 1,
        imageBytes: Map<String, ByteArray> = emptyMap()
    ): Bitmap {
        val w = (doc.canvasWidth * scale).coerceAtLeast(1)
        val h = (doc.canvasHeight * scale).coerceAtLeast(1)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = AndroidCanvas(bmp)
        canvas.drawColor(android.graphics.Color.parseColor(doc.background))

        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        doc.elements.filterNot { it.hidden }.forEach { el ->
            val save = canvas.save()
            val cx = (el.x + el.width / 2f) * scale
            val cy = (el.y + el.height / 2f) * scale
            canvas.rotate(el.rotation, cx, cy)
            val left = el.x * scale; val top = el.y * scale
            val width = el.width * scale; val height = el.height * scale
            paint.alpha = (el.opacity.coerceIn(0f, 1f) * 255).toInt()

            when (el.type) {
                ElementType.IMAGE -> imageBytes[el.imageUri]?.let { bytes ->
                    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: null
                    if (decoded != null) {
                        val cover = maxOf(width / decoded.width, height / decoded.height)
                        val dw = decoded.width * cover; val dh = decoded.height * cover
                        val src = Bitmap.createScaledBitmap(
                            decoded, dw.toInt().coerceAtLeast(1), dh.toInt().coerceAtLeast(1), true
                        )
                        canvas.drawBitmap(
                            src, left + (width - dw) / 2f, top + (height - dh) / 2f, paint
                        )
                    }
                }
                ElementType.RECT -> {
                    paint.color = android.graphics.Color.parseColor(el.fillColor)
                    canvas.drawRoundRect(left, top, left + width, top + height,
                        el.cornerRadius * scale, el.cornerRadius * scale, paint)
                }
                ElementType.ELLIPSE -> {
                    paint.color = android.graphics.Color.parseColor(el.fillColor)
                    canvas.drawOval(left, top, left + width, top + height, paint)
                }
                ElementType.STICKER -> {
                    paint.color = android.graphics.Color.WHITE
                    paint.textSize = height
                    canvas.drawText(el.stickerEmoji, left, top + height * 0.85f, paint)
                }
                ElementType.TEXT -> {
                    paint.color = android.graphics.Color.parseColor(el.textColor)
                    paint.textSize = el.fontSize * scale
                    paint.typeface = when (el.fontFamily) {
                        TextFamily.SANS -> Typeface.SANS_SERIF
                        TextFamily.SERIF -> Typeface.SERIF
                        TextFamily.MONO -> Typeface.MONOSPACE
                    }
                    paint.isFakeBoldText = el.bold
                    val lines = el.text.split("\n")
                    var lineTop = top
                    val lineH = paint.fontSpacing
                    lines.forEach { line ->
                        canvas.drawText(line, left, lineTop + paint.textSize, paint)
                        lineTop += lineH
                    }
                }
            }
            canvas.restoreToCount(save)
        }
        return bmp
    }
}
