package com.hairvision.app.di

import com.hairvision.app.BuildConfig
import com.hairvision.app.data.remote.AuthInterceptor
import com.hairvision.app.data.remote.HttpDefaults
import com.hairvision.app.data.remote.TokenAuthenticator
import com.hairvision.app.data.remote.api.HairVisionApi
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import java.util.concurrent.TimeUnit
import javax.inject.Named
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    @Provides
    @Singleton
    fun provideJson(): Json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        explicitNulls = false
    }

    /**
     * Base client WITHOUT auth bindings — the token authenticator refreshes
     * through this one, breaking what would otherwise be a Dagger cycle.
     */
    @Provides
    @Singleton
    @Named("base")
    fun provideBaseClient(): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(HttpDefaults.CONNECT_SECONDS, HttpDefaults.unit)
        .readTimeout(HttpDefaults.READ_SECONDS, HttpDefaults.unit)
        .writeTimeout(HttpDefaults.WRITE_SECONDS, HttpDefaults.unit)
        .build()

    @Provides
    @Singleton
    @Named("auth")
    fun provideOkHttp(
        auth: AuthInterceptor,
        authenticator: TokenAuthenticator
    ): OkHttpClient {
        val builder = OkHttpClient.Builder()
            .connectTimeout(HttpDefaults.CONNECT_SECONDS, HttpDefaults.unit)
            .readTimeout(HttpDefaults.READ_SECONDS, HttpDefaults.unit)
            .writeTimeout(HttpDefaults.WRITE_SECONDS, HttpDefaults.unit)
            .addInterceptor(auth)
            .authenticator(authenticator)
        if (BuildConfig.DEBUG) {
            // Debug builds only — never log tokens or photos in release.
            builder.addInterceptor(HttpLoggingInterceptor().apply {
                level = HttpLoggingInterceptor.Level.BASIC
                redactHeader("Authorization")
            })
        }
        return builder.build()
    }

    @Provides
    @Singleton
    fun provideRetrofit(@Named("auth") client: OkHttpClient, json: Json): Retrofit =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL)
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()

    @Provides
    @Singleton
    fun provideApi(retrofit: Retrofit): HairVisionApi = retrofit.create(HairVisionApi::class.java)
}
