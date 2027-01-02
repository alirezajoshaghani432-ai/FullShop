package com.hairvision.app.ui.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.hairvision.app.R
import com.hairvision.app.core.common.UiState
import com.hairvision.app.core.designsystem.GhostButton
import com.hairvision.app.core.designsystem.PrimaryButton
import com.hairvision.app.core.navigation.Routes

/**
 * Auth screens: sign in / register / password recovery.
 * Errors surface from the repository mapping (401 invalid credentials, 429 rate limit, network).
 */

@Composable
fun LoginScreen(nav: NavHostController, vm: AuthViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    AuthScaffold(
        title = stringResource(R.string.sign_in),
        footer = {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                TextButton(onClick = { nav.navigate(Routes.REGISTER) }) { Text(stringResource(R.string.sign_up)) }
                TextButton(onClick = { nav.navigate(Routes.FORGOT) }) { Text(stringResource(R.string.forgot_password)) }
            }
        }
    ) {
        OutlinedTextField(
            value = state.email,
            onValueChange = vm::onEmailChange,
            label = { Text(stringResource(R.string.email)) },
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Email),
            singleLine = true,
            isError = state.fieldError == AuthViewModel.FieldError.EMAIL,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = state.password,
            onValueChange = vm::onPasswordChange,
            label = { Text(stringResource(R.string.password)) },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Password),
            singleLine = true,
            isError = state.fieldError == AuthViewModel.FieldError.PASSWORD,
            modifier = Modifier.fillMaxWidth()
        )
        state.error?.let {
            Spacer(Modifier.height(10.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(20.dp))
        PrimaryButton(
            text = stringResource(R.string.sign_in),
            onClick = { vm.signIn { nav.navigate(Routes.HOME) { popUpTo(Routes.LOGIN) { inclusive = true } } } },
            loading = state is UiState.Loading,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(10.dp))
        GhostButton(
            text = stringResource(R.string.continue_as_guest),
            onClick = { nav.navigate(Routes.HOME) { popUpTo(Routes.LOGIN) { inclusive = true } } },
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
fun RegisterScreen(nav: NavHostController, vm: AuthViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    AuthScaffold(title = stringResource(R.string.sign_up), footer = {
        TextButton(onClick = { nav.popBackStack() }) { Text(stringResource(R.string.sign_in)) }
    }) {
        OutlinedTextField(
            value = state.displayName,
            onValueChange = vm::onDisplayNameChange,
            label = { Text("Name") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = state.email,
            onValueChange = vm::onEmailChange,
            label = { Text(stringResource(R.string.email)) },
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Email),
            singleLine = true,
            isError = state.fieldError == AuthViewModel.FieldError.EMAIL,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = state.password,
            onValueChange = vm::onPasswordChange,
            label = { Text(stringResource(R.string.password)) },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            isError = state.fieldError == AuthViewModel.FieldError.PASSWORD,
            supportingText = { Text("Min 8 chars, letters + digits") },
            modifier = Modifier.fillMaxWidth()
        )
        state.error?.let {
            Spacer(Modifier.height(10.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(20.dp))
        PrimaryButton(
            text = stringResource(R.string.sign_up),
            onClick = { vm.register { nav.navigate(Routes.HOME) { popUpTo(Routes.LOGIN) { inclusive = true } } } },
            loading = state is UiState.Loading,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
fun ForgotPasswordScreen(vm: AuthViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    AuthScaffold(title = stringResource(R.string.forgot_password), footer = {}) {
        OutlinedTextField(
            value = state.email,
            onValueChange = vm::onEmailChange,
            label = { Text(stringResource(R.string.email)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(20.dp))
        PrimaryButton(
            text = stringResource(R.string.forgot_password),
            onClick = { vm.sendPasswordReset() },
            loading = state is UiState.Loading,
            modifier = Modifier.fillMaxWidth()
        )
        state.infoMessage?.let {
            Spacer(Modifier.height(10.dp))
            Text(it, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun AuthScaffold(
    title: String,
    footer: @Composable () -> Unit,
    content: @Composable () -> Unit
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text(title, style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(24.dp))
        content()
        Spacer(Modifier.height(16.dp))
        footer()
    }
}
