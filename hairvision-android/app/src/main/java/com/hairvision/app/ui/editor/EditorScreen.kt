package com.hairvision.app.ui.editor

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.IosShare
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.Redo
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Undo
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.HvShapes
import com.hairvision.app.domain.editor.DesignElement
import com.hairvision.app.domain.editor.ElementGeometry
import com.hairvision.app.domain.editor.ElementType
import com.hairvision.app.domain.editor.TextFamily
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val HANDLE_HIT_RADIUS = 44f

private val BG_SWATCHES = listOf("#FFFFFF", "#F8F7FC", "#201B2C", "#6941C6", "#F2A6C7", "#0F9D58", "#D97706", "#111827")

private val STICKERS = listOf("✨", "💄", "💇", "🌟", "💅", "🧴", "🎀", "🖤", "✂️", "🔥", "🌸", "👍")

private val PALETTE = listOf("#6941C6", "#201B2C", "#FFFFFF", "#F2A6C7", "#0F9D58", "#D97706", "#111827", "#B9A1F5")

/**
 * The design editor (Phase 7 §2): canvas with zoom/pan, independent elements,
 * drag/resize/rotate, layers, undo/redo, autosave, real PNG/JPEG export.
 */
@Composable
fun EditorScreen(
    nav: androidx.navigation.NavHostController,
    projectId: String = "new",
    vm: EditorViewModel = hiltViewModel()
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val textMeasurer = rememberTextMeasurer()

    var showLayers by remember { mutableStateOf(false) }
    var showExport by remember { mutableStateOf(false) }
    var showRename by remember { mutableStateOf(false) }
    var renameValue by remember { mutableStateOf("") }
    var showTextDialog by remember { mutableStateOf(false) }
    var textDraft by remember { mutableStateOf("") }
    var showShapeMenu by remember { mutableStateOf(false) }
    var toast by remember { mutableStateOf<String?>(null) }

    val imageCache = remember { mutableStateMapOf<String, ImageBitmap?>() }
    val byteCache = remember { mutableMapOf<String, ByteArray>() }

    val pickImage = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) {
                    runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                }
                if (bytes == null) {
                    toast = context.getString(R.string.export_failed)
                } else {
                    // EXIF orientation applied before the bitmap enters the document
                    val rotated = withContext(Dispatchers.IO) { ExifFixer.fix(context, uri, bytes) }
                    byteCache[uri.toString()] = rotated
                    val bmp = withContext(Dispatchers.IO) {
                        android.graphics.BitmapFactory.decodeByteArray(rotated, 0, rotated.size)
                    }
                    if (bmp != null) {
                        imageCache[uri.toString()] = bmp.asImageBitmap()
                        vm.addElement(
                            DesignElement(
                                id = UUID.randomUUID().toString(),
                                type = ElementType.IMAGE,
                                name = "Image",
                                x = 60f, y = 120f,
                                width = state.doc?.canvasWidth?.times(0.7f) ?: 600f,
                                height = state.doc?.canvasWidth?.times(0.7f) ?: 600f,
                                imageUri = uri.toString()
                            )
                        )
                    } else {
                        toast = context.getString(R.string.export_failed)
                    }
                }
            }
        }
    }

    val doc = state.doc
    BoxWithConstraints(Modifier.fillMaxSize()) {
        if (doc == null) {
            if (state.loadError) {
                Text(
                    stringResource(R.string.editor_load_failed),
                    modifier = Modifier.padding(24.dp)
                )
            } else {
                CircularProgressIndicator(Modifier.padding(32.dp))
            }
        } else {
            // fit canvas into available space, then user zoom/pan on top
            val fit = minOf(maxWidth.value / doc.canvasWidth, maxHeight.value * 0.62f / doc.canvasHeight)
            Column(Modifier.fillMaxSize()) {
                EditorTopBar(
                    name = doc.name.ifBlank { stringResource(R.string.editor_untitled) },
                    canUndo = state.canUndo,
                    canRedo = state.canRedo,
                    saving = state.saving,
                    onRename = { renameValue = doc.name; showRename = true },
                    onUndo = vm::undo,
                    onRedo = vm::redo,
                    onLayers = { showLayers = !showLayers },
                    onExport = { showExport = true },
                    onBack = {
                        vm.saveNow { ok ->
                            if (!ok) toast = context.getString(R.string.export_failed)
                        }
                        nav.popBackStack()
                    }
                )

                CanvasViewport(
                    doc = doc,
                    fitScale = fit,
                    scale = state.canvasScale,
                    offsetX = state.canvasOffsetX,
                    offsetY = state.canvasOffsetY,
                    onViewport = vm::setViewport,
                    images = imageCache,
                    textMeasurer = textMeasurer,
                    selectedId = state.selectedId,
                    vm = vm
                )

                if (showLayers) {
                    LayersPanel(
                        doc = doc,
                        selectedId = state.selectedId,
                        vm = vm
                    )
                }

                state.selected?.let { selected ->
                    ElementPropsPanel(
                        element = selected,
                        vm = vm,
                        onDuplicate = vm::duplicateSelected,
                        onDelete = vm::deleteSelected
                    )
                }

                EditorAddBar(
                    onAddText = { textDraft = ""; showTextDialog = true },
                    onAddImage = {
                        pickImage.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    },
                    onAddShape = { showShapeMenu = !showShapeMenu },
                    onAddSticker = { emoji ->
                        val w = state.doc?.canvasWidth ?: 1080
                        vm.addElement(
                            DesignElement(
                                id = UUID.randomUUID().toString(),
                                type = ElementType.STICKER,
                                name = "Sticker $emoji",
                                x = 80f, y = 80f, width = 160f, height = 160f,
                                stickerEmoji = emoji
                            )
                        )
                    },
                    onBackground = vm::setBackground
                )
                if (showShapeMenu) {
                    Row(
                        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        listOf("Rectangle" to ElementType.RECT, "Ellipse" to ElementType.ELLIPSE).forEach { (label, type) ->
                            AssistChip(
                                onClick = {
                                    val w = doc.canvasWidth
                                    vm.addElement(
                                        DesignElement(
                                            id = UUID.randomUUID().toString(),
                                            type = type,
                                            name = label,
                                            x = 120f, y = 200f,
                                            width = w * 0.4f, height = w * 0.25f
                                        )
                                    )
                                    showShapeMenu = false
                                },
                                label = { Text(label) }
                            )
                        }
                    }
                }
                toast?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                    LaunchedEffect(it) {
                        kotlinx.coroutines.delay(2500)
                        toast = null
                    }
                }
            }
        }
    }

    // ── dialogs ──
    if (showRename) {
        NameEditorDialog(
            title = stringResource(R.string.rename),
            initial = renameValue,
            onDismiss = { showRename = false },
            onConfirm = {
                vm.renameProject(it)
                showRename = false
            }
        )
    }
    if (showTextDialog) {
        NameEditorDialog(
            title = stringResource(R.string.editor_add_text),
            initial = textDraft,
            multiline = true,
            onDismiss = { showTextDialog = false },
            onConfirm = { value ->
                showTextDialog = false
                val w = doc?.canvasWidth ?: 1080
                vm.addElement(
                    DesignElement(
                        id = UUID.randomUUID().toString(),
                        type = ElementType.TEXT,
                        name = value.take(18),
                        x = 80f, y = 160f,
                        width = w * 0.8f, height = 120f,
                        text = value, fontSize = 64f,
                        textColor = "#201B2C"
                    )
                )
            }
        )
    }
    if (showExport && doc != null) {
        ExportDialog(
            doc = doc,
            bytesFor = { uri -> byteCache[uri] },
            onDismiss = { showExport = false },
            onToast = { toast = it }
        )
    }
}

@Composable
private fun EditorTopBar(
    name: String,
    canUndo: Boolean,
    canRedo: Boolean,
    saving: Boolean,
    onRename: () -> Unit,
    onUndo: () -> Unit,
    onRedo: () -> Unit,
    onLayers: () -> Unit,
    onExport: () -> Unit,
    onBack: () -> Unit
) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconButton(onClick = onBack) { Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.close)) }
        Text(
            name,
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.weight(1f).clickable { onRename() },
            maxLines = 1
        )
        if (saving) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
        IconButton(onClick = onUndo, enabled = canUndo) {
            Icon(Icons.Filled.Undo, contentDescription = stringResource(R.string.editor_undo))
        }
        IconButton(onClick = onRedo, enabled = canRedo) {
            Icon(Icons.Filled.Redo, contentDescription = stringResource(R.string.editor_redo))
        }
        IconButton(onClick = onLayers) { Icon(Icons.Filled.Layers, contentDescription = stringResource(R.string.editor_layers)) }
        IconButton(onClick = onExport) { Icon(Icons.Filled.IosShare, contentDescription = stringResource(R.string.editor_export)) }
    }
}

/**
 * The interactive canvas. Screen pointer positions are converted to document
 * coordinates through the viewport transform; a drag starting on the selected
 * element's body/corner manipulates the element, otherwise it pans/zooms the view.
 */
@Composable
private fun CanvasViewport(
    doc: com.hairvision.app.domain.editor.DesignDocument,
    fitScale: Float,
    scale: Float,
    offsetX: Float,
    offsetY: Float,
    onViewport: (Float, Float, Float) -> Unit,
    images: androidx.compose.runtime.snapshots.SnapshotStateMap<String, ImageBitmap?>,
    textMeasurer: androidx.compose.ui.text.TextMeasurer,
    selectedId: String?,
    vm: EditorViewModel
) {
    val totalScale = fitScale * scale
    // keep images decoded for every image element in the doc
    doc.elements.filter { it.type == ElementType.IMAGE }.forEach { el ->
        if (!images.containsKey(el.imageUri)) {
            LaunchedEffect(el.imageUri) {
                images[el.imageUri] = ImageCache.decode(el.imageUri)
            }
        }
    }

    Box(
        Modifier.fillMaxWidth().height(340.dp).padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center
    ) {
        var gestureMode by remember { mutableStateOf("none") } // none|move|resize|rotate|view
        var gestureStartPointer by remember { mutableStateOf(Offset.Zero) }

        Canvas(
            Modifier
                .fillMaxSize()
                .pointerInput(doc.id, selectedId) {
                    detectTapGestures { tap ->
                        val docPoint = screenToDoc(tap, size, doc, totalScale, offsetX, offsetY)
                        val hit = vm.elementAt(docPoint.x, docPoint.y)
                        vm.select(hit?.id)
                    }
                }
                .pointerInput(doc.id, selectedId, scale, offsetX, offsetY) {
                    detectDragGestures(
                        onDragStart = { start ->
                            val docPoint = screenToDoc(start, size, doc, totalScale, offsetX, offsetY)
                            val sel = selectedId?.let { doc.elementById(it) }
                            val mode = when {
                                sel == null -> "view"
                                nearHandle(sel, docPoint, totalScale, size, doc, offsetX, offsetY) -> "resize"
                                inside(sel, docPoint) && !sel.locked -> "move"
                                else -> "view"
                            }
                            gestureMode = mode
                            gestureStartPointer = start
                            if (mode != "view") vm.beginGesture()
                        },
                        onDrag = { change, drag ->
                            change.consume()
                            val docPoint = screenToDoc(change.position, size, doc, totalScale, offsetX, offsetY)
                            when (gestureMode) {
                                "move" -> {
                                    val startDoc = screenToDoc(gestureStartPointer, size, doc, totalScale, offsetX, offsetY)
                                    val dx = docPoint.x - startDoc.x
                                    val dy = docPoint.y - startDoc.y
                                    vm.applyLiveTransform { d ->
                                        d.withElementUpdated(selectedId ?: return@applyLiveTransform d) { el ->
                                            el.copy(x = el.x + dx, y = el.y + dy)
                                        }
                                    }
                                }
                                "resize" -> {
                                    val sel = selectedId?.let { doc.elementById(it) } ?: return@detectDragGestures
                                    val resized = ElementGeometry.resizeByCorner(sel, 2, docPoint.x, docPoint.y)
                                    vm.applyLiveTransform { d -> d.withElementUpdated(sel.id) { resized } }
                                }
                                "view" -> {
                                    onViewport(scale, offsetX + drag.x, offsetY + drag.y)
                                }
                            }
                        },
                        onDragEnd = {
                            if (gestureMode != "view") vm.endGesture()
                            gestureMode = "none"
                        }
                    )
                }
                .pointerInput(doc.id) {
                    detectTransformGestures { _, _, zoom, _ ->
                        if (zoom != 1f) onViewport(scale * zoom, offsetX, offsetY)
                    }
                }
        ) {
            val w = doc.canvasWidth * totalScale
            val h = doc.canvasHeight * totalScale
            val origin = Offset(
                (size.width - w) / 2f + offsetX * totalScale / 2f,
                (size.height - h) / 2f + offsetY * totalScale / 2f
            )
            translate(origin.x, origin.y) {
                scale(totalScale, totalScale, pivot = Offset.Zero) {
                    drawRect(color = parseColorSafe(doc.background), size = Size(doc.canvasWidth.toFloat(), doc.canvasHeight.toFloat()))
                    with(CanvasRenderer) {
                        doc.elements.forEach { el ->
                            drawElement(el, images, textMeasurer)
                        }
                    }
                    // selection frame
                    val sel = selectedId?.let { doc.elementById(it) }
                    if (sel != null) {
                        rotate(sel.rotation, pivot = Offset(sel.x + sel.width / 2f, sel.y + sel.height / 2f)) {
                            drawRect(
                                color = Color(0xFF6941C6),
                                topLeft = Offset(sel.x, sel.y),
                                size = Size(sel.width, sel.height),
                                style = Stroke(width = 3f / totalScale, cap = StrokeCap.Round)
                            )
                            val handleR = 14f / totalScale
                            listOf(
                                Offset(sel.x, sel.y), Offset(sel.x + sel.width, sel.y),
                                Offset(sel.x + sel.width, sel.y + sel.height), Offset(sel.x, sel.y + sel.height)
                            ).forEach { c ->
                                drawCircle(Color.White, radius = handleR, center = c)
                                drawCircle(
                                    Color(0xFF6941C6), radius = handleR, center = c,
                                    style = Stroke(width = 3f / totalScale)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun screenToDoc(
    screen: Offset,
    viewSize: IntSize,
    doc: com.hairvision.app.domain.editor.DesignDocument,
    totalScale: Float,
    offsetX: Float,
    offsetY: Float
): Offset {
    val w = doc.canvasWidth * totalScale
    val h = doc.canvasHeight * totalScale
    val ox = (viewSize.width - w) / 2f + offsetX * totalScale / 2f
    val oy = (viewSize.height - h) / 2f + offsetY * totalScale / 2f
    return Offset((screen.x - ox) / totalScale, (screen.y - oy) / totalScale)
}

private fun inside(el: com.hairvision.app.domain.editor.DesignElement, p: Offset) =
    ElementGeometry.contains(el, p.x, p.y)

private fun nearHandle(
    el: com.hairvision.app.domain.editor.DesignElement,
    docPoint: Offset,
    totalScale: Float,
    viewSize: IntSize,
    doc: com.hairvision.app.domain.editor.DesignDocument,
    offsetX: Float,
    offsetY: Float
): Boolean {
    // corner 2 = bottom-right resize handle
    val (hx, hy) = ElementGeometry.handleCenter(el, 2)
    val w = doc.canvasWidth * totalScale
    val h = doc.canvasHeight * totalScale
    val ox = (viewSize.width - w) / 2f + offsetX * totalScale / 2f
    val oy = (viewSize.height - h) / 2f + offsetY * totalScale / 2f
    val handleScreen = Offset(ox + hx * totalScale, oy + hy * totalScale)
    // distance computed in doc space for stability
    val dx = docPoint.x - hx
    val dy = docPoint.y - hy
    return (dx * dx + dy * dy) < HANDLE_HIT_RADIUS * HANDLE_HIT_RADIUS / (totalScale * totalScale)
}

@Composable
private fun ElementPropsPanel(
    element: DesignElement,
    vm: EditorViewModel,
    onDuplicate: () -> Unit,
    onDelete: () -> Unit
) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp)
            .background(MaterialTheme.colorScheme.surfaceVariant, HvShapes.Card)
            .padding(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(element.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            IconButton(onClick = { vm.toggleLock(element.id) }) {
                Icon(
                    if (element.locked) Icons.Filled.Lock else Icons.Filled.LockOpen,
                    contentDescription = stringResource(R.string.editor_lock)
                )
            }
            IconButton(onClick = { vm.moveLayer(element.id, +1) }) {
                Icon(Icons.Filled.ArrowUpward, contentDescription = stringResource(R.string.editor_layer_up))
            }
            IconButton(onClick = { vm.moveLayer(element.id, -1) }) {
                Icon(Icons.Filled.ArrowDownward, contentDescription = stringResource(R.string.editor_layer_down))
            }
            IconButton(onClick = onDuplicate) { Icon(Icons.Filled.ContentCopy, contentDescription = stringResource(R.string.duplicate)) }
            IconButton(onClick = onDelete) {
                Icon(Icons.Filled.Delete, contentDescription = stringResource(R.string.delete),
                     tint = MaterialTheme.colorScheme.error)
            }
        }
        if (element.type == ElementType.TEXT) {
            Text("${stringResource(R.string.editor_font_size)} ${element.fontSize.toInt()}")
            Slider(
                value = element.fontSize.coerceIn(16f, 220f),
                onValueChange = { value ->
                    vm.beginGesture()
                    vm.applyLiveTransform { d -> d.withElementUpdated(element.id) { e -> e.copy(fontSize = value) } }
                    vm.endGesture()
                },
                valueRange = 16f..220f
            )
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(TextFamily.SANS, TextFamily.SERIF, TextFamily.MONO).forEach { family ->
                    FilterChip(
                        selected = element.fontFamily == family,
                        onClick = { vm.updateSelected { it.copy(fontFamily = family) } },
                        label = { Text(family.name.lowercase()) }
                    )
                }
                FilterChip(
                    selected = element.bold,
                    onClick = { vm.updateSelected { it.copy(bold = !it.bold) } },
                    label = { Text("B", fontWeight = androidx.compose.ui.text.font.FontWeight.Bold) }
                )
            }
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PALETTE.forEach { hex ->
                    Box(
                        Modifier.size(26.dp).background(parseColorSafe(hex), RoundedCornerShape(8.dp))
                            .border(2.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp))
                            .clickable { vm.updateSelected { it.copy(textColor = hex) } }
                    )
                }
            }
        } else if (element.type != ElementType.IMAGE) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                PALETTE.forEach { hex ->
                    Box(
                        Modifier.size(26.dp).background(parseColorSafe(hex), RoundedCornerShape(8.dp))
                            .border(2.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp))
                            .clickable { vm.updateSelected { it.copy(fillColor = hex) } }
                    )
                }
            }
        }
        Text(stringResource(R.string.editor_opacity) + " ${(element.opacity * 100).toInt()}%")
        Slider(
            value = element.opacity.coerceIn(0f, 1f),
            onValueChange = { value ->
                vm.beginGesture()
                vm.applyLiveTransform { d -> d.withElementUpdated(element.id) { e -> e.copy(opacity = value) } }
                vm.endGesture()
            },
            valueRange = 0.1f..1f
        )
        Text(stringResource(R.string.editor_rotation) + " ${element.rotation.toInt()}°")
        Slider(
            value = element.rotation.coerceIn(-180f, 180f),
            onValueChange = { value ->
                vm.beginGesture()
                vm.applyLiveTransform { d -> d.withElementUpdated(element.id) { e -> e.copy(rotation = value) } }
                vm.endGesture()
            },
            valueRange = -180f..180f
        )
    }
}

@Composable
private fun LayersPanel(
    doc: com.hairvision.app.domain.editor.DesignDocument,
    selectedId: String?,
    vm: EditorViewModel
) {
    var renameTarget by remember { mutableStateOf<String?>(null) }
    var renameValue by remember { mutableStateOf("") }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp)
            .background(MaterialTheme.colorScheme.surface, HvShapes.Card).padding(8.dp)
    ) {
        Text(stringResource(R.string.editor_layers), style = MaterialTheme.typography.titleMedium,
             modifier = Modifier.padding(bottom = 6.dp))
        // top layer first
        doc.elements.asReversed().forEach { el ->
            Row(
                Modifier.fillMaxWidth().clickable { vm.select(el.id) }
                    .background(
                        if (el.id == selectedId) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent,
                        RoundedCornerShape(8.dp)
                    )
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(el.name, style = MaterialTheme.typography.bodyMedium,
                     modifier = Modifier.weight(1f),
                     color = if (el.hidden) MaterialTheme.colorScheme.onSurfaceVariant
                     else MaterialTheme.colorScheme.onSurface)
                IconButton(onClick = { vm.renameLayer(el.id, el.name); renameTarget = el.id; renameValue = el.name }) {
                    Icon(Icons.Filled.Edit, contentDescription = stringResource(R.string.rename))
                }
                IconButton(onClick = { vm.toggleHidden(el.id) }) {
                    Icon(
                        if (el.hidden) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                        contentDescription = stringResource(R.string.editor_hide)
                    )
                }
                IconButton(onClick = { vm.toggleLock(el.id) }) {
                    Icon(
                        if (el.locked) Icons.Filled.Lock else Icons.Filled.LockOpen,
                        contentDescription = stringResource(R.string.editor_lock)
                    )
                }
                IconButton(onClick = { vm.moveLayer(el.id, +1) }) {
                    Icon(Icons.Filled.ArrowUpward, contentDescription = stringResource(R.string.editor_layer_up))
                }
                IconButton(onClick = { vm.moveLayer(el.id, -1) }) {
                    Icon(Icons.Filled.ArrowDownward, contentDescription = stringResource(R.string.editor_layer_down))
                }
            }
        }
        renameTarget?.let { id ->
            NameEditorDialog(
                title = stringResource(R.string.rename),
                initial = renameValue,
                onDismiss = { renameTarget = null },
                onConfirm = { value ->
                    vm.renameLayer(id, value)
                    renameTarget = null
                }
            )
        }
    }
}

@Composable
private fun EditorAddBar(
    onAddText: () -> Unit,
    onAddImage: () -> Unit,
    onAddShape: () -> Unit,
    onAddSticker: (String) -> Unit,
    onBackground: (String) -> Unit
) {
    Column(Modifier.fillMaxWidth().padding(8.dp)) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AssistChip(onClick = onAddText, label = { Text("＋ " + stringResource(R.string.editor_add_text)) })
            AssistChip(onClick = onAddImage, label = { Text("＋ " + stringResource(R.string.editor_add_image)) })
            AssistChip(onClick = onAddShape, label = { Text("＋ " + stringResource(R.string.editor_add_shape)) })
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.editor_bg), style = MaterialTheme.typography.labelMedium,
                 modifier = Modifier.align(Alignment.CenterVertically))
            BG_SWATCHES.forEach { hex ->
                Box(
                    Modifier.size(24.dp).background(parseColorSafe(hex), RoundedCornerShape(8.dp))
                        .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp))
                        .clickable { onBackground(hex) }
                )
            }
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            STICKERS.forEach { emoji ->
                Text(
                    emoji,
                    modifier = Modifier
                        .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(8.dp))
                        .clickable { onAddSticker(emoji) }
                        .padding(6.dp),
                    style = MaterialTheme.typography.titleMedium
                )
            }
        }
    }
}

@Composable
private fun ExportDialog(
    doc: com.hairvision.app.domain.editor.DesignDocument,
    bytesFor: (String) -> ByteArray?,
    onDismiss: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    var format by remember { mutableStateOf(MediaExporter.Format.PNG) }
    var quality by remember { mutableStateOf(95) }
    var exportScale by remember { mutableStateOf(1) }
    var busy by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.editor_export)) },
        text = {
            Column {
                Text(stringResource(R.string.editor_export_format))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = format == MediaExporter.Format.PNG,
                        onClick = { format = MediaExporter.Format.PNG },
                        label = { Text("PNG") }
                    )
                    FilterChip(
                        selected = format == MediaExporter.Format.JPEG,
                        onClick = { format = MediaExporter.Format.JPEG },
                        label = { Text("JPEG") }
                    )
                }
                if (format == MediaExporter.Format.JPEG) {
                    Text(stringResource(R.string.editor_export_quality) + " $quality")
                    Slider(value = quality.toFloat(), onValueChange = { quality = it.toInt() }, valueRange = 30f..100f)
                }
                Text(stringResource(R.string.editor_export_size) + " ${doc.canvasWidth * exportScale}×${doc.canvasHeight * exportScale}")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(1 to "1×", 2 to "2×").forEach { (s, label) ->
                        FilterChip(selected = exportScale == s, onClick = { exportScale = s }, label = { Text(label) })
                    }
                }
                Text(
                    stringResource(R.string.editor_export_note),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        },
        confirmButton = {
            if (busy) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            } else {
                TextButton(onClick = {
                    busy = true
                    kotlinx.coroutines.CoroutineScope(Dispatchers.IO).launch {
                        val bytes = doc.elements.mapNotNull { el -> el.imageUri }
                            .associateWith { uri -> bytesFor(uri) }
                            .filterValues { it != null }
                            .mapValues { it.value!! }
                        val bmp = BitmapExporter.render(context, doc, exportScale, bytes)
                        val name = "hairvision_${doc.id.take(8)}"
                        val result = MediaExporter.saveToGallery(context, bmp, name, format, quality)
                        withContext(Dispatchers.Main) {
                            busy = false
                            result.onSuccess { onToast(context.getString(R.string.export_saved)) }
                                .onFailure { onToast(context.getString(R.string.export_failed)) }
                            if (result.isSuccess) onDismiss()
                        }
                    }
                }) { Text(stringResource(R.string.editor_save_gallery)) }
            }
        },
        dismissButton = {
            TextButton(onClick = {
                busy = true
                kotlinx.coroutines.CoroutineScope(Dispatchers.IO).launch {
                    val bytes = doc.elements.mapNotNull { el -> el.imageUri }
                        .associateWith { uri -> bytesFor(uri) }
                        .filterValues { it != null }
                        .mapValues { it.value!! }
                    val bmp = BitmapExporter.render(context, doc, exportScale, bytes)
                    val name = "hairvision_${doc.id.take(8)}"
                    val intent = MediaExporter.shareIntent(context, bmp, name, format, quality)
                    withContext(Dispatchers.Main) {
                        busy = false
                        intent.onSuccess { context.startActivity(android.content.Intent.createChooser(it, null)) }
                            .onFailure { onToast(context.getString(R.string.export_failed)) }
                    }
                }
            }) { Text(stringResource(R.string.share)) }
        }
    )
}

@Composable
private fun NameEditorDialog(
    title: String,
    initial: String,
    multiline: Boolean = false,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit
) {
    var value by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            OutlinedTextField(
                value = value,
                onValueChange = { value = it },
                singleLine = !multiline,
                minLines = if (multiline) 2 else 1,
                modifier = Modifier.fillMaxWidth()
            )
        },
        confirmButton = {
            TextButton(onClick = { if (value.isNotBlank()) onConfirm(value.trim()) },
                       enabled = value.isNotBlank()) { Text(stringResource(R.string.save)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) }
        }
    )
}
