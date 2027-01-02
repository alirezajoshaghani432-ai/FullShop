package com.hairvision.app.domain.editor

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Design editor document model (Phase 7 — Canva-inspired editor).
 * Pure Kotlin, JSON-serializable: persisted as a single doc blob in Room so the
 * schema stays flexible without destructive migrations. Elements are independent —
 * editing one never mutates another (immutable copies everywhere).
 */
enum class ElementType { IMAGE, TEXT, RECT, ELLIPSE, STICKER }

enum class TextFamily { SANS, SERIF, MONO }

@Serializable
data class DesignElement(
    val id: String,
    val type: ElementType,
    /** Layer display name (editable). */
    val name: String,
    /** Top-left of the un-rotated bounding box, in canvas coordinates. */
    val x: Float,
    val y: Float,
    val width: Float,
    val height: Float,
    /** Degrees, clockwise, around the element center. */
    val rotation: Float = 0f,
    // ── text ──
    val text: String = "",
    val fontSize: Float = 40f,
    val textColor: String = "#1A1A2E",
    val fontFamily: TextFamily = TextFamily.SANS,
    val bold: Boolean = false,
    // ── shapes ──
    val fillColor: String = "#5B4FE9",
    val cornerRadius: Float = 16f,
    val opacity: Float = 1f,
    // ── image / sticker ──
    val imageUri: String = "",
    val stickerEmoji: String = "",
    // ── layer state ──
    val locked: Boolean = false,
    val hidden: Boolean = false
)

@Serializable
data class DesignDocument(
    val id: String,
    val name: String,
    val canvasWidth: Int,
    val canvasHeight: Int,
    /** Background hex color. */
    val background: String = "#FFFFFF",
    /** Index 0 = bottom layer, last = top layer. */
    val elements: List<DesignElement> = emptyList(),
    val createdAtIso: String,
    val updatedAtIso: String
) {
    fun withElementUpdated(elementId: String, update: (DesignElement) -> DesignElement): DesignDocument =
        copy(elements = elements.map { if (it.id == elementId) update(it) else it })

    fun elementById(elementId: String): DesignElement? = elements.firstOrNull { it.id == elementId }

    /** Bring to front / send forward / backward / to back — returns null when move impossible. */
    fun reorder(elementId: String, targetIndex: Int): DesignDocument? {
        val from = elements.indexOfFirst { it.id == elementId }
        if (from < 0 || targetIndex < 0 || targetIndex >= elements.size || targetIndex == from) return null
        val mutable = elements.toMutableList()
        val item = mutable.removeAt(from)
        mutable.add(targetIndex.coerceIn(0, mutable.size), item)
        return copy(elements = mutable)
    }
}

object DesignDocumentCodec {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    fun encode(doc: DesignDocument): String = json.encodeToString(DesignDocument.serializer(), doc)

    /** Never crashes on a corrupt row — returns null so callers can surface a real error. */
    fun decode(raw: String): DesignDocument? = runCatching {
        json.decodeFromString(DesignDocument.serializer(), raw)
    }.getOrNull()
}

/** Canvas size presets (portrait / square / landscape). */
data class CanvasPreset(val width: Int, val height: Int, val labelRes: Int)

/** Element hit-testing math — pure, unit-tested. */
object ElementGeometry {

    /** Is point (px,py) inside the (possibly rotated) element? */
    fun contains(element: DesignElement, px: Float, py: Float): Boolean {
        if (element.hidden) return false
        val cx = element.x + element.width / 2f
        val cy = element.y + element.height / 2f
        val rad = Math.toRadians(element.rotation.toDouble())
        val cos = Math.cos(-rad).toFloat()
        val sin = Math.sin(-rad).toFloat()
        val dx = px - cx
        val dy = py - cy
        val lx = dx * cos - dy * sin + element.width / 2f
        val ly = dx * sin + dy * cos + element.height / 2f
        return lx in 0f..element.width && ly in 0f..element.height
    }

    /** Position of a resize/rotate handle in canvas coordinates. */
    fun handleCenter(element: DesignElement, corner: Int): Pair<Float, Float> {
        val cx = element.x + element.width / 2f
        val cy = element.y + element.height / 2f
        val rad = Math.toRadians(element.rotation.toDouble())
        val cos = Math.cos(rad).toFloat()
        val sin = Math.sin(rad).toFloat()
        val hx = if (corner == 0 || corner == 3) 0f else element.width
        val hy = if (corner == 0 || corner == 1) 0f else element.height
        val dx = hx - element.width / 2f
        val dy = hy - element.height / 2f
        return (cx + dx * cos - dy * sin) to (cy + dx * sin + dy * cos)
    }

    /**
     * Resize by dragging `corner` so it follows canvas point (px,py), keeping the
     * opposite corner anchored and clamping to a sensible minimum. Handles rotation.
     */
    fun resizeByCorner(element: DesignElement, corner: Int, px: Float, py: Float, min: Float = 32f): DesignElement {
        val rad = Math.toRadians(element.rotation.toDouble())
        val cos = Math.cos(-rad).toFloat()
        val sin = Math.sin(-rad).toFloat()
        val cx = element.x + element.width / 2f
        val cy = element.y + element.height / 2f
        // pointer in element-local space (origin = top-left, unrotated)
        val dx = px - cx
        val dy = py - cy
        val lx = dx * cos - dy * sin + element.width / 2f
        val ly = dx * sin + dy * cos + element.height / 2f
        // anchored corner in local space (opposite corner stays fixed)
        val ax = if (corner == 0 || corner == 3) element.width else 0f
        val ay = if (corner == 0 || corner == 1) element.height else 0f
        // The dragged corner follows the pointer; the center moves so that the
        // pointer's LOCAL position maps to the new corner under the same rotation:
        // canvas = center + R(rad) · (local - size/2)  →  center = pointer + R · (c_l - p_l)
        val newW = maxOf(min, kotlin.math.abs(lx - ax).coerceAtLeast(min))
        val newH = maxOf(min, kotlin.math.abs(ly - ay).coerceAtLeast(min))
        val cosR = Math.cos(rad).toFloat()
        val sinR = Math.sin(rad).toFloat()
        val vx = newW / 2f - lx
        val vy = newH / 2f - ly
        val ncx = px + vx * cosR - vy * sinR
        val ncy = py + vx * sinR + vy * cosR
        return element.copy(x = ncx - newW / 2f, y = ncy - newH / 2f, width = newW, height = newH)
    }
}

/** Undo/redo stack over immutable document snapshots — pure, unit-tested. */
class UndoRedoStack(initial: DesignDocument, private val capacity: Int = 100) {
    private val undoStack = ArrayDeque<DesignDocument>()
    private val redoStack = ArrayDeque<DesignDocument>()
    var current: DesignDocument = initial
        private set

    fun commit(next: DesignDocument) {
        if (next == current) return
        undoStack.addLast(current)
        if (undoStack.size > capacity) undoStack.removeFirst()
        redoStack.clear()
        current = next
    }

    /** Reset the stack around a fresh document (used when the VM finishes loading). */
    fun reset(doc: DesignDocument) {
        undoStack.clear(); redoStack.clear(); current = doc
    }

    /** Snapshot the current doc once — start of a drag gesture folds into ONE undo step. */
    fun pushUndoSnapshot(doc: DesignDocument) {
        undoStack.addLast(doc)
        if (undoStack.size > capacity) undoStack.removeFirst()
        redoStack.clear()
    }

    /** Adopt the gesture result without pushing another snapshot. */
    fun replaceCurrent(doc: DesignDocument) { current = doc }

    fun undo(): DesignDocument? {
        val prev = undoStack.removeLastOrNull() ?: return null
        redoStack.addLast(current)
        current = prev
        return current
    }

    fun redo(): DesignDocument? {
        val next = redoStack.removeLastOrNull() ?: return null
        undoStack.addLast(current)
        current = next
        return current
    }

    val canUndo: Boolean get() = undoStack.isNotEmpty()
    val canRedo: Boolean get() = redoStack.isNotEmpty()
}
