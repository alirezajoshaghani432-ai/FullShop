package com.hairvision.app.domain.usecase

import javax.inject.Inject

/**
 * Photo validation for the AI Studio. Runs fully on-device BEFORE any upload:
 * format, size and basic quality gates. Face-visibility detection delegates to
 * the backend vision endpoint (MediaPipe on-device is a Phase 3 upgrade).
 */
class ValidatePhotoUseCase @Inject constructor() {

    data class PhotoInput(
        val mimeType: String?,
        val sizeBytes: Long,
        val widthPx: Int?,
        val heightPx: Int?
    )

    sealed interface Result {
        data object Valid : Result
        data class Invalid(val reason: Reason) : Result
        enum class Reason { FORMAT, TOO_LARGE, TOO_SMALL, NO_DIMENSIONS }
    }

    val allowedFormats = setOf("image/jpeg", "image/png", "image/webp")
    val maxUploadBytes: Long = 8L * 1024 * 1024
    val minDimensionPx = 256

    operator fun invoke(input: PhotoInput): Result {
        if (input.mimeType == null || input.mimeType !in allowedFormats) return Result.Invalid(Result.Reason.FORMAT)
        if (input.sizeBytes <= 0 || input.sizeBytes > maxUploadBytes) return Result.Invalid(Result.Reason.TOO_LARGE)
        val w = input.widthPx ?: return Result.Invalid(Result.Reason.NO_DIMENSIONS)
        val h = input.heightPx ?: return Result.Invalid(Result.Reason.NO_DIMENSIONS)
        if (w < minDimensionPx || h < minDimensionPx) return Result.Invalid(Result.Reason.TOO_SMALL)
        return Result.Valid
    }
}
