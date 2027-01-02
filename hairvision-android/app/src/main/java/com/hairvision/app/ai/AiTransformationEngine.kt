package com.hairvision.app.ai

import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.data.remote.dto.GenerationRequestDto
import com.hairvision.app.domain.model.GenerationJob
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Dedicated AI provider integration layer.
 *
 * Contract:
 *  - Provider endpoint/model are SERVER-CONTROLLED (the backend proxies the AI
 *    vendor; the app only talks to /generations). API keys never reach the client.
 *  - No mock/fake success path exists in this class. If the backend or provider
 *    is unavailable the caller receives a failure and the UI must render an error.
 */
interface AiTransformationEngine {
    /**
     * Starts a realistic transformation job. [onProgress] receives polling
     * updates (QUEUED → PROCESSING → SUCCEEDED/FAILED). Cancellation is
     * best-effort and validated by the backend.
     */
    suspend fun generate(
        photoBase64: String,
        hairstyleId: String,
        hairColorId: String?,
        consentGranted: Boolean,
        onProgress: (GenerationJob) -> Unit
    ): Result<GenerationJob>

    suspend fun cancel(jobId: String): Result<Unit>
}

class AiNotConfiguredException(message: String) : IOException(message)

@Singleton
class RealAiTransformationEngine @Inject constructor(
    private val api: HairVisionApi,
    @javax.inject.Named("auth") private val client: OkHttpClient
) : AiTransformationEngine {

    private val pollIntervalMs = 1200L
    private val maxPolls = 100

    override suspend fun generate(
        photoBase64: String,
        hairstyleId: String,
        hairColorId: String?,
        consentGranted: Boolean,
        onProgress: (GenerationJob) -> Unit
    ): Result<GenerationJob> {
        return try {
            if (!consentGranted) {
                return Result.failure(AiNotConfiguredException("explicit consent required before processing a photo"))
            }
            val queued = api.enqueueGeneration(
                GenerationRequestDto(
                    hairstyleId = hairstyleId,
                    hairColorId = hairColorId,
                    photoBase64 = photoBase64,
                    consentGranted = true
                )
            )
            var job = queued.toDomain()
            onProgress(job)
            var polls = 0
            while (job.status == GenerationJob.Status.QUEUED || job.status == GenerationJob.Status.PROCESSING) {
                if (++polls > maxPolls) {
                    return Result.failure(IOException("generation timed out — job ${job.id} still ${job.status}"))
                }
                kotlinx.coroutines.delay(pollIntervalMs)
                job = api.generation(job.id).toDomain()
                onProgress(job)
            }
            if (job.status == GenerationJob.Status.SUCCEEDED && !job.resultImageUrl.isNullOrBlank()) {
                Result.success(job)
            } else {
                Result.failure(IOException(job.failureReason ?: "generation failed (${job.status})"))
            }
        } catch (e: AiNotConfiguredException) {
            Result.failure(e)
        } catch (e: IOException) {
            Result.failure(e)
        }
    }

    override suspend fun cancel(jobId: String): Result<Unit> = try {
        api.cancelGeneration(jobId)
        Result.success(Unit)
    } catch (e: IOException) {
        Result.failure(e)
    }

    /** Direct provider call used only when the backend exposes a passthrough mode. */
    private fun providerProbe(baseUrl: String, apiKeyHeader: String?): Boolean {
        if (apiKeyHeader.isNullOrBlank()) return false // keys are server-side only
        val request = Request.Builder()
            .url(baseUrl.trimEnd('/') + "/health")
            .header("Authorization", apiKeyHeader)
            .build()
        client.newBuilder().callTimeout(5, TimeUnit.SECONDS).build().newCall(request).execute().use {
            return it.isSuccessful
        }
    }

    private fun com.hairvision.app.data.remote.dto.GenerationJobDto.toDomain() = GenerationJob(
        id = id,
        status = when (status) {
            "queued" -> GenerationJob.Status.QUEUED
            "processing" -> GenerationJob.Status.PROCESSING
            "succeeded" -> GenerationJob.Status.SUCCEEDED
            "cancelled" -> GenerationJob.Status.CANCELLED
            else -> GenerationJob.Status.FAILED
        },
        hairstyleId = hairstyleId,
        hairColorId = hairColorId,
        originalImageUrl = originalImageUrl,
        resultImageUrl = resultImageUrl,
        creditsSpent = creditsSpent,
        createdAtIso = createdAtIso,
        failureReason = failureReason
    )

    private fun contentType() = "application/json; charset=utf-8".toMediaType()
}
