package com.hairvision.app.ui.editor

import android.content.Context
import com.hairvision.app.domain.editor.DesignDocument
import com.hairvision.app.domain.editor.DesignDocumentCodec
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.OffsetDateTime
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Design templates (Phase 7 §4) — real, local, JSON-defined presets across the
 * nine requested categories. Selecting one opens the editor with an editable
 * copy of the document. No fake previews: cards render the template's own
 * background + text content.
 */
enum class TemplateCategory(val key: String) {
    MEN_HAIR("men_hair"),
    WOMEN_HAIR("women_hair"),
    HAIR_COLOR("hair_color"),
    BEARD("beard"),
    MAKEUP("makeup"),
    BEAUTY("beauty"),
    SOCIAL_POST("social_post"),
    SALON_AD("salon_ad"),
    BEFORE_AFTER("before_after")
}

@Serializable
data class TemplateDef(
    val id: String,
    val category: String,
    val title: String,
    val titleFa: String = "",
    val document: DesignDocument
)

@Singleton
class TemplatesRepository @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private val json = Json { ignoreUnknownKeys = true }

    fun all(): List<TemplateDef> {
        val raw = runCatching {
            context.assets.open("design_templates.json").bufferedReader().use { it.readText() }
        }.getOrNull() ?: return emptyList()
        return runCatching {
            json.decodeFromString(TemplatesFile.serializer(), raw).templates
        }.getOrDefault(emptyList())
    }

    fun byCategory(): Map<String, List<TemplateDef>> = all().groupBy { it.category }

    /** New editable project from a template (fresh id/dates — never shares state). */
    fun instantiate(templateId: String): DesignDocument? =
        all().firstOrNull { it.id == templateId }?.document?.let { doc ->
            val now = OffsetDateTime.now().toString()
            doc.copy(
                id = UUID.randomUUID().toString(),
                name = doc.name.ifBlank { doc.name },
                createdAtIso = now,
                updatedAtIso = now
            )
        }

    @Serializable
    private data class TemplatesFile(val templates: List<TemplateDef> = emptyList())
}
