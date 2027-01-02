package com.hairvision.app.ui.profile

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.NavHostController
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.GhostButton
import com.hairvision.app.core.designsystem.HvCard
import com.hairvision.app.core.designsystem.PrimaryButton
import com.hairvision.app.core.navigation.Routes
import com.hairvision.app.data.preferences.SettingsDataStore
import com.hairvision.app.domain.model.PlanCode
import com.hairvision.app.domain.repository.AuthRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Profile: identity, preferences, subscription entry point, privacy + legal. */
@HiltViewModel
class ProfileViewModel @Inject constructor(
    private val auth: AuthRepository,
    val settings: SettingsDataStore
) : ViewModel() {

    val user: StateFlow<com.hairvision.app.domain.model.User?> = auth.sessionUser
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    fun setTheme(option: SettingsDataStore.Theme) {
        viewModelScope.launch { settings.setTheme(option) }
    }

    fun signOut(onDone: () -> Unit) {
        viewModelScope.launch {
            auth.signOut()
            onDone()
        }
    }
}

@Composable
fun ProfileScreen(nav: NavHostController, vm: ProfileViewModel = hiltViewModel()) {
    val user by vm.user.collectAsStateWithLifecycle()
    val theme by vm.settings.themeFlow.collectAsStateWithLifecycle(SettingsDataStore.Theme.SYSTEM)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp)) {
        Text(stringResource(R.string.profile), style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(16.dp))

        HvCard {
            Text(user?.displayName ?: "Guest", style = MaterialTheme.typography.titleLarge)
            Text(
                user?.email ?: "Sign in to sync your looks",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        Spacer(Modifier.height(16.dp))
        HvCard {
            Text("Subscription", style = MaterialTheme.typography.titleMedium)
            Text(
                when (user?.plan) {
                    null, PlanCode.FREE -> "Free plan"
                    else -> "Pro — " + (user?.plan?.name ?: "")
                },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(Modifier.height(10.dp))
            PrimaryButton(
                text = "Manage plan & credits",
                onClick = { nav.navigate(Routes.SUBSCRIPTION) },
                modifier = Modifier.fillMaxWidth()
            )
        }

        Spacer(Modifier.height(16.dp))
        HvCard {
            Text("Appearance", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            Row {
                SettingsDataStore.Theme.entries.forEach { option ->
                    FilterChip(
                        selected = theme == option,
                        onClick = { vm.setTheme(option) },
                        label = { Text(option.name.lowercase().replaceFirstChar { it.uppercase() }) },
                        modifier = Modifier.padding(end = 8.dp)
                    )
                }
            }
        }

        Spacer(Modifier.height(16.dp))
        HvCard {
            Text("Legal & privacy", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            Text("Terms of service", style = MaterialTheme.typography.bodyMedium)
            Text("Privacy policy", style = MaterialTheme.typography.bodyMedium)
            Text(
                "Delete account",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error
            )
        }

        HorizontalDivider(Modifier.padding(vertical = 20.dp))

        if (user == null) {
            PrimaryButton(
                text = stringResource(R.string.sign_in),
                onClick = { nav.navigate(Routes.LOGIN) },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(10.dp))
            GhostButton(
                text = stringResource(R.string.continue_as_guest),
                onClick = { nav.navigate(Routes.HOME) },
                modifier = Modifier.fillMaxWidth()
            )
        } else {
            GhostButton(
                text = "Sign out",
                onClick = { vm.signOut { nav.navigate(Routes.LOGIN) } },
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}
