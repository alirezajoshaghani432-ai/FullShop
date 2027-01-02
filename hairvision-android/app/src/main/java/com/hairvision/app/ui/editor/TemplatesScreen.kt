package com.hairvision.app.ui.editor

import androidx.compose.foundation.background
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Layers
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.NavHostController
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.EmptyState
import com.hairvision.app.core.designsystem.SectionHeader
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject

@HiltViewModel
class TemplatesViewModel @Inject constructor(
    private val repository: TemplatesRepository
) : ViewModel() {
    private val _templates = mutableStateOf(repository.all())
    val templates: List<TemplateDef> get() = _templates.value

    fun open(nav: NavHostController, templateId: String) {
        // navigation happens with the template id — the editor instantiates a copy
        nav.navigate("editor/$templateId")
    }
}

private val CATEGORY_LABELS = listOf(
    "men_hair", "women_hair", "hair_color", "beard", "makeup",
    "beauty", "social_post", "salon_ad", "before_after"
)

/** Template gallery (Phase 7 §4) — nine categories, fully editable copies. */
@Composable
fun TemplatesScreen(nav: NavHostController, vm: TemplatesViewModel = hiltViewModel()) {
    var selectedCategory by remember { mutableStateOf<String?>(null) }
    val templates = vm.templates

    Column(Modifier.fillMaxSize()) {
        SectionHeader(stringResource(R.string.templates))

        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = selectedCategory == null,
                onClick = { selectedCategory = null },
                label = { Text("All") }
            )
            CATEGORY_LABELS.forEach { cat ->
                FilterChip(
                    selected = selectedCategory == cat,
                    onClick = { selectedCategory = cat },
                    label = { Text(categoryLabel(cat)) }
                )
            }
        }

        val shown = templates.filter { selectedCategory == null || it.category == selectedCategory }
        if (shown.isEmpty()) {
            EmptyState(
                icon = androidx.compose.material.icons.Icons.Filled.Layers,
                title = stringResource(R.string.templates),
                body = null
            )
            return@Column
        }

        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            items(shown, key = { it.id }) { template ->
                Card(
                    shape = RoundedCornerShape(16.dp),
                    onClick = { vm.open(nav, template.id) },
                    modifier = Modifier.fillMaxWidth().height(220.dp)
                ) {
                    // mini preview rendered from the template's own document
                    Box(
                        Modifier.fillMaxSize()
                            .background(parseColorSafe(template.document.background))
                            .clickable { vm.open(nav, template.id) }
                    ) {
                        template.document.elements.filter { it.type == com.hairvision.app.domain.editor.ElementType.TEXT }
                            .take(3)
                            .forEach { el ->
                                Text(
                                    el.text.replace("\n", " "),
                                    color = parseColorSafe(el.textColor),
                                    fontSize = androidx.compose.ui.unit.TextUnit(
                                        (el.fontSize * 0.22f).coerceAtLeast(6f),
                                        androidx.compose.ui.unit.TextUnitType.Sp
                                    ),
                                    maxLines = 1,
                                    modifier = Modifier
                                        .align(Alignment.TopStart)
                                        .padding(
                                            start = (el.x / 46).dp,
                                            top = ((el.y / template.document.canvasHeight) * 140).dp
                                        )
                                )
                            }
                        Text(
                            template.title,
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.align(Alignment.BottomStart).padding(10.dp)
                                .background(
                                    MaterialTheme.colorScheme.surface.copy(alpha = 0.85f),
                                    RoundedCornerShape(8.dp)
                                )
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun categoryLabel(key: String): String = when (key) {
    "men_hair" -> stringResource(R.string.cat_men_hair)
    "women_hair" -> stringResource(R.string.cat_women_hair)
    "hair_color" -> stringResource(R.string.cat_hair_color)
    "beard" -> stringResource(R.string.cat_beard)
    "makeup" -> stringResource(R.string.cat_makeup)
    "beauty" -> stringResource(R.string.cat_beauty)
    "social_post" -> stringResource(R.string.cat_social_post)
    "salon_ad" -> stringResource(R.string.cat_salon_ad)
    "before_after" -> stringResource(R.string.cat_before_after)
    else -> key
}
