package com.hairvision.app.data.remote.api

import com.hairvision.app.data.remote.dto.CreditBalanceDto
import com.hairvision.app.data.remote.dto.GenerationJobDto
import com.hairvision.app.data.remote.dto.GenerationRequestDto
import com.hairvision.app.data.remote.dto.HairstyleDto
import com.hairvision.app.data.remote.dto.PagedHairstylesDto
import com.hairvision.app.data.remote.dto.PlanDto
import com.hairvision.app.data.remote.dto.RemoteConfigDto
import com.hairvision.app.data.remote.dto.TokenResponseDto
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Backend REST contract (v1). Mirrors docs/BACKEND-CONTRACT.md — the same API
 * powers the admin dashboard and the web demo, so behavior stays consistent.
 */
interface HairVisionApi {

    // ---------- auth ----------
    @POST("auth/register")
    suspend fun register(@Body body: Map<String, String>): TokenResponseDto

    @POST("auth/login")
    suspend fun login(@Body body: Map<String, String>): TokenResponseDto

    @POST("auth/forgot-password")
    suspend fun requestPasswordReset(@Body body: Map<String, String>): Map<String, String>

    @POST("auth/logout")
    suspend fun logout()

    @DELETE("account")
    suspend fun deleteAccount()

    // ---------- catalog ----------
    @GET("hairstyles")
    suspend fun hairstyles(
        @Query("q") query: String? = null,
        @Query("gender") gender: String? = null,
        @Query("cat") category: String? = null,
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 24
    ): PagedHairstylesDto

    @GET("hairstyles/{id}")
    suspend fun hairstyle(@Path("id") id: String): HairstyleDto

    @POST("favorites/{hairstyleId}")
    suspend fun addFavorite(@Path("hairstyleId") hairstyleId: String): Map<String, String>

    @DELETE("favorites/{hairstyleId}")
    suspend fun removeFavorite(@Path("hairstyleId") hairstyleId: String): Map<String, String>

    // ---------- remote CMS config ----------
    @GET("config/app")
    suspend fun remoteConfig(): RemoteConfigDto

    // ---------- AI generation ----------
    @POST("generations")
    suspend fun enqueueGeneration(@Body body: GenerationRequestDto): GenerationJobDto

    @GET("generations/{id}")
    suspend fun generation(@Path("id") id: String): GenerationJobDto

    @POST("generations/{id}/cancel")
    suspend fun cancelGeneration(@Path("id") id: String): Map<String, String>

    @DELETE("generations/{id}")
    suspend fun deleteGeneration(@Path("id") id: String): Map<String, String>

    @GET("generations")
    suspend fun generationHistory(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 30
    ): List<GenerationJobDto>

    // ---------- credits & billing ----------
    @GET("billing/credits")
    suspend fun creditBalance(): CreditBalanceDto

    @GET("billing/plans")
    suspend fun plans(): List<PlanDto>
}
