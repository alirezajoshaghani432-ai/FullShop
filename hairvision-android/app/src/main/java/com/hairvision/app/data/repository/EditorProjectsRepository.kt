package com.hairvision.app.data.repository

import com.hairvision.app.data.local.EditorProjectDao
import com.hairvision.app.data.local.EditorProjectEntity
import com.hairvision.app.domain.editor.DesignDocument
import com.hairvision.app.domain.editor.DesignDocumentCodec
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Local-first storage for design projects. The document survives process death
 * and app restarts (Room); corrupt rows surface as null instead of crashing.
 */
@Singleton
class EditorProjectsRepository @Inject constructor(
    private val dao: EditorProjectDao
) {
    fun activeProjects(): Flow<List<EditorProjectEntity>> = dao.allActive()
    fun trashedProjects(): Flow<List<EditorProjectEntity>> = dao.trashed()
    fun search(q: String): Flow<List<EditorProjectEntity>> = dao.search(q)

    suspend fun load(projectId: String): DesignDocument? =
        dao.byId(projectId)?.let { DesignDocumentCodec.decode(it.docJson) }

    suspend fun save(doc: DesignDocument) {
        dao.upsert(
            EditorProjectEntity(
                id = doc.id, name = doc.name,
                canvasWidth = doc.canvasWidth, canvasHeight = doc.canvasHeight,
                background = doc.background, docJson = DesignDocumentCodec.encode(doc),
                createdAt = isoToMillis(doc.createdAtIso), updatedAt = isoToMillis(doc.updatedAtIso),
                deletedAt = null
            )
        )
    }

    suspend fun softDelete(projectId: String) = dao.softDelete(projectId, System.currentTimeMillis())
    suspend fun restore(projectId: String) = dao.restore(projectId)
    suspend fun hardDelete(projectId: String) = dao.hardDelete(projectId)

    private fun isoToMillis(iso: String): Long = runCatching {
        java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli()
    }.getOrElse { System.currentTimeMillis() }
}

/** Rows → UI model for dashboards (no doc parsing needed for the list). */
data class EditorProjectSummary(
    val id: String,
    val name: String,
    val updatedAt: Long,
    val canvasWidth: Int,
    val canvasHeight: Int,
    val background: String
)

fun List<EditorProjectEntity>.toSummaries(): List<EditorProjectSummary> = map {
    EditorProjectSummary(it.id, it.name, it.updatedAt, it.canvasWidth, it.canvasHeight, it.background)
}

fun Flow<List<EditorProjectEntity>>.summaries(): Flow<List<EditorProjectSummary>> = map { it.toSummaries() }
