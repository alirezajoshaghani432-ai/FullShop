package com.hairvision.app.data.local

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

/**
 * Room cache — offline-friendly navigation and the local gallery.
 * Face photos themselves are NOT stored here (privacy); only metadata + remote URLs.
 */
@Entity(tableName = "hairstyles")
data class HairstyleEntity(
    @PrimaryKey val id: String,
    val name: String,
    val nameFa: String?,
    val gender: String,
    val category: String,
    val length: String,
    val imageUrl: String,
    val popularity: Int,
    val featured: Boolean,
    val premiumOnly: Boolean,
    val tagsJson: String,
    val cachedAt: Long
)

@Entity(tableName = "generations")
data class GenerationEntity(
    @PrimaryKey val id: String,
    val hairstyleId: String,
    val hairColorId: String?,
    val status: String,
    val originalImageUrl: String?,
    val resultImageUrl: String?,
    val creditsSpent: Int,
    val favorite: Boolean,
    val createdAtIso: String,
    val failureReason: String?
)

@Entity(tableName = "favorites")
data class FavoriteEntity(
    @PrimaryKey val hairstyleId: String,
    val createdAtIso: String
)

@Dao
interface HairstyleDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<HairstyleEntity>)

    @Query("SELECT * FROM hairstyles ORDER BY popularity DESC")
    fun all(): Flow<List<HairstyleEntity>>

    @Query("SELECT * FROM hairstyles WHERE id = :id")
    suspend fun byId(id: String): HairstyleEntity?

    @Query("SELECT COUNT(*) FROM hairstyles WHERE cachedAt > :since")
    suspend fun freshCount(since: Long): Int
}

@Dao
interface GenerationDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: GenerationEntity)

    @Query("SELECT * FROM generations WHERE status IN ('SUCCEEDED') ORDER BY createdAtIso DESC")
    fun history(): Flow<List<GenerationEntity>>

    @Query("SELECT * FROM generations WHERE id = :id")
    suspend fun byId(id: String): GenerationEntity?

    @Query("DELETE FROM generations WHERE id = :id")
    suspend fun delete(id: String)
}

@Dao
interface FavoriteDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun add(item: FavoriteEntity)

    @Query("DELETE FROM favorites WHERE hairstyleId = :id")
    suspend fun remove(id: String)

    @Query("SELECT hairstyleId FROM favorites")
    fun allIds(): Flow<List<String>>
}

@Database(
    entities = [HairstyleEntity::class, GenerationEntity::class, FavoriteEntity::class,
                EditorProjectEntity::class],
    version = 2,
    exportSchema = false
)
abstract class HvDatabase : RoomDatabase() {
    abstract fun hairstyleDao(): HairstyleDao
    abstract fun generationDao(): GenerationDao
    abstract fun favoriteDao(): FavoriteDao
    abstract fun editorProjectDao(): EditorProjectDao

    companion object {
        /** v1 → v2: editor projects. CREATE IF NOT EXISTS — never destroys user data. */
        val MIGRATION_1_2 = object : androidx.room.migration.Migration(1, 2) {
            override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                db.execSQL(
                    """CREATE TABLE IF NOT EXISTS `editor_projects` (
                       `id` TEXT NOT NULL, `name` TEXT NOT NULL,
                       `canvasWidth` INTEGER NOT NULL, `canvasHeight` INTEGER NOT NULL,
                       `background` TEXT NOT NULL, `docJson` TEXT NOT NULL,
                       `createdAt` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL,
                       `deletedAt` INTEGER, PRIMARY KEY(`id`))"""
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_editor_projects_updatedAt` ON `editor_projects` (`updatedAt`)")
            }
        }
    }
}
