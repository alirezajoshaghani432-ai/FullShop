package com.hairvision.app.data.local

import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * Editor projects (Phase 7). The full design document is persisted as JSON in
 * `docJson`; the indexed columns power the dashboard (name, dates, trash).
 * Local-first: survives app restarts and offline use; backend sync stays optional.
 */
@Entity(tableName = "editor_projects", indices = [androidx.room.Index("updatedAt")])
data class EditorProjectEntity(
    @PrimaryKey val id: String,
    val name: String,
    val canvasWidth: Int,
    val canvasHeight: Int,
    val background: String,
    val docJson: String,
    val createdAt: Long,
    val updatedAt: Long,
    val deletedAt: Long?
)

@Dao
interface EditorProjectDao {
    @Upsert
    suspend fun upsert(item: EditorProjectEntity)

    @Query("SELECT * FROM editor_projects WHERE deletedAt IS NULL ORDER BY updatedAt DESC")
    fun allActive(): Flow<List<EditorProjectEntity>>

    @Query("SELECT * FROM editor_projects WHERE deletedAt IS NOT NULL ORDER BY updatedAt DESC")
    fun trashed(): Flow<List<EditorProjectEntity>>

    @Query("SELECT * FROM editor_projects WHERE deletedAt IS NULL AND name LIKE '%' || :q || '%' ORDER BY updatedAt DESC")
    fun search(q: String): Flow<List<EditorProjectEntity>>

    @Query("SELECT * FROM editor_projects WHERE id = :id")
    suspend fun byId(id: String): EditorProjectEntity?

    @Query("UPDATE editor_projects SET deletedAt = :deletedAt WHERE id = :id")
    suspend fun softDelete(id: String, deletedAt: Long)

    @Query("UPDATE editor_projects SET deletedAt = NULL WHERE id = :id")
    suspend fun restore(id: String)

    @Query("DELETE FROM editor_projects WHERE id = :id")
    suspend fun hardDelete(id: String)
}
