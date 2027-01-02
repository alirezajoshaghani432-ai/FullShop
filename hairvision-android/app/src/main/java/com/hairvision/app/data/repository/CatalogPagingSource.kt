package com.hairvision.app.data.repository

import androidx.paging.PagingSource
import androidx.paging.PagingState
import com.hairvision.app.domain.model.Hairstyle
import com.hairvision.app.domain.repository.CatalogRepository
import kotlinx.coroutines.flow.first

/** Server-backed paging source: API page → cached Room read → domain items. */
class CatalogPagingSource(
    private val catalog: CatalogRepository,
    private val query: String?,
    private val gender: String?
) : PagingSource<Int, Hairstyle>() {

    override suspend fun load(params: LoadParams<Int>): LoadResult<Int, Hairstyle> {
        val page = params.key ?: 1
        return try {
            catalog.refreshCatalog()
            val items = catalog.hairstyles(query, gender, null, page).first()
            LoadResult.Page(
                data = items,
                prevKey = if (page == 1) null else page - 1,
                nextKey = if (items.isEmpty()) null else page + 1
            )
        } catch (e: Exception) {
            LoadResult.Error(e)
        }
    }

    override fun getRefreshKey(state: PagingState<Int, Hairstyle>): Int? =
        state.anchorPosition?.let { anchor -> (anchor / PAGE_SIZE).coerceAtLeast(1) }

    companion object { const val PAGE_SIZE = 24 }
}
