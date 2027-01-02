package com.hairvision.app.ui.explore

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.paging.Pager
import androidx.paging.PagingConfig
import androidx.paging.PagingData
import androidx.paging.cachedIn
import com.hairvision.app.data.local.HairstyleDao
import com.hairvision.app.data.repository.CatalogPagingSource
import com.hairvision.app.domain.model.Hairstyle
import com.hairvision.app.domain.repository.CatalogRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Pinterest-style discovery: paged feed, debounced search, gender filter. */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class ExploreViewModel @Inject constructor(
    private val catalog: CatalogRepository,
    private val dao: HairstyleDao
) : ViewModel() {

    data class Filters(val query: String = "", val gender: String? = null)

    private val _filters = MutableStateFlow(Filters())
    val filters: StateFlow<Filters> = _filters.asStateFlow()

    val favorites = catalog.favoriteIds()

    val pages: Flow<PagingData<Hairstyle>> = _filters
        .flatMapLatest { f ->
            Pager(PagingConfig(pageSize = 24, enablePlaceholders = false)) {
                CatalogPagingSource(catalog, f.query.ifBlank { null }, f.gender)
            }.flow
        }
        .cachedIn(viewModelScope)

    fun setQuery(q: String) { _filters.value = _filters.value.copy(query = q) }
    fun setGender(g: String?) { _filters.value = _filters.value.copy(gender = g) }

    fun toggleFavorite(id: String) {
        viewModelScope.launch { catalog.toggleFavorite(id) }
    }
}
