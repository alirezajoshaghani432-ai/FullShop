package com.hairvision.app.data.repository

import com.hairvision.app.data.remote.TokenStore
import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.data.remote.dto.TokenResponseDto
import com.hairvision.app.data.remote.dto.UserDto
import com.hairvision.app.domain.model.PlanCode
import com.hairvision.app.domain.model.User
import com.hairvision.app.domain.repository.AuthRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepositoryImpl @Inject constructor(
    private val api: HairVisionApi,
    private val tokens: TokenStore
) : AuthRepository {

    private val userFlow = MutableStateFlow<User?>(null)

    override val sessionUser: Flow<User?> = userFlow.asStateFlow()

    override suspend fun signIn(email: String, password: String): Result<User> =
        call { api.login(mapOf("email" to email, "password" to password)) }

    override suspend fun register(email: String, password: String, displayName: String): Result<User> =
        call { api.register(mapOf("email" to email, "password" to password, "name" to displayName)) }

    override suspend fun sendPasswordReset(email: String): Result<Unit> = runCatching {
        // Always succeeds from the client's perspective — never confirm whether an account exists.
        try {
            api.requestPasswordReset(mapOf("email" to email))
        } catch (_: Exception) {
            // swallow: the response must not reveal whether the account exists
        }
        Unit
    }

    override suspend fun signOut() {
        runCatching { api.logout() }
        tokens.clear()
        userFlow.value = null
    }

    override suspend fun deleteAccount(): Result<Unit> = runCatching {
        api.deleteAccount()
        tokens.clear()
        userFlow.value = null
    }

    private suspend fun call(block: suspend () -> TokenResponseDto): Result<User> =
        runCatching {
            val response = block()
            tokens.storeTokens(response.accessToken, response.refreshToken)
            response.user.toDomain().also { userFlow.value = it }
        }.recoverCatching { cause -> throw mapError(cause) }

    private fun mapError(cause: Throwable): Throwable = when {
        cause is retrofit2.HttpException && cause.code() == 401 -> IOException("invalid_credentials")
        cause is retrofit2.HttpException && cause.code() == 429 -> IOException("rate_limited")
        cause is IOException -> IOException("network_unavailable")
        else -> cause
    }
}

fun UserDto.toDomain() = User(
    id = id,
    email = email,
    displayName = displayName,
    photoUrl = photoUrl,
    plan = when (plan) {
        "pro_monthly" -> PlanCode.PRO_MONTHLY
        "pro_yearly" -> PlanCode.PRO_YEARLY
        else -> PlanCode.FREE
    },
    credits = credits,
    country = country
)
