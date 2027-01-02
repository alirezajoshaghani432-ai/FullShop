package com.hairvision.app.ui.home

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.navigation.NavHostController
import coil.compose.AsyncImage
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.HvShapes
import com.hairvision.app.core.designsystem.LoadingState
import com.hairvision.app.core.designsystem.PrimaryButton
import com.hairvision.app.core.designsystem.SectionHeader
import com.hairvision.app.core.navigation.Routes
import com.hairvision.app.domain.model.Banner
import com.hairvision.app.domain.model.Hairstyle
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.ui.graphics.vector.ImageVector

/**
 * Home dashboard. Sections and their order come from the CMS remote config
 * (admin dashboard publishes them — no app update needed).
 */
@Composable
fun HomeScreen(nav: NavHostController, vm: HomeViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val favorites by vm.favorites.collectAsStateWithLifecycle()

    if (state.loading) {
        LoadingState(message = "")
        return
    }

    LazyColumn(Modifier.fillMaxSize()) {
        item {
            Column(Modifier.padding(20.dp)) {
                Text(
                    stringResource(R.string.app_name),
                    style = MaterialTheme.typography.displaySmall
                )
                Text(
                    "Find the hairstyle that fits your face.",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(14.dp))
                PrimaryButton(
                    text = stringResource(R.string.try_new_hairstyle),
                    onClick = { nav.navigate(Routes.STUDIO) },
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        if (state.banners.isNotEmpty()) {
            item {
                LazyRow(
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 20.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(state.banners.size) { i -> BannerCard(state.banners[i]) { banner ->
                        banner.targetRoute?.let { nav.navigate(it) }
                    } }
                }
            }
        }

        item { CreateActionsRow(nav) }
        item { SectionHeader(stringResource(R.string.trending)) }
        item { HairstyleRow(state.trending, favorites, nav) }

        item { SectionHeader(stringResource(R.string.popular_men)) }
        item { HairstyleRow(state.menPicks, favorites, nav) }

        item { SectionHeader(stringResource(R.string.popular_women)) }
        item { HairstyleRow(state.womenPicks, favorites, nav) }

        item { Spacer(Modifier.height(32.dp)) }
    }
}

@Composable
private fun HairstyleRow(items: List<Hairstyle>, favorites: Set<String>, nav: NavHostController) {
    LazyRow(
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        items(items.size) { i ->
            val style = items[i]
            Card(
                shape = HvShapes.Card,
                onClick = { nav.navigate(Routes.EXPLORE) },
                modifier = Modifier.width(168.dp)
            ) {
                AsyncImage(
                    model = style.imageUrl,
                    contentDescription = style.name,
                    modifier = Modifier.fillMaxWidth().height(180.dp).clip(RoundedCornerShape(20.dp)),
                    contentScale = ContentScale.Crop
                )
                Column(Modifier.padding(12.dp)) {
                    Text(style.name, style = MaterialTheme.typography.titleMedium, maxLines = 1)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            Icons.Filled.Favorite,
                            contentDescription = null,
                            tint = if (style.id in favorites) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            "${style.popularity} ★",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun BannerCard(banner: Banner, onClick: (Banner) -> Unit) {
    Card(shape = HvShapes.Card, onClick = { onClick(banner) }, modifier = Modifier.width(280.dp)) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(110.dp)
                .background(MaterialTheme.colorScheme.surfaceVariant)
        ) {
            if (!banner.imageUrl.isNullOrBlank()) {
                AsyncImage(banner.imageUrl, contentDescription = banner.title,
                    modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            }
            Column(Modifier.padding(14.dp)) {
                Text(banner.title, style = MaterialTheme.typography.titleMedium, color = Color.White)
                banner.subtitle?.let {
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = Color.White)
                }
            }
        }
    }
}

/** Canva-style quick-start: blank design, templates, AI studio. */
@Composable
private fun CreateActionsRow(nav: NavHostController) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        ActionCard(
            label = stringResource(R.string.editor_new_design),
            icon = Icons.Filled.Add,
            bg = com.hairvision.app.core.designsystem.HvColors.Primary,
            fg = androidx.compose.ui.graphics.Color.White,
            modifier = Modifier.weight(1f),
            onClick = { nav.navigate(com.hairvision.app.core.navigation.Routes.editor("new")) }
        )
        ActionCard(
            label = stringResource(R.string.templates),
            icon = Icons.Filled.Layers,
            bg = com.hairvision.app.core.designsystem.HvColors.Lavender,
            fg = com.hairvision.app.core.designsystem.HvColors.TextDark,
            modifier = Modifier.weight(1f),
            onClick = { nav.navigate(com.hairvision.app.core.navigation.Routes.TEMPLATES) }
        )
        ActionCard(
            label = stringResource(R.string.studio),
            icon = Icons.Filled.AutoAwesome,
            bg = com.hairvision.app.core.designsystem.HvColors.Pink,
            fg = com.hairvision.app.core.designsystem.HvColors.TextDark,
            modifier = Modifier.weight(1f),
            onClick = { nav.navigate(com.hairvision.app.core.navigation.Routes.STUDIO) }
        )
    }
}

@Composable
private fun ActionCard(
    label: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    bg: androidx.compose.ui.graphics.Color,
    fg: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Column(
        modifier
            .height(92.dp)
            .clip(com.hairvision.app.core.designsystem.HvShapes.Card)
            .background(bg)
            .clickable { onClick() }
            .padding(12.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Icon(icon, contentDescription = null, tint = fg)
        Text(label, style = MaterialTheme.typography.labelLarge, color = fg, maxLines = 2)
    }
}
