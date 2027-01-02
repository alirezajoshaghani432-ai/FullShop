package com.hairvision.app.ui.explore

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.paging.compose.collectAsLazyPagingItems
import androidx.navigation.NavHostController
import coil.compose.AsyncImage
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.SectionHeader
import com.hairvision.app.core.navigation.Routes

/** Discovery: masonry-like grid (2 columns), search, gender chips, favorites. */
@Composable
fun ExploreScreen(nav: NavHostController, vm: ExploreViewModel = hiltViewModel()) {
    val filters by vm.filters.collectAsStateWithLifecycle()
    val pages = vm.pages.collectAsLazyPagingItems()
    val favorites by vm.favorites.collectAsStateWithLifecycle(initialValue = emptySet())

    Column(Modifier.fillMaxSize()) {
        SectionHeader(stringResource(R.string.explore))
        OutlinedTextField(
            value = filters.query,
            onValueChange = vm::setQuery,
            placeholder = { Text("Search styles, tags…") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp)
        )
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            listOf(null to "All", "men" to "Men", "women" to "Women", "unisex" to "Unisex").forEach { (value, label) ->
                FilterChip(
                    selected = filters.gender == value,
                    onClick = { vm.setGender(value) },
                    label = { Text(label) }
                )
            }
        }

        when {
            pages.loadState.refresh is androidx.paging.LoadState.Loading ->
                Text("Loading…", Modifier.padding(20.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
            pages.itemCount == 0 -> Text(
                "Nothing found — try another search.",
                Modifier.padding(20.dp),
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            else -> LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(20.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                items(pages.itemCount) { index ->
                    val style = pages[index] ?: return@items
                    Column(Modifier.clip(RoundedCornerShape(16.dp))) {
                        Box {
                            AsyncImage(
                                model = style.imageUrl,
                                contentDescription = style.name,
                                modifier = Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(16.dp)),
                                contentScale = ContentScale.Crop
                            )
                            Icon(
                                if (style.id in favorites) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
                                contentDescription = "favorite",
                                tint = if (style.id in favorites) MaterialTheme.colorScheme.tertiary else Color.White,
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .padding(8.dp)
                                    .size(22.dp)
                                    .clickable { vm.toggleFavorite(style.id) }
                            )
                        }
                        Text(style.name, style = MaterialTheme.typography.titleMedium, maxLines = 1)
                        Text(
                            "${style.category} · ${style.length}",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}
