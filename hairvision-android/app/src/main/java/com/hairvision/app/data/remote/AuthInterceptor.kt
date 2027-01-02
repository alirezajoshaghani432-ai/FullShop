package com.hairvision.app.data.remote

import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Attaches the bearer token to every call. Tokens are kept in
 * EncryptedSharedPreferences (security-crypto), never logged, never in Bundle.
 */
@Singleton
class AuthInterceptor @Inject constructor(
    private val tokenStore: TokenStore
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val token = tokenStore.accessToken()
        val request = if (token.isNullOrBlank()) chain.request()
        else chain.request().newBuilder()
            .header("Authorization", "Bearer $token")
            .build()
        return chain.proceed(request)
    }
}

/**
 * Transparent 401 recovery: one refresh attempt per request chain.
 * A concurrent queue lock prevents parallel refresh stampedes.
 */
@Singleton
class TokenAuthenticator @Inject constructor(
    private val tokenStore: TokenStore,
    @javax.inject.Named("base") private val baseClient: OkHttpClient
) : Authenticator {

    private val refreshMutex = Mutex()

    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) >= 2) return null // give up after one retry
        val refreshToken = tokenStore.refreshToken() ?: return null

        val newTokens = runBlocking {
            refreshMutex.withLock {
                // Another thread may have refreshed already — re-check.
                if (tokenStore.accessToken() != response.request.header("Authorization")?.removePrefix("Bearer ")) {
                    return@runBlocking tokenStore.accessToken()
                }
                runCatching { refreshBlocking(refreshToken) }.getOrNull()
            }
        } ?: return null

        return response.request.newBuilder()
            .header("Authorization", "Bearer ${tokenStore.accessToken()}")
            .build()
    }

    private fun refreshBlocking(refreshToken: String): String? {
        val body = JSONObject().put("refresh_token", refreshToken)
            .toString().toRequestBody("application/json".toMediaType())
        val request = Request.Builder()
            .url(tokenStore.baseUrl().trimEnd('/') + "/auth/refresh")
            .post(body)
            .build()
        baseClient.newCall(request).execute().use { resp ->
            if (!resp.isSuccessful) return null
            val json = JSONObject(resp.body?.string() ?: return null)
            val access = json.optString("access_token")
            val refresh = json.optString("refresh_token", refreshToken)
            if (access.isBlank()) return null
            tokenStore.storeTokens(access, refresh)
            return access
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) { count++; prior = prior.priorResponse }
        return count
    }
}

/**
 * Secure token persistence. Uses EncryptedSharedPreferences; the base URL is
 * injected from BuildConfig — production secrets never live in the app binary.
 */
@Singleton
class TokenStore @Inject constructor(
    @dagger.hilt.android.qualifiers.ApplicationContext private val context: android.content.Context
) {
    private val prefs by lazy {
        val masterKey = androidx.security.crypto.MasterKey.Builder(context)
            .setKeyScheme(androidx.security.crypto.MasterKey.KeyScheme.AES256_GCM)
            .build()
        androidx.security.crypto.EncryptedSharedPreferences.create(
            context,
            "hv_secure_prefs",
            masterKey,
            androidx.security.crypto.EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            androidx.security.crypto.EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    fun baseUrl(): String = com.hairvision.app.BuildConfig.API_BASE_URL

    fun accessToken(): String? = prefs.getString(KEY_ACCESS, null)
    fun refreshToken(): String? = prefs.getString(KEY_REFRESH, null)

    fun storeTokens(access: String, refresh: String) {
        prefs.edit().putString(KEY_ACCESS, access).putString(KEY_REFRESH, refresh).apply()
    }

    fun clear() = prefs.edit().clear().apply()

    private companion object {
        const val KEY_ACCESS = "access_token"
        const val KEY_REFRESH = "refresh_token"
    }
}

/** Timeouts tuned for AI generation calls (long-running). */
object HttpDefaults {
    const val CONNECT_SECONDS = 15L
    const val READ_SECONDS = 120L
    const val WRITE_SECONDS = 60L
    val contentTypeJson = "application/json; charset=utf-8".toMediaType()
    val unit = TimeUnit.SECONDS
}
