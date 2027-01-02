package com.hairvision.app.data.repository

import com.hairvision.app.data.local.GenerationDao
import com.hairvision.app.data.local.GenerationEntity
import com.hairvision.app.ai.AiTransformationEngine
import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.domain.model.CreditBalance
import com.hairvision.app.domain.model.GenerationJob
import com.hairvision.app.domain.repository.GenerationRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class GenerationRepositoryImpl @Inject constructor(
    private val engine: AiTransformationEngine,
    private val api: HairVisionApi,
    private val dao: GenerationDao
) : GenerationRepository {

    override fun history(): Flow<List<GenerationJob>> =
        dao.history().map { rows -> rows.map { it.toDomain() } }

    override suspend fun generate(
        photoBase64: String,
        hairstyleId: String,
        hairColorId: String?,
        onProgress: (GenerationJob) -> Unit
    ): Result<GenerationJob> {
        val result = engine.generate(
            photoBase64 = photoBase64,
            hairstyleId = hairstyleId,
            hairColorId = hairColorId,
            consentGranted = true,
            onProgress = onProgress
        )
        result.onSuccess { job ->
            dao.upsert(job.toEntity())
        }
        return result
    }

    override suspend fun cancel(jobId: String): Result<Unit> = engine.cancel(jobId)

    override suspend fun delete(jobId: String): Result<Unit> = runCatching {
        api.deleteGeneration(jobId)
        dao.delete(jobId)
    }

    override suspend fun creditBalance(): Result<CreditBalance> = runCatching {
        val dto = api.creditBalance()
        CreditBalance(dto.planCreditsLeft, dto.purchasedCredits, dto.monthlyQuota)
    }
}

private fun GenerationEntity.toDomain() = GenerationJob(
    id = id,
    status = GenerationJob.Status.valueOf(status),
    hairstyleId = hairstyleId,
    hairColorId = hairColorId,
    originalImageUrl = originalImageUrl,
    resultImageUrl = resultImageUrl,
    creditsSpent = creditsSpent,
    createdAtIso = createdAtIso,
    failureReason = failureReason
)

private fun GenerationJob.toEntity() = GenerationEntity(
    id = id,
    hairstyleId = hairstyleId,
    hairColorId = hairColorId,
    status = status.name,
    originalImageUrl = originalImageUrl,
    resultImageUrl = resultImageUrl,
    creditsSpent = creditsSpent,
    favorite = false,
    createdAtIso = createdAtIso,
    failureReason = failureReason
)
