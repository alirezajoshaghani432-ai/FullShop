package com.hairvision.app.ui.explore

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.data.remote.dto.CollectionDto
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Curated inspiration boards for Explore — graceful offline: section hides. */
@HiltViewModel
class CollectionsViewModel @Inject constructor(
    private val api: HairVisionApi
) : ViewModel() {

    private val _collections = MutableStateFlow<List<CollectionDto>?>(null)
    val collections: StateFlow<List<CollectionDto>?> = _collections

    init {
        viewModelScope.launch {
            runCatching { api.collections() }
                .onSuccess { list -> _collections.update { list.ifEmpty { null } } }
                .onFailure { _collections.update { null } }   // offline -> hide the section
        }
    }
}
