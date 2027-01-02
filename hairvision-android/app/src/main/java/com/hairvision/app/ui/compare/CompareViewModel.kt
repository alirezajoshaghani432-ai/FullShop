package com.hairvision.app.ui.compare

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hairvision.app.domain.repository.GenerationRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import javax.inject.Inject

@HiltViewModel
class CompareViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    generations: GenerationRepository
) : ViewModel() {
    val jobId: String = savedStateHandle.get<String>("jobId") ?: ""

    val history: StateFlow<List<com.hairvision.app.domain.model.GenerationJob>> =
        generations.history()
            .map { it.sortedByDescending { job -> job.createdAtIso } }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
}
