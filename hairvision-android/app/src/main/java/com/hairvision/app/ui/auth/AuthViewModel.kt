package com.hairvision.app.ui.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hairvision.app.domain.repository.AuthRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException
import javax.inject.Inject

/** Shared auth state machine — validation happens BEFORE any network call. */
@HiltViewModel
class AuthViewModel @Inject constructor(
    private val auth: AuthRepository
) : ViewModel() {

    enum class FieldError { EMAIL, PASSWORD }

    data class AuthUiState(
        val email: String = "",
        val password: String = "",
        val displayName: String = "",
        val fieldError: FieldError? = null,
        val error: String? = null,
        val infoMessage: String? = null
    )

    private val _state = MutableStateFlow(AuthUiState())
    val state = _state.asStateFlow()

    fun onEmailChange(v: String) = _state.update { it.copy(email = v.trim(), fieldError = null, error = null) }
    fun onPasswordChange(v: String) = _state.update { it.copy(password = v, fieldError = null, error = null) }
    fun onDisplayNameChange(v: String) = _state.update { it.copy(displayName = v.trim()) }

    private fun validate(): Boolean {
        val s = _state.value
        val emailOk = android.util.Patterns.EMAIL_ADDRESS.matcher(s.email).matches()
        val pwOk = s.password.length >= 8 && s.password.any { it.isLetter() } && s.password.any { it.isDigit() }
        val err = when {
            !emailOk -> FieldError.EMAIL
            !pwOk -> FieldError.PASSWORD
            else -> null
        }
        if (err != null) _state.update { it.copy(fieldError = err) }
        return err == null
    }

    fun signIn(onSuccess: () -> Unit) {
        if (!validate()) return
        launch({ auth.signIn(_state.value.email, _state.value.password) }, "Invalid email or password.", onSuccess)
    }

    fun register(onSuccess: () -> Unit) {
        if (!validate()) return
        launch({ auth.register(_state.value.email, _state.value.password, _state.value.displayName) }, "Registration failed.", onSuccess)
    }

    fun sendPasswordReset() {
        val s = _state.value
        if (!android.util.Patterns.EMAIL_ADDRESS.matcher(s.email).matches()) {
            _state.update { it.copy(fieldError = FieldError.EMAIL) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(error = null) }
            auth.sendPasswordReset(s.email)
                .onSuccess { _state.update { it.copy(infoMessage = "If the account exists, a reset link was sent.") } }
                .onFailure { _state.update { it.copy(infoMessage = "If the account exists, a reset link was sent.") } }
        }
    }

    private fun launch(block: suspend () -> Result<*>, fallbackError: String, onSuccess: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(error = null) }
            block()
                .onSuccess { onSuccess() }
                .onFailure { cause ->
                    _state.update {
                        it.copy(error = when ((cause as? IOException)?.message) {
                            "rate_limited" -> "Too many attempts — try again in a minute."
                            "network_unavailable" -> "Network problem — check your connection."
                            else -> fallbackError
                        })
                    }
                }
        }
    }
}
