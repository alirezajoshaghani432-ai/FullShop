package com.hairvision.app.ui.studio

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import coil.compose.AsyncImage
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.EmptyState
import com.hairvision.app.core.designsystem.ErrorState
import com.hairvision.app.core.designsystem.GhostButton
import com.hairvision.app.core.designsystem.HvShapes
import com.hairvision.app.core.designsystem.PrimaryButton
import com.hairvision.app.core.designsystem.SectionHeader
import com.hairvision.app.core.navigation.Routes
import com.hairvision.app.domain.model.GenerationJob

/**
 * AI Studio — the centerpiece.
 * Steps: photo pick (on-device validation) → style + color selection →
 * generation with live progress → success (compare) / failure (honest error).
 */
@Composable
fun StudioScreen(nav: NavHostController, vm: StudioViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val pickMedia = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            val (mime, size, w, h) = vm.readMetadata(uri)
            vm.onPhotoPicked(uri, mime, size, w, h)
        }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Text(
            stringResource(R.string.studio),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.padding(20.dp)
        )

        when (state.step) {
            StudioViewModel.Step.PICK_PHOTO -> {
                val validationError = state.validationError
                if (validationError != null) {
                    Text(
                        validationError,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(horizontal = 20.dp)
                    )
                }
                EmptyState(
                    icon = Icons.Filled.PhotoCamera,
                    title = stringResource(R.string.cd_photo_upload),
                    body = "Front-facing, good lighting, hair visible.",
                    modifier = Modifier.weight(1f)
                )
                PrimaryButton(
                    text = "Choose photo",
                    onClick = {
                        pickMedia.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    },
                    modifier = Modifier.fillMaxWidth().padding(20.dp)
                )
            }

            StudioViewModel.Step.SELECT_STYLE, StudioViewModel.Step.GENERATING -> {
                Box(Modifier.padding(horizontal = 20.dp)) {
                    AsyncImage(
                        model = state.photoUri,
                        contentDescription = null,
                        modifier = Modifier.fillMaxWidth().height(300.dp).clip(HvShapes.Card),
                        contentScale = ContentScale.Crop
                    )
                }
                GhostButton(text = stringResource(R.string.retake), onClick = { vm.retake() }, modifier = Modifier.padding(20.dp))

                SectionHeader("Hair color")
                LazyRow(
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 20.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(vm.colors.size) { i ->
                        val option = vm.colors[i]
                        val selected = state.selectedColorId == option.id
                        val color = Color(android.graphics.Color.parseColor(option.hex))
                        Box(
                            Modifier
                                .size(44.dp)
                                .clip(CircleShape)
                                .background(color)
                                .border(
                                    width = if (selected) 3.dp else 1.dp,
                                    color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
                                    shape = CircleShape
                                )
                                .clickable { vm.selectColor(if (selected) null else option.id) },
                            contentAlignment = Alignment.Center
                        ) {
                            if (selected) Icon(Icons.Filled.CheckCircle, contentDescription = option.name, tint = Color.White)
                        }
                    }
                }

                SectionHeader("Hairstyle")
                LazyVerticalGrid(
                    columns = GridCells.Fixed(3),
                    modifier = Modifier.height(360.dp).padding(horizontal = 20.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(state.styles, key = { it.id }) { style ->
                        val selected = state.selectedHairstyleId == style.id
                        Box(
                            Modifier
                                .height(130.dp)
                                .clip(HvShapes.Card)
                                .border(
                                    width = if (selected) 2.5.dp else 0.dp,
                                    color = MaterialTheme.colorScheme.primary,
                                    shape = HvShapes.Card
                                )
                                .clickable { vm.selectHairstyle(style.id) }
                        ) {
                            AsyncImage(
                                model = style.imageUrl,
                                contentDescription = style.name,
                                modifier = Modifier.fillMaxSize(),
                                contentScale = ContentScale.Crop
                            )
                            if (selected) {
                                Icon(
                                    Icons.Filled.CheckCircle,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.align(Alignment.TopEnd).padding(8.dp)
                                )
                            }
                            Text(
                                style.name,
                                style = MaterialTheme.typography.labelMedium,
                                color = Color.White,
                                modifier = Modifier.align(Alignment.BottomStart).padding(8.dp)
                            )
                        }
                    }
                }

                if (state.step == StudioViewModel.Step.GENERATING) {
                    Text(
                        when (state.job?.status) {
                            GenerationJob.Status.QUEUED -> "Queued…"
                            GenerationJob.Status.PROCESSING -> "Generating…"
                            else -> stringResource(R.string.generating)
                        },
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.padding(20.dp)
                    )
                    GhostButton(
                        text = stringResource(R.string.cancel),
                        onClick = { vm.cancel() },
                        modifier = Modifier.padding(horizontal = 20.dp)
                    )
                    Spacer(Modifier.height(20.dp))
                } else {
                    PrimaryButton(
                        text = stringResource(R.string.generate),
                        onClick = { vm.generate { job -> nav.navigate(Routes.compare(job.id)) } },
                        enabled = state.selectedHairstyleId != null,
                        modifier = Modifier.fillMaxWidth().padding(20.dp)
                    )
                }
            }

            StudioViewModel.Step.DONE -> { /* navigated to compare */ }

            StudioViewModel.Step.FAILED -> {
                ErrorState(
                    title = if (state.quotaBlocked) stringResource(R.string.error_quota) else "Generation failed",
                    body = if (!state.quotaBlocked) state.error else null,
                    onRetry = { vm.retake() },
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }
}
