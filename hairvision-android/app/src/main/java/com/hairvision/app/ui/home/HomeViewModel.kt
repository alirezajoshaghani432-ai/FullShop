package com.hairvision.app.ui.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hairvision.app.domain.model.Banner
import com.hairvision.app.domain.model.Gender
import com.hairvision.app.domain.model.Hairstyle
import com.hairvision.app.domain.repository.CatalogRepository
import com.hairvision.app.domain.repository.CmsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Home dashboard: CMS-driven sections (banners, order) + catalog picks. */
@HiltViewModel
class HomeViewModel @Inject constructor(
    private val catalog: CatalogRepository,
    private val cms: CmsRepository
) : ViewModel() {

    data class HomeUiState(
        val loading: Boolean = true,
        val banners: List<Banner> = emptyList(),
        val trending: List<Hairstyle> = emptyList(),
        val menPicks: List<Hairstyle> = emptyList(),
        val womenPicks: List<Hairstyle> = emptyList(),
        val sectionOrder: List<String> = DEFAULT_ORDER,
        val offline: Boolean = false
    )

    private val _state = MutableStateFlow(HomeUiState())
    val state: StateFlow<HomeUiState> = _state.asStateFlow()

    val favorites: StateFlow<Set<String>> = catalog.favoriteIds()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptySet())

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _state.value = _state.value.copy(loading = true, offline = false)
            cms.refreshRemoteConfig()
            val config = runCatching { cms.remoteConfig().first() }.getOrNull()
            val catalogOk = catalog.refreshCatalog().isSuccess
            val feed = catalog.hairstyles(query = null, gender = null, category = null, page = 1).first()
            _state.value = HomeUiState(
                loading = false,
                banners = cms.banners(),
                trending = feed.sortedByDescending { it.popularity }.take(10),
                menPicks = feed.filter { it.gender == Gender.MEN }.take(8),
                womenPicks = feed.filter { it.gender == Gender.WOMEN }.take(8),
                sectionOrder = config?.sectionOrder ?: _state.value.sectionOrder,
                offline = !catalogOk
            )
        }
    }

    companion object {
        val DEFAULT_ORDER = listOf("hero", "banners", "trending", "men", "women", "cta")
    }
}
