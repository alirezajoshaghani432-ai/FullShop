package com.hairvision.app

import com.hairvision.app.domain.usecase.ValidatePhotoUseCase
import org.junit.Assert.assertEquals
import org.junit.Test

class ValidatePhotoUseCaseTest {

    private val validator = ValidatePhotoUseCase()

    private fun input(mime: String? = "image/jpeg", size: Long = 2_000_000, w: Int? = 1080, h: Int? = 1080) =
        ValidatePhotoUseCase.PhotoInput(mime, size, w, h)

    @Test
    fun `valid photo passes`() {
        assertEquals(ValidatePhotoUseCase.Result.Valid, validator(input()))
    }

    @Test
    fun `unsupported format rejected`() {
        assertEquals(
            ValidatePhotoUseCase.Result.Invalid(ValidatePhotoUseCase.Result.Reason.FORMAT),
            validator(input(mime = "image/gif"))
        )
    }

    @Test
    fun `oversized file rejected`() {
        assertEquals(
            ValidatePhotoUseCase.Result.Invalid(ValidatePhotoUseCase.Result.Reason.TOO_LARGE),
            validator(input(size = 9L * 1024 * 1024))
        )
    }

    @Test
    fun `tiny resolution rejected`() {
        assertEquals(
            ValidatePhotoUseCase.Result.Invalid(ValidatePhotoUseCase.Result.Reason.TOO_SMALL),
            validator(input(w = 180, h = 180))
        )
    }
}
