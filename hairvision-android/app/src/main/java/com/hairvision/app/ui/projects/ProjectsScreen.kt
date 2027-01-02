package com.hairvision.app.ui.projects

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.LoadingState
import com.hairvision.app.core.designsystem.SectionHeader
import com.hairvision.app.core.designsystem.GhostButton
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * Creative workspace (Master Prompt §5): folders, projects, duplicate, rename,
 * soft delete + restore. Server-first — all actions call the backend and refresh.
 */
@Composable
fun ProjectsScreen(nav: androidx.navigation.NavHostController, vm: ProjectsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val dateFmt = remember { DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM) }

    var showNewProject by remember { mutableStateOf(false) }
    var showNewFolder by remember { mutableStateOf(false) }
    var renameTarget by remember { mutableStateOf<String?>(null) }
    var renameValue by remember { mutableStateOf("") }

    Column(Modifier.fillMaxSize()) {
        SectionHeader(stringResource(R.string.projects))

        // folder chips row
        LazyRow(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            item {
                FilterChip(
                    selected = state.selectedFolderId == null,
                    onClick = { vm.selectFolder(null) },
                    label = { Text(stringResource(R.string.all_projects)) }
                )
            }
            items(state.folders, key = { it.id }) { folder ->
                FilterChip(
                    selected = state.selectedFolderId == folder.id,
                    onClick = { vm.selectFolder(folder.id) },
                    label = { Text("${folder.name} (${folder.projectCount})") }
                )
            }
            item {
                AssistChip(onClick = { showNewFolder = true }, label = { Text(stringResource(R.string.new_folder)) })
            }
        }

        Spacer(Modifier.height(8.dp))

        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                stringResource(R.string.project_count, state.total),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Row {
                TextButton(onClick = { vm.toggleShowDeleted() }) {
                    Text(stringResource(if (state.includeDeleted) R.string.hide_deleted else R.string.show_deleted))
                }
                OutlinedButton(onClick = { showNewProject = true }) {
                    Text(stringResource(R.string.new_project))
                }
            }
        }

        when {
            state.loading -> LoadingState(message = stringResource(R.string.loading))
            state.projects.isEmpty() -> EmptyProjects()
            else -> LazyColumn(
                Modifier.fillMaxSize().padding(horizontal = 20.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(state.projects, key = { it.id }) { project ->
                    ProjectCard(
                        project = project,
                        dateText = runCatching {
                            OffsetDateTime.parse(project.updatedAt).format(dateFmt)
                        }.getOrDefault(""),
                        onOpen = { vm.openProject(project.id) },
                        onRename = { renameTarget = project.id; renameValue = project.name },
                        onDuplicate = { vm.duplicateProject(project.id) },
                        onDelete = { vm.deleteProject(project.id) },
                        onRestore = { vm.restoreProject(project.id) }
                    )
                }
                item { Spacer(Modifier.height(24.dp)) }
            }
        }

        state.error?.let { err ->
            Text(
                err,
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(horizontal = 20.dp)
            )
        }
    }

    // ── dialogs ──
    if (showNewProject) {
        NameDialog(
            title = stringResource(R.string.new_project),
            confirmLabel = stringResource(R.string.create),
            onDismiss = { showNewProject = false },
            onConfirm = { name ->
                vm.createProject(name, state.selectedFolderId)
                showNewProject = false
            }
        )
    }
    if (showNewFolder) {
        NameDialog(
            title = stringResource(R.string.new_folder),
            confirmLabel = stringResource(R.string.create),
            onDismiss = { showNewFolder = false },
            onConfirm = { name ->
                vm.createFolder(name)
                showNewFolder = false
            }
        )
    }
    renameTarget?.let { id ->
        NameDialog(
            title = stringResource(R.string.rename),
            confirmLabel = stringResource(R.string.save),
            initial = renameValue,
            onDismiss = { renameTarget = null },
            onConfirm = { name ->
                vm.renameProject(id, name)
                renameTarget = null
            }
        )
    }

    // project detail sheet (assets list)
    state.openProject?.let { detail ->
        AlertDialog(
            onDismissRequest = { vm.closeProject() },
            title = { Text(detail.name) },
            text = {
                Column {
                    if (detail.assets.isEmpty()) {
                        Text(stringResource(R.string.empty_project_assets),
                             style = MaterialTheme.typography.bodyMedium)
                    } else {
                        Text(stringResource(R.string.asset_count, detail.assets.size),
                             style = MaterialTheme.typography.labelMedium)
                        detail.assets.take(6).forEach { asset ->
                            Text(
                                "• ${asset.kind} — ${asset.hairstyleId ?: ""}",
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.padding(top = 4.dp)
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { vm.closeProject() }) { Text(stringResource(R.string.close)) }
            },
            dismissButton = {
                TextButton(onClick = { vm.duplicateProject(detail.id) }) {
                    Text(stringResource(R.string.duplicate))
                }
            }
        )
    }
}

@Composable
private fun ProjectCard(
    project: com.hairvision.app.data.remote.dto.ProjectDto,
    dateText: String,
    onOpen: () -> Unit,
    onRename: () -> Unit,
    onDuplicate: () -> Unit,
    onDelete: () -> Unit,
    onRestore: () -> Unit
) {
    Card(
        onClick = onOpen,
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = if (project.deleted) MaterialTheme.colorScheme.surfaceVariant
            else MaterialTheme.colorScheme.surface
        )
    ) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(project.name, style = MaterialTheme.typography.titleMedium)
                    Text(
                        buildString {
                            append(dateText)
                            append(" · ")
                            append(stringResource(R.string.asset_count, project.assetCount))
                        },
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (project.deleted) {
                    Text(stringResource(R.string.deleted_tag),
                         style = MaterialTheme.typography.labelSmall,
                         color = MaterialTheme.colorScheme.error)
                }
            }
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (project.deleted) {
                    GhostButton(text = stringResource(R.string.restore), onClick = onRestore)
                } else {
                    TextButton(onClick = onRename) { Text(stringResource(R.string.rename)) }
                    TextButton(onClick = onDuplicate) { Text(stringResource(R.string.duplicate)) }
                    TextButton(onClick = onDelete) {
                        Text(stringResource(R.string.delete),
                             color = MaterialTheme.colorScheme.error)
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyProjects() {
    Column(
        Modifier.fillMaxWidth().padding(40.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(stringResource(R.string.empty_projects),
             style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.empty_projects_hint),
             style = MaterialTheme.typography.bodyMedium,
             color = MaterialTheme.colorScheme.onSurfaceVariant,
             modifier = Modifier.padding(top = 6.dp))
    }
}

@Composable
private fun NameDialog(
    title: String,
    confirmLabel: String,
    initial: String = "",
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit
) {
    var value by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            OutlinedTextField(
                value = value,
                onValueChange = { value = it },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        },
        confirmButton = {
            TextButton(
                onClick = { if (value.isNotBlank()) onConfirm(value.trim()) },
                enabled = value.isNotBlank()
            ) { Text(confirmLabel) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) }
        }
    )
}
