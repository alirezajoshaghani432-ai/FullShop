package com.hairvision.app.ui.studio

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hairvision.app.domain.model.GenerationJob
import com.hairvision.app.domain.model.HairColorOption
import com.hairvision.app.domain.model.Hairstyle
import com.hairvision.app.domain.repository.CatalogRepository
import com.hairvision.app.domain.repository.GenerationRepository
import com.hairvision.app.domain.usecase.CreditCalculator
import com.hairvision.app.domain.usecase.ValidatePhotoUseCase
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import javax.inject.Inject

/**
 * AI Studio state machine. Photo validation runs on-device first; generation
 * state mirrors the backend job (queued → processing → succeeded/failed).
 * A failed generation NEVER renders a fake result.
 */
@HiltViewModel
class StudioViewModel @Inject constructor(
    @dagger.hilt.android.qualifiers.ApplicationContext private val appContext: android.content.Context,
    private val photoValidator: ValidatePhotoUseCase,
    private val credits: CreditCalculator,
    private val generations: GenerationRepository,
    private val catalog: CatalogRepository
) : ViewModel() {

    enum class Step { PICK_PHOTO, SELECT_STYLE, GENERATING, DONE, FAILED }

    data class StudioUiState(
        val step: Step = Step.PICK_PHOTO,
        val photoUri: Uri? = null,
        val photoBase64: String? = null,
        val validationError: String? = null,
        val styles: List<Hairstyle> = emptyList(),
        val selectedHairstyleId: String? = null,
        val selectedColorId: String? = null,
        val job: GenerationJob? = null,
        val error: String? = null,
        val quotaBlocked: Boolean = false
    )

    val colors: List<HairColorOption> = listOf(
        HairColorOption("black", "Natural Black", "#231a14"),
        HairColorOption("dark_brown", "Dark Brown", "#3d2b1f"),
        HairColorOption("chocolate", "Chocolate Brown", "#5a3825"),
        HairColorOption("ash_brown", "Ash Brown", "#8b5a2b"),
        HairColorOption("blonde", "Blonde", "#c9a227"),
        HairColorOption("platinum", "Platinum Blonde", "#d8d3c8"),
        HairColorOption("copper", "Copper", "#b0672d"),
        HairColorOption("auburn", "Auburn", "#7a1f1f"),
        HairColorOption("burgundy", "Burgundy", "#7a1f3d"),
        HairColorOption("silver", "Silver", "#9aa0a6"),
        HairColorOption("pastel", "Pastel Pink", "#f2a6c7")
    )

    private val _state = MutableStateFlow(StudioUiState())
    val state: StateFlow<StudioUiState> = _state.asStateFlow()

    fun onPhotoPicked(uri: Uri, mimeType: String?, sizeBytes: Long, widthPx: Int?, heightPx: Int?) {
        viewModelScope.launch {
            when (val result = photoValidator(ValidatePhotoUseCase.PhotoInput(mimeType, sizeBytes, widthPx, heightPx))) {
                is ValidatePhotoUseCase.Result.Valid -> {
                    val base64 = withContext(Dispatchers.IO) { readBase64(uri) }
                    val styles = catalog.hairstyles(query = null, gender = null, category = null, page = 1).first()
                    _state.value = StudioUiState(
                        step = Step.SELECT_STYLE,
                        photoUri = uri,
                        photoBase64 = base64,
                        styles = styles.sortedByDescending { it.popularity }
                    )
                }
                is ValidatePhotoUseCase.Result.Invalid -> {
                    _state.value = StudioUiState(
                        step = Step.PICK_PHOTO,
                        photoUri = uri,
                        validationError = when (result.reason) {
                            ValidatePhotoUseCase.Result.Reason.FORMAT -> "Unsupported format — use JPEG, PNG or WebP."
                            ValidatePhotoUseCase.Result.Reason.TOO_LARGE -> "Photo is too large — pick one under 8 MB."
                            ValidatePhotoUseCase.Result.Reason.TOO_SMALL -> "Photo resolution is too low for a good result."
                            ValidatePhotoUseCase.Result.Reason.NO_DIMENSIONS -> "Could not read the photo dimensions."
                        }
                    )
                }
            }
        }
    }

    fun selectHairstyle(id: String) {
        _state.value = _state.value.copy(selectedHairstyleId = id)
    }

    fun selectColor(id: String?) {
        _state.value = _state.value.copy(selectedColorId = id)
    }

    fun retake() {
        _state.value = StudioUiState()
    }

    fun generate(onDone: (GenerationJob) -> Unit) {
        val s = _state.value
        val base64 = s.photoBase64 ?: return
        val styleId = s.selectedHairstyleId ?: return
        viewModelScope.launch {
            val balance = generations.creditBalance().getOrNull()
            if (balance != null && !credits.canGenerate(balance)) {
                _state.value = s.copy(step = Step.FAILED, quotaBlocked = true, error = "out_of_credits")
                return@launch
            }
            _state.value = s.copy(step = Step.GENERATING, error = null)
            generations.generate(base64, styleId, s.selectedColorId) { job ->
                _state.value = _state.value.copy(job = job)
            }
                .onSuccess { job ->
                    _state.value = _state.value.copy(step = Step.DONE, job = job)
                    onDone(job)
                }
                .onFailure { cause ->
                    _state.value = _state.value.copy(
                        step = Step.FAILED,
                        error = cause.message ?: "generation_failed"
                    )
                }
        }
    }

    fun cancel() {
        val job = _state.value.job ?: return
        viewModelScope.launch { generations.cancel(job.id) }
        _state.value = _state.value.copy(step = Step.SELECT_STYLE, job = null)
    }

    private suspend fun readBase64(uri: Uri): String = withContext(Dispatchers.IO) {
        val bytes = appContext.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalStateException("cannot reopen selected photo")
        // EXIF orientation applied before upload — camera photos arrive rotated (Phase 7 fix)
        val upright = com.hairvision.app.ui.editor.ExifFixer.fix(appContext, uri, bytes)
        android.util.Base64.encodeToString(upright, android.util.Base64.NO_WRAP)
    }

    /** Lightweight metadata probe for the validation pipeline (no bitmap decode yet). */
    fun readMetadata(uri: Uri): PhotoMetadata = runCatching {
        val resolver = appContext.contentResolver
        val mimeType = resolver.getType(uri)
        val sizeBytes = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: 0L
        val opts = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { android.graphics.BitmapFactory.decodeStream(it, null, opts) }
        PhotoMetadata(mimeType, sizeBytes, opts.outWidth.takeIf { it > 0 }, opts.outHeight.takeIf { it > 0 })
    }.getOrElse { PhotoMetadata(null, 0, null, null) }

    data class PhotoMetadata(
        val mimeType: String?,
        val sizeBytes: Long,
        val widthPx: Int?,
        val heightPx: Int?
    )
}
