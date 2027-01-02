package com.hairvision.app

import com.hairvision.app.data.remote.dto.CollectionDto
import com.hairvision.app.data.remote.dto.PagedProjectsDto
import com.hairvision.app.data.remote.dto.ProjectDetailDto
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Phase 6 workspace/collection wire models must decode the exact backend contract.
 * Real JVM unit tests — run in `gradle :app:testDebugUnitTest`.
 */
class WorkspaceDtoParsingTest {

    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    @Test
    fun `project dto decodes snake_case fields`() {
        val payload = """
            {"id":"p1","name":"Wedding shoot","folder_id":"f1",
             "cover_image_key":"results/x.jpg","updated_at":"2026-12-05T10:00:00+00:00",
             "asset_count":4,"deleted":false,"unknown_future_field":true}
        """.trimIndent()
        val dto = json.decodeFromString(
            PagedProjectsDto.serializer(), """{"items":[$payload]}"""
        ).items.first()
        assertEquals("p1", dto.id)
        assertEquals("Wedding shoot", dto.name)
        assertEquals("f1", dto.folderId)
        assertEquals(4, dto.assetCount)
        assertEquals(false, dto.deleted)
    }

    @Test
    fun `paged projects decode with defaults`() {
        val dto = json.decodeFromString(
            PagedProjectsDto.serializer(),
            """{"items":[{"id":"a","name":"A","updated_at":"2026-12-05T10:00:00+00:00"}],"page":1,"pages":1,"total":1}"""
        )
        assertEquals(1, dto.items.size)
        assertNull(dto.items.first().folderId)
        assertEquals(0, dto.items.first().assetCount)
    }

    @Test
    fun `project detail decodes asset list`() {
        val payload = """
            {"id":"p1","name":"P","updated_at":"2026-12-05T10:00:00+00:00",
             "assets":[{"id":"as1","kind":"result","image_key":"results/r1.jpg",
                        "job_id":"j1","hairstyle_id":"hs_001","meta":{"status":"completed"},
                        "created_at":"2026-12-05T10:01:00+00:00"}]}
        """.trimIndent()
        val dto = json.decodeFromString(ProjectDetailDto.serializer(), payload)
        assertEquals(1, dto.assets.size)
        assertEquals("result", dto.assets.first().kind)
        assertEquals("results/r1.jpg", dto.assets.first().imageKey)
        assertEquals("hs_001", dto.assets.first().hairstyleId)
    }

    @Test
    fun `collection decodes localized title and preview styles`() {
        val payload = """
            {"id":"c1","title":"Trending Waves","subtitle":"Editor picks","tag":"trending",
             "style_count":3,"styles":[{"id":"hs_001","name":"Classic Fade",
             "image_url":null,"popularity":95}]}
        """.trimIndent()
        val dto = json.decodeFromString(CollectionDto.serializer(), payload)
        assertEquals("trending", dto.tag)
        assertEquals(1, dto.styles.size)
        assertEquals("Classic Fade", dto.styles.first().name)
        assertNull(dto.styles.first().imageUrl)
    }
}
