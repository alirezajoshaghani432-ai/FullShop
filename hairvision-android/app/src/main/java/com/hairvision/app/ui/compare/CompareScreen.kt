package com.hairvision.app.ui.compare

import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import androidx.navigation.NavHostController
import coil.compose.AsyncImage
import com.hairvision.app.core.designsystem.LoadingState
import com.hairvision.app.ui.editor.BitmapUtils
import com.hairvision.app.ui.editor.MediaExporter
import com.hairvision.app.core.designsystem.PrimaryButton
import com.hairvision.app.core.designsystem.SectionHeader
import com.hairvision.app.R
import com.hairvision.app.domain.model.GenerationJob
import com.hairvision.app.domain.repository.GenerationRepository

/**
 * Before & After comparison: draggable divider reveals the generated result
 * over the original. Pinch-to-zoom; download/share wired in Phase 3 polish.
 */
@Composable
fun CompareScreen(nav: NavHostController, vm: CompareViewModel = hiltViewModel()) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val history by vm.history.collectAsStateWithLifecycle(initialValue = emptyList())
    val job: GenerationJob? = history.firstOrNull { it.id == vm.jobId && it.resultImageUrl != null }
    val resultBitmap = job?.resultImageUrl
    val scope = androidx.compose.runtime.rememberCoroutineScope()

    Column(Modifier.fillMaxSize()) {
        SectionHeader(stringResource(R.string.compare))

    if (job == null) {
        LoadingState(message = stringResource(R.string.generating))
        return@Column
    }

    val split = remember { mutableFloatStateOf(0.5f) }
    val zoom = remember { mutableFloatStateOf(1f) }

    Box(
        Modifier
            .weight(1f, fill = false)
            .fillMaxWidth()
            .padding(16.dp)
            .pointerInput(Unit) {
                detectTransformGestures { _, _, gestureZoom, _ ->
                    zoom.value = (zoom.value * gestureZoom).coerceIn(1f, 3f)
                }
            }
    ) {
        AsyncImage(
            model = job.originalImageUrl,
            contentDescription = "Original",
            modifier = Modifier
                .fillMaxWidth()
                .height(420.dp)
                .graphicsLayer { scaleX = zoom.value; scaleY = zoom.value },
            contentScale = ContentScale.Crop
        )

        // Generated image occupies the LEFT fraction of the split.
        BoxWithConstraints(Modifier.fillMaxWidth().height(420.dp)) {
            AsyncImage(
                model = job.resultImageUrl,
                contentDescription = "Generated",
                modifier = Modifier
                    .width(maxWidth * split.value)
                    .fillMaxHeight()
                    .graphicsLayer { scaleX = zoom.value; scaleY = zoom.value },
                contentScale = ContentScale.Crop
            )
        }

        Text(
            "Before",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.align(Alignment.BottomEnd).padding(10.dp)
        )
        Text(
            "After",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.align(Alignment.BottomStart).padding(10.dp)
        )
    }

    Slider(
        value = split.value,
        onValueChange = { split.value = it },
        modifier = Modifier.padding(horizontal = 24.dp)
    )
    Text(
        stringResource(R.string.cd_compare_slider),
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 24.dp)
    )
    var toastMsg by remember { mutableStateOf<String?>(null) }
    toastMsg?.let {
        Text(it, style = MaterialTheme.typography.labelMedium,
             color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(horizontal = 24.dp))
    }
    Row(Modifier.padding(20.dp)) {
        PrimaryButton(
            text = stringResource(R.string.save),
            onClick = {
                val url = resultBitmap
                if (url == null) {
                    toastMsg = context.getString(R.string.export_failed)
                } else {
                    scope.launch {
                        val bmp = BitmapUtils.fromUrl(url)
                        if (bmp == null) {
                            toastMsg = context.getString(R.string.export_failed)
                        } else {
                            MediaExporter.saveToGallery(context, bmp,
                                "hairvision_${job.id.take(8)}", MediaExporter.Format.JPEG, 95)
                                .onSuccess { toastMsg = context.getString(R.string.export_saved) }
                                .onFailure { toastMsg = context.getString(R.string.export_failed) }
                        }
                    }
                }
            },
            modifier = Modifier.weight(1f)
        )
        Spacer(Modifier.padding(6.dp))
        PrimaryButton(
            text = stringResource(R.string.share),
            onClick = {
                val url = resultBitmap
                if (url == null) {
                    toastMsg = context.getString(R.string.export_failed)
                } else {
                    scope.launch {
                        BitmapUtils.fromUrl(url)?.let { bmp ->
                            MediaExporter.shareIntent(context, bmp,
                                "hairvision_${job.id.take(8)}", MediaExporter.Format.JPEG, 95)
                                .onSuccess {
                                    context.startActivity(Intent.createChooser(it, null))
                                }
                                .onFailure { toastMsg = context.getString(R.string.export_failed) }
                        } ?: run { toastMsg = context.getString(R.string.export_failed) }
                    }
                }
            },
            modifier = Modifier.weight(1f)
        )
    }

    }
}
