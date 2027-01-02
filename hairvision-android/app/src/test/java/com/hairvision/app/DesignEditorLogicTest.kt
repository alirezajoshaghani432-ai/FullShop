package com.hairvision.app

import com.hairvision.app.domain.editor.DesignDocument
import com.hairvision.app.domain.editor.DesignDocumentCodec
import com.hairvision.app.domain.editor.DesignElement
import com.hairvision.app.domain.editor.ElementGeometry
import com.hairvision.app.domain.editor.ElementType
import com.hairvision.app.domain.editor.UndoRedoStack
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Phase 7 editor logic — pure JVM tests, run in `gradle :app:testDebugUnitTest`. */
class DesignEditorLogicTest {

    private fun el(
        id: String = "e1",
        x: Float = 100f, y: Float = 100f, w: Float = 200f, h: Float = 120f,
        rotation: Float = 0f, type: ElementType = ElementType.RECT
    ) = DesignElement(
        id = id, type = type, name = id, x = x, y = y, width = w, height = h,
        rotation = rotation, text = "", fontSize = 40f, textColor = "#111111",
        fontFamily = com.hairvision.app.domain.editor.TextFamily.SANS, bold = false,
        fillColor = "#6941C6", cornerRadius = 8f, opacity = 1f,
        imageUri = "", stickerEmoji = "", locked = false, hidden = false
    )

    private fun doc(elements: List<DesignElement>) = DesignDocument(
        id = "d1", name = "Test", canvasWidth = 1080, canvasHeight = 1080,
        background = "#FFFFFF", elements = elements,
        createdAtIso = "2026-01-01T00:00:00Z", updatedAtIso = "2026-01-01T00:00:00Z"
    )

    // ── hit-testing ──
    @Test
    fun `contains hits unrotated rect`() {
        assertTrue(ElementGeometry.contains(el(), 150f, 150f))
        assertFalse(ElementGeometry.contains(el(), 50f, 50f))
    }

    @Test
    fun `contains respects rotation`() {
        // 90° rotation about the center swaps the occupied region
        val rotated = el(rotation = 90f, x = 100f, y = 200f, w = 200f, h = 100f)
        // center = (200,250); a point that lies inside the rotated bounds
        val inside = ElementGeometry.contains(rotated, 155f, 305f)
        assertTrue(inside)
    }

    @Test
    fun `hidden elements are not hit — geometry respects hidden`() {
        assertFalse(ElementGeometry.contains(el().copy(hidden = true), 150f, 150f))
    }

    // ── resize keeps the opposite corner anchored ──
    @Test
    fun `resizeByCorner grows from bottom-right handle`() {
        val base = el(x = 0f, y = 0f, w = 200f, h = 100f)
        val resized = ElementGeometry.resizeByCorner(base, 2, 300f, 200f)
        assertEquals(300f, resized.width, 0.5f)
        assertEquals(200f, resized.height, 0.5f)
        // top-left stays at origin for corner 2 drag from an unrotated element
        assertEquals(0f, resized.x, 0.5f)
        assertEquals(0f, resized.y, 0.5f)
    }

    @Test
    fun `resize enforces minimum size`() {
        val base = el(x = 0f, y = 0f, w = 200f, h = 100f)
        val tiny = ElementGeometry.resizeByCorner(base, 2, 5f, 5f)
        assertTrue(tiny.width >= 32f && tiny.height >= 32f)
    }

    @Test
    fun `resize works on rotated element`() {
        val rotated = el(x = 200f, y = 100f, w = 200f, h = 100f, rotation = 45f)
        val resized = ElementGeometry.resizeByCorner(rotated, 2, 500f, 400f)
        assertTrue(resized.width > 200f)
    }

    // ── layer ordering ──
    @Test
    fun `reorder moves element and keeps others intact`() {
        val d = doc(listOf(el("a"), el("b"), el("c")))
        val moved = d.reorder("a", 2)!!
        assertEquals(listOf("b", "c", "a"), moved.elements.map { it.id })
    }

    @Test
    fun `reorder with invalid index returns null`() {
        val d = doc(listOf(el("a"), el("b")))
        assertNull(d.reorder("a", -1))
        assertNull(d.reorder("a", 5))
        assertNull(d.reorder("zzz", 0))
    }

    // ── undo / redo ──
    @Test
    fun `undo redo round trip`() {
        val stack = UndoRedoStack(doc(listOf(el("a"))))
        stack.commit(doc(listOf(el("a"), el("b"))))
        stack.commit(doc(listOf(el("a"), el("b"), el("c"))))
        assertEquals(3, stack.current.elements.size)
        stack.undo()
        assertEquals(2, stack.current.elements.size)
        stack.undo()
        assertEquals(1, stack.current.elements.size)
        assertFalse(stack.canUndo)
        stack.redo()
        assertEquals(2, stack.current.elements.size)
    }

    @Test
    fun `gesture folds into a single undo step`() {
        val stack = UndoRedoStack(doc(listOf(el("a"))))
        val before = stack.current
        stack.pushUndoSnapshot(before)                    // beginGesture
        stack.replaceCurrent(before.copy(elements = before.elements + el("dragged")))
        stack.replaceCurrent(before.copy(elements = before.elements + el("dragged2")))
        assertTrue(stack.canUndo)
        stack.undo()                                       // whole gesture reverts at once
        assertEquals(1, stack.current.elements.size)
    }

    // ── persistence codec ──
    @Test
    fun `codec round trip preserves document`() {
        val d = doc(listOf(el("a", rotation = 33f), el("b", type = ElementType.TEXT)))
        val decoded = DesignDocumentCodec.decode(DesignDocumentCodec.encode(d))!!
        assertEquals(d.id, decoded.id)
        assertEquals(d.elements, decoded.elements)
    }

    @Test
    fun `codec survives corrupt json without crashing`() {
        assertNull(DesignDocumentCodec.decode("{ not json "))
        assertNull(DesignDocumentCodec.decode(""))
    }

    @Test
    fun `withElementUpdated only touches the target`() {
        val d = doc(listOf(el("a"), el("b")))
        val updated = d.withElementUpdated("b") { it.copy(name = "renamed") }
        assertEquals("renamed", updated.elementById("b")!!.name)
        assertEquals("a", updated.elementById("a")!!.name)
        assertNotNull(updated.elementById("a"))
    }
}
