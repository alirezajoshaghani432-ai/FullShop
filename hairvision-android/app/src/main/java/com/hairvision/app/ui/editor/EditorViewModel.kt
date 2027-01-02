package com.hairvision.app.ui.editor

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hairvision.app.data.repository.EditorProjectsRepository
import com.hairvision.app.domain.editor.DesignDocument
import com.hairvision.app.domain.editor.DesignElement
import com.hairvision.app.domain.editor.ElementGeometry
import com.hairvision.app.domain.editor.ElementType
import com.hairvision.app.domain.editor.UndoRedoStack
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.OffsetDateTime
import java.util.UUID
import javax.inject.Inject

data class EditorUiState(
    val doc: DesignDocument? = null,
    val selectedId: String? = null,
    val canUndo: Boolean = false,
    val canRedo: Boolean = false,
    val saving: Boolean = false,
    val savedAtIso: String? = null,
    val loadError: Boolean = false,
    /** viewport */
    val canvasScale: Float = 1f,
    val canvasOffsetX: Float = 0f,
    val canvasOffsetY: Float = 0f
) {
    val selected: DesignElement? get() = selectedId?.let { doc?.elementById(it) }
}

/**
 * Editor state machine. Every mutation goes through the undo/redo stack and
 * triggers a debounced autosave — the user can kill the app mid-edit and lose
 * at most one debounce window, never a whole session.
 */
@HiltViewModel
class EditorViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val repository: EditorProjectsRepository,
    private val templates: com.hairvision.app.ui.editor.TemplatesRepository
) : ViewModel() {

    private val projectId: String = savedStateHandle.get<String>("projectId") ?: "new"

    private val _state = MutableStateFlow(EditorUiState())
    val state: StateFlow<EditorUiState> = _state

    private val stack = UndoRedoStack(emptyPlaceholder())
    private var ready = false
    private var autosaveJob: Job? = null

    init {
        viewModelScope.launch {
            val doc = when {
                projectId == "new" -> null
                projectId.startsWith("tpl_") -> templates.instantiate(projectId)
                else -> repository.load(projectId)
            }
            val doc2 = doc ?: newDocument()
            stack.reset(doc2)
            ready = true
            _state.update { it.copy(doc = doc2, loadError = doc == null && projectId != "new" && !projectId.startsWith("tpl_")) }
            if (doc == null) scheduleAutosave()
        }
    }

    private fun newDocument() = DesignDocument(
        id = if (projectId == "new") UUID.randomUUID().toString() else projectId,
        name = "",
        canvasWidth = 1080, canvasHeight = 1080,
        background = "#FFFFFF",
        elements = emptyList(),
        createdAtIso = OffsetDateTime.now().toString(),
        updatedAtIso = OffsetDateTime.now().toString()
    )

    private fun emptyPlaceholder() = DesignDocument(
        id = "boot", name = "boot", canvasWidth = 1, canvasHeight = 1,
        background = "#FFFFFF", elements = emptyList(),
        createdAtIso = "1970-01-01T00:00:00Z", updatedAtIso = "1970-01-01T00:00:00Z"
    )

    // ── mutations (all committed through undo/redo) ──
    private fun commit(doc: DesignDocument, autosave: Boolean = true) {
        if (!ready) return
        val stamped = doc.copy(updatedAtIso = OffsetDateTime.now().toString())
        stack.commit(stamped)
        _state.update {
            it.copy(
                doc = stamped, canUndo = stack.canUndo, canRedo = stack.canRedo,
                // keep selection only if the element still exists
                selectedId = stamped.elementById(it.selectedId ?: "")?.id
            )
        }
        if (autosave) scheduleAutosave()
    }

    private fun scheduleAutosave() {
        autosaveJob?.cancel()
        autosaveJob = viewModelScope.launch {
            _state.update { it.copy(saving = true) }
            delay(500)
            val doc = _state.value.doc ?: return@launch
            repository.save(doc)
            _state.update { it.copy(saving = false, savedAtIso = doc.updatedAtIso) }
        }
    }

    fun saveNow(onSaved: (Boolean) -> Unit = {}) {
        val doc = _state.value.doc
        if (doc == null) {
            onSaved(false)
            return
        }
        viewModelScope.launch {
            runCatching { repository.save(doc) }
                .onSuccess {
                    _state.update { it.copy(saving = false, savedAtIso = doc.updatedAtIso) }
                    onSaved(true)
                }
                .onFailure { onSaved(false) }
        }
    }

    // ── document-level ──
    fun renameProject(name: String) {
        val doc = _state.value.doc ?: return
        commit(doc.copy(name = name.trim()))
    }

    fun setBackground(color: String) {
        val doc = _state.value.doc ?: return
        commit(doc.copy(background = color))
    }

    fun setCanvasSize(width: Int, height: Int) {
        val doc = _state.value.doc ?: return
        commit(doc.copy(canvasWidth = width, canvasHeight = height))
    }

    // ── elements ──
    fun addElement(element: DesignElement) {
        val doc = _state.value.doc ?: return
        commit(doc.copy(elements = doc.elements + element))
        _state.update { it.copy(selectedId = element.id) }
    }

    fun updateSelected(transform: (DesignElement) -> DesignElement) {
        val doc = _state.value.doc ?: return
        val id = _state.value.selectedId ?: return
        commit(doc.withElementUpdated(id, transform))
    }

    /** Live drag without flooding undo history: one commit at gesture start. */
    private var gestureBase: DesignDocument? = null

    fun beginGesture() {
        val doc = _state.value.doc
        gestureBase = doc
        if (doc != null) stack.pushUndoSnapshot(doc)
    }

    /** During a gesture we mutate the doc without pushing snapshots. */
    fun applyLiveTransform(transform: (DesignDocument) -> DesignDocument) {
        val base = gestureBase ?: _state.value.doc ?: return
        val next = transform(base)
        _state.update { it.copy(doc = next, canUndo = stack.canUndo, canRedo = stack.canRedo) }
    }

    fun endGesture() {
        val base = gestureBase ?: return
        val current = _state.value.doc ?: return
        if (current != base) {
            // the whole gesture folds into the ONE snapshot taken at beginGesture
            stack.replaceCurrent(current.copy(updatedAtIso = OffsetDateTime.now().toString()))
            _state.update { it.copy(canUndo = stack.canUndo, canRedo = stack.canRedo) }
            scheduleAutosave()
        }
        gestureBase = null
    }

    fun select(elementId: String?) = _state.update { it.copy(selectedId = elementId) }

    fun deleteSelected() {
        val doc = _state.value.doc ?: return
        val id = _state.value.selectedId ?: return
        commit(doc.copy(elements = doc.elements.filterNot { it.id == id }))
    }

    fun duplicateSelected() {
        val doc = _state.value.doc ?: return
        val el = _state.value.selected ?: return
        val copy = el.copy(
            id = UUID.randomUUID().toString(),
            name = "${el.name} (copy)",
            x = el.x + 24f, y = el.y + 24f
        )
        commit(doc.copy(elements = doc.elements + copy))
        _state.update { it.copy(selectedId = copy.id) }
    }

    fun moveLayer(elementId: String, direction: Int) {
        val doc = _state.value.doc ?: return
        val from = doc.elements.indexOfFirst { it.id == elementId }
        if (from < 0) return
        val target = (from + direction).coerceIn(0, doc.elements.size - 1)
        doc.reorder(elementId, target)?.let { commit(it) }
    }

    fun toggleLock(elementId: String) {
        val doc = _state.value.doc ?: return
        commit(doc.withElementUpdated(elementId) { it.copy(locked = !it.locked) })
    }

    fun toggleHidden(elementId: String) {
        val doc = _state.value.doc ?: return
        commit(doc.withElementUpdated(elementId) { it.copy(hidden = !it.hidden) })
        if (_state.value.selectedId == elementId) _state.update { it.copy(selectedId = null) }
    }

    fun renameLayer(elementId: String, name: String) {
        val doc = _state.value.doc ?: return
        commit(doc.withElementUpdated(elementId) { it.copy(name = name.trim()) })
    }

    fun undo() {
        if (!ready) return
        stack.undo()?.let { doc ->
            _state.update {
                it.copy(doc = doc, canUndo = stack.canUndo, canRedo = stack.canRedo,
                        selectedId = doc.elementById(it.selectedId ?: "")?.id)
            }
            scheduleAutosave()
        }
    }

    fun redo() {
        if (!ready) return
        stack.redo()?.let { doc ->
            _state.update {
                it.copy(doc = doc, canUndo = stack.canUndo, canRedo = stack.canRedo,
                        selectedId = doc.elementById(it.selectedId ?: "")?.id)
            }
            scheduleAutosave()
        }
    }

    // ── viewport ──
    fun setViewport(scale: Float, offsetX: Float, offsetY: Float) = _state.update {
        it.copy(canvasScale = scale.coerceIn(0.2f, 5f), canvasOffsetX = offsetX, canvasOffsetY = offsetY)
    }

    /** Topmost visible, unlocked element under a canvas point (top of list first). */
    fun elementAt(px: Float, py: Float): DesignElement? {
        val doc = _state.value.doc ?: return null
        for (i in doc.elements.indices.reversed()) {
            val el = doc.elements[i]
            if (!el.locked && ElementGeometry.contains(el, px, py)) return el
        }
        return null
    }
}
