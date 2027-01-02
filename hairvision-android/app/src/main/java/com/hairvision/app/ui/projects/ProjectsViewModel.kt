package com.hairvision.app.ui.projects

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.data.remote.dto.ProjectDetailDto
import com.hairvision.app.data.remote.dto.ProjectDto
import com.hairvision.app.data.remote.dto.ProjectFolderDto
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Workspace state — server-first: the backend owns the data, Room stays out of the loop. */
data class ProjectsUiState(
    val loading: Boolean = false,
    val error: String? = null,
    val folders: List<ProjectFolderDto> = emptyList(),
    val projects: List<ProjectDto> = emptyList(),
    val selectedFolderId: String? = null,      // null = all; "" sentinel handled by screen
    val includeDeleted: Boolean = false,
    val openProject: ProjectDetailDto? = null,
    val total: Int = 0
)

@HiltViewModel
class ProjectsViewModel @Inject constructor(
    private val api: HairVisionApi
) : ViewModel() {

    private val _state = MutableStateFlow(ProjectsUiState())
    val state: StateFlow<ProjectsUiState> = _state

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            try {
                val s = _state.value
                val folderParam = s.selectedFolderId
                val projects = api.projects(
                    folder = folderParam,
                    includeDeleted = s.includeDeleted
                )
                val folders = api.folders()
                _state.update {
                    it.copy(loading = false, projects = projects.items, total = projects.total,
                            folders = folders)
                }
            } catch (e: Exception) {
                _state.update { it.copy(loading = false, error = e.message ?: "network error") }
            }
        }
    }

    fun selectFolder(folderId: String?) {
        _state.update { it.copy(selectedFolderId = folderId) }
        refresh()
    }

    fun toggleShowDeleted() {
        _state.update { it.copy(includeDeleted = !it.includeDeleted) }
        refresh()
    }

    fun openProject(id: String) {
        viewModelScope.launch {
            runCatching { api.project(id) }
                .onSuccess { detail -> _state.update { it.copy(openProject = detail) } }
                .onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun closeProject() = _state.update { it.copy(openProject = null) }

    fun createProject(name: String, folderId: String?) {
        viewModelScope.launch {
            runCatching {
                val body = buildMap<String, String> {
                    put("name", name)
                    if (folderId != null) put("folder_id", folderId)
                }
                api.createProject(body)
            }
                .onSuccess { refresh() }
                .onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun createFolder(name: String) {
        viewModelScope.launch {
            runCatching { api.createFolder(mapOf("name" to name)) }
                .onSuccess { refresh() }
                .onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun renameProject(id: String, name: String) {
        viewModelScope.launch {
            runCatching { api.updateProject(id, mapOf("name" to name)) }
                .onSuccess { refresh() }
                .onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun duplicateProject(id: String) {
        viewModelScope.launch {
            runCatching { api.duplicateProject(id) }.onSuccess { refresh() }
                .onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun deleteProject(id: String) {
        viewModelScope.launch {
            runCatching { api.deleteProject(id) }.onSuccess { refresh() }
                .onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun restoreProject(id: String) {
        viewModelScope.launch {
            runCatching { api.restoreProject(id) }.onSuccess { refresh() }
                .onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun deleteFolder(id: String) {
        viewModelScope.launch {
            runCatching { api.deleteFolder(id) }.onSuccess {
                if (_state.value.selectedFolderId == id) selectFolder(null) else refresh()
            }.onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }
}
