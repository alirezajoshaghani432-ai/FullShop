package com.hairvision.app.ui.creations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Image
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import coil.compose.AsyncImage
import com.hairvision.app.core.designsystem.EmptyState
import com.hairvision.app.core.designsystem.HvShapes
import com.hairvision.app.core.navigation.Routes
import com.hairvision.app.R
import com.hairvision.app.domain.model.GenerationJob
import com.hairvision.app.domain.repository.GenerationRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import javax.inject.Inject

/** My Creations — personal gallery of successful generations. */
@HiltViewModel
class CreationsViewModel @Inject constructor(
    generations: GenerationRepository
) : ViewModel() {
    val jobs: StateFlow<List<GenerationJob>> = generations.history()
        .map { it.sortedByDescending { job -> job.createdAtIso } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
}

@Composable
fun CreationsScreen(nav: NavHostController, vm: CreationsViewModel = hiltViewModel()) {
    val jobs by vm.jobs.collectAsStateWithLifecycle()
    val formatter = DateTimeFormatter.ofPattern("MMM d, yyyy").withZone(ZoneId.systemDefault())

    Column(Modifier.fillMaxSize()) {
        SectionHeaderTitle(stringResource(R.string.creations))

        if (jobs.isEmpty()) {
            EmptyState(
                icon = Icons.Filled.Image,
                title = "No looks yet",
                body = "Generate your first transformation in the Studio."
            )
            return@Column
        }

        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(20.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            items(jobs, key = { it.id }) { job ->
                Card(
                    shape = HvShapes.Card,
                    onClick = { nav.navigate(Routes.compare(job.id)) },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    AsyncImage(
                        model = job.resultImageUrl,
                        contentDescription = "Created look",
                        modifier = Modifier.fillMaxWidth().height(180.dp).clip(HvShapes.Card),
                        contentScale = ContentScale.Crop
                    )
                    Text(
                        runCatching {
                            formatter.format(Instant.parse(job.createdAtIso))
                        }.getOrDefault(""),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun SectionHeaderTitle(title: String) {
    Text(title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(20.dp))
}
