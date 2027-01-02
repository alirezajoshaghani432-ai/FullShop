package com.hairvision.app.data.repository

import com.hairvision.app.data.local.FavoriteDao
import com.hairvision.app.data.local.FavoriteEntity
import com.hairvision.app.data.local.HairstyleDao
import com.hairvision.app.data.local.HairstyleEntity
import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.domain.model.Gender
import com.hairvision.app.domain.model.Hairstyle
import com.hairvision.app.domain.repository.CatalogRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class CatalogRepositoryImpl @Inject constructor(
    private val api: HairVisionApi,
    private val dao: HairstyleDao,
    private val favorites: FavoriteDao,
    private val json: Json
) : CatalogRepository {

    private val cacheTtlMs = TimeUnit.HOURS.toMillis(12)

    override fun hairstyles(query: String?, gender: String?, category: String?, page: Int): Flow<List<Hairstyle>> =
        dao.all().map { rows: List<HairstyleEntity> ->
            val filtered = rows.filter { row ->
                (gender == null || row.gender == gender || row.gender == "unisex") &&
                    (category == null || row.category == category) &&
                    (query.isNullOrBlank() || row.name.contains(query, ignoreCase = true) ||
                        row.tagsJson.contains(query, ignoreCase = true))
            }
            filtered.asSequence()
                .sortedByDescending { it.popularity }
                .drop((page - 1) * PAGE_SIZE)
                .take(PAGE_SIZE)
                .map { it.toDomain() }
                .toList()
        }

    override suspend fun hairstyle(id: String): Hairstyle? = dao.byId(id)?.toDomain()

    /** Recommendations: server picks when the cache is fresh; featured items locally otherwise. */
    override fun hairstylesRecommended(): Flow<List<Hairstyle>> =
        dao.all().map { rows ->
            val base = rows.filter { it.featured }.ifEmpty { rows.sortedByDescending { r -> r.popularity } }
            base.take(10).map { it.toDomain() }
        }

    override suspend fun refreshCatalog(): Result<Unit> = runCatching {
        var page = 1
        val all = mutableListOf<HairstyleEntity>()
        while (true) {
            val paged = api.hairstyles(page = page, limit = 100)
            all += paged.items.map { it.toEntity(json) }
            if (page >= paged.pages || paged.items.isEmpty()) break
            page++
        }
        dao.upsertAll(all)
    }.map { }

    override suspend fun toggleFavorite(hairstyleId: String): Result<Boolean> = runCatching {
        val currentlyFav = favorites.allIds().map { it.toSet() }.first().contains(hairstyleId)
        if (currentlyFav) {
            api.removeFavorite(hairstyleId)
            favorites.remove(hairstyleId)
            false
        } else {
            api.addFavorite(hairstyleId)
            favorites.add(FavoriteEntity(hairstyleId, java.time.Instant.now().toString()))
            true
        }
    }

    override fun favoriteIds(): Flow<Set<String>> = favorites.allIds().map { it.toSet() }

    private fun HairstyleEntity.toDomain(): Hairstyle = Hairstyle(
        id = id, name = name, nameFa = nameFa,
        gender = when (gender) { "m" -> Gender.MEN; "w" -> Gender.WOMEN; else -> Gender.UNISEX },
        category = category, length = length, imageUrl = imageUrl,
        popularity = popularity, featured = featured, premiumOnly = premiumOnly,
        tags = runCatching {
            Json.decodeFromString(ListSerializer(String.serializer()), tagsJson)
        }.getOrDefault(emptyList())
    )

    private fun HairstyleDtoExt.toEntity(json: Json): HairstyleEntity = HairstyleEntity(
        id = id, name = name, nameFa = nameFa, gender = gender, category = category,
        length = length, imageUrl = imageUrl, popularity = popularity,
        featured = featured, premiumOnly = premiumOnly,
        tagsJson = Json.encodeToString(ListSerializer(String.serializer()), tags),
        cachedAt = System.currentTimeMillis()
    )

    companion object { const val PAGE_SIZE = 24 }
}

private typealias HairstyleDtoExt = com.hairvision.app.data.remote.dto.HairstyleDto
