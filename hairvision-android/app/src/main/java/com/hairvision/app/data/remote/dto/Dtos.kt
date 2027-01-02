package com.hairvision.app.data.remote.dto

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Wire models — mirror docs/BACKEND-CONTRACT.md exactly. */

@Serializable
data class TokenResponseDto(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String,
    @SerialName("expires_in") val expiresInSeconds: Long,
    @SerialName("user") val user: UserDto
)

@Serializable
data class UserDto(
    val id: String,
    val email: String,
    @SerialName("display_name") val displayName: String,
    @SerialName("photo_url") val photoUrl: String? = null,
    val plan: String = "free",
    val credits: Int = 0,
    val country: String? = null
)

@Serializable
data class HairstyleDto(
    val id: String,
    val name: String,
    @SerialName("name_fa") val nameFa: String? = null,
    val gender: String,
    val category: String,
    @SerialName("length") val length: String,
    @SerialName("image_url") val imageUrl: String,
    val popularity: Int = 0,
    val featured: Boolean = false,
    @SerialName("premium_only") val premiumOnly: Boolean = false,
    val tags: List<String> = emptyList()
)

@Serializable
data class PagedHairstylesDto(
    val items: List<HairstyleDto>,
    val page: Int,
    val pages: Int,
    val total: Int
)

@Serializable
data class GenerationRequestDto(
    @SerialName("hairstyle_id") val hairstyleId: String,
    @SerialName("hair_color_id") val hairColorId: String? = null,
    @SerialName("photo_base64") val photoBase64: String,
    @SerialName("consent_granted") val consentGranted: Boolean
)

@Serializable
data class GenerationJobDto(
    val id: String,
    val status: String,
    @SerialName("hairstyle_id") val hairstyleId: String,
    @SerialName("hair_color_id") val hairColorId: String? = null,
    @SerialName("original_image_url") val originalImageUrl: String? = null,
    @SerialName("result_image_url") val resultImageUrl: String? = null,
    @SerialName("credits_spent") val creditsSpent: Int = 0,
    @SerialName("created_at") val createdAtIso: String,
    @SerialName("failure_reason") val failureReason: String? = null
)

@Serializable
data class RemoteConfigDto(
    @SerialName("app_name") val appName: String? = null,
    @SerialName("hero_title") val heroTitle: String? = null,
    @SerialName("hero_subtitle") val heroSubtitle: String? = null,
    val banners: List<BannerDto> = emptyList(),
    @SerialName("section_order") val sectionOrder: List<String> = emptyList(),
    @SerialName("maintenance_mode") val maintenanceMode: Boolean = false,
    @SerialName("maintenance_message") val maintenanceMessage: String? = null,
    @SerialName("min_supported_version") val minSupportedVersion: String? = null,
    @SerialName("force_update") val forceUpdate: Boolean = false,
    @SerialName("support_email") val supportEmail: String? = null,
    @SerialName("terms_url") val termsUrl: String? = null,
    @SerialName("privacy_url") val privacyUrl: String? = null
)

@Serializable
data class BannerDto(
    val id: String,
    val title: String,
    val subtitle: String? = null,
    @SerialName("cta_label") val ctaLabel: String? = null,
    @SerialName("target_route") val targetRoute: String? = null,
    @SerialName("image_url") val imageUrl: String? = null,
    @SerialName("gradient_css") val gradientCss: String? = null
)

@Serializable
data class PlanDto(
    val code: String,
    val name: String,
    @SerialName("monthly_price_micros") val monthlyPriceMicros: Long,
    val currency: String,
    @SerialName("monthly_credits") val monthlyCredits: Int,
    val features: List<String> = emptyList(),
    @SerialName("play_product_id") val playProductId: String? = null
)

@Serializable
data class CreditBalanceDto(
    @SerialName("plan_credits_left") val planCreditsLeft: Int,
    @SerialName("purchased_credits") val purchasedCredits: Int,
    @SerialName("monthly_quota") val monthlyQuota: Int
)

@Serializable
data class ApiErrorDto(
    val code: String? = null,
    val message: String? = null
)
// ─────────────── Phase 6: creative workspace (projects/folders/assets) ───────────────
@Serializable
data class ProjectDto(
    val id: String,
    val name: String,
    @SerialName("folder_id") val folderId: String? = null,
    @SerialName("cover_image_key") val coverImageKey: String? = null,
    @SerialName("updated_at") val updatedAt: String,
    @SerialName("asset_count") val assetCount: Int = 0,
    val deleted: Boolean = false
)

@Serializable
data class ProjectAssetDto(
    val id: String,
    val kind: String,
    @SerialName("image_key") val imageKey: String? = null,
    @SerialName("job_id") val jobId: String? = null,
    @SerialName("hairstyle_id") val hairstyleId: String? = null,
    val meta: Map<String, String> = emptyMap(),
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class ProjectDetailDto(
    val id: String,
    val name: String,
    @SerialName("folder_id") val folderId: String? = null,
    @SerialName("cover_image_key") val coverImageKey: String? = null,
    @SerialName("updated_at") val updatedAt: String,
    @SerialName("asset_count") val assetCount: Int = 0,
    val assets: List<ProjectAssetDto> = emptyList()
)

@Serializable
data class ProjectFolderDto(
    val id: String,
    val name: String,
    @SerialName("project_count") val projectCount: Int = 0
)

@Serializable
data class PagedProjectsDto(
    val items: List<ProjectDto> = emptyList(),
    val page: Int = 1,
    val pages: Int = 1,
    val total: Int = 0
)

// ─────────────── Phase 6: curated collections (Explore boards) ───────────────
@Serializable
data class CollectionDto(
    val id: String,
    val title: String? = null,
    val subtitle: String? = null,
    @SerialName("cover_url") val coverUrl: String? = null,
    val tag: String? = null,
    @SerialName("style_count") val styleCount: Int = 0,
    val styles: List<CollectionStyleDto> = emptyList()
)

@Serializable
data class CollectionStyleDto(
    val id: String,
    val name: String? = null,
    @SerialName("image_url") val imageUrl: String? = null,
    val popularity: Int = 0
)

// ─────────────── Phase 2: personalized recommendations ───────────────
@Serializable
data class RecommendationsDto(
    val items: List<HairstyleDto> = emptyList(),
    val basis: String = "global_popularity"
)

// ─────────────── Phase 3: secure photo upload receipt ───────────────
@Serializable
data class UploadDto(
    val id: String,
    @SerialName("storage_key") val storageKey: String = "",
    val mime: String = "image/jpeg",
    val size: Int = 0
)
