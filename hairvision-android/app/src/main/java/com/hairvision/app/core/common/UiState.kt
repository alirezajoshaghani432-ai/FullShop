package com.hairvision.app.core.common

/**
 * Single state container for async UI data. Every screen consumes exactly this
 * hierarchy — loading, empty, success and error are never improvised per screen.
 */
sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data object Empty : UiState<Nothing>
    data class Success<T>(val data: T) : UiState<T>
    data class Failure(val kind: Kind, val message: String? = null) : UiState<Nothing> {
        enum class Kind { NETWORK, NOT_CONFIGURED, QUOTA, AUTH, VALIDATION, SERVER }
    }
}
