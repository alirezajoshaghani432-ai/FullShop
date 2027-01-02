package com.hairvision.app.ui.subscription

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.navigation.NavHostController
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.ErrorState
import com.hairvision.app.core.designsystem.GhostButton
import com.hairvision.app.core.designsystem.LoadingState
import com.hairvision.app.core.designsystem.PrimaryButton
import com.hairvision.app.core.common.UiState
import com.hairvision.app.domain.model.Plan
import com.hairvision.app.domain.repository.SubscriptionRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Subscription screen: plan list is SERVER-controlled (never hardcoded prices).
 * Purchase executes through Google Play Billing in Phase 5; until then the
 * screen shows plans and an honest "pending configuration" purchase state.
 */
@HiltViewModel
class SubscriptionViewModel @Inject constructor(
    private val subscriptions: SubscriptionRepository
) : ViewModel() {

    private val _state = MutableStateFlow<UiState<List<Plan>>>(UiState.Loading)
    val state: StateFlow<UiState<List<Plan>>> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            _state.value = UiState.Loading
            subscriptions.plans()
                .onSuccess { plans ->
                    _state.value = if (plans.isEmpty()) UiState.Empty else UiState.Success(plans)
                }
                .onFailure { _state.value = UiState.Failure(UiState.Failure.Kind.SERVER, it.message) }
        }
    }

    fun purchase(plan: Plan) {
        // Phase 5: launch Play Billing flow → server-side verification → entitlement.
        _state.value = UiState.Failure(UiState.Failure.Kind.NOT_CONFIGURED, "billing_pending")
    }
}

@Composable
fun SubscriptionScreen(nav: NavHostController, vm: SubscriptionViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()

    Column(Modifier.fillMaxSize().padding(20.dp)) {
        Text("Plans", style = MaterialTheme.typography.headlineMedium)
        Text(
            "Server-controlled pricing — transparent limits, cancel anytime.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(16.dp))

        when (val s = state) {
            is UiState.Loading -> LoadingState("")
            is UiState.Empty -> ErrorState("No plans available", "The catalog will appear once configured.", onRetry = { vm.load() })
            is UiState.Failure ->
                if (s.kind == UiState.Failure.Kind.NOT_CONFIGURED)
                    ErrorState(
                        title = "Google Play Billing pending",
                        body = "Purchases activate in Phase 5 after the backend verification endpoint is configured.",
                        onRetry = null
                    )
                else ErrorState("Could not load plans", s.message, onRetry = { vm.load() })
            is UiState.Success -> LazyColumn {
                items(s.data) { plan ->
                    Card(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                        Column(Modifier.padding(16.dp)) {
                            Row {
                                Text(plan.name, style = MaterialTheme.typography.titleLarge)
                                Spacer(Modifier.weight(1f))
                                Text(
                                    "${plan.monthlyPriceMicros / 1_000_000} ${plan.currency}/mo",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                            Text(
                                "${plan.monthlyCredits} credits / month",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Spacer(Modifier.height(10.dp))
                            if (plan.playProductId != null) {
                                PrimaryButton(
                                    text = stringResource(R.string.save),
                                    onClick = { vm.purchase(plan) },
                                    modifier = Modifier.fillMaxWidth()
                                )
                            } else {
                                GhostButton(
                                    text = "Pending configuration",
                                    onClick = { vm.purchase(plan) },
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
