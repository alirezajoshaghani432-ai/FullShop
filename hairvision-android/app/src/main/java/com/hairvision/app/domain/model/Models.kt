package com.hairvision.app.domain.model

/** Domain models — pure Kotlin, no framework annotations (Clean Architecture). */

data class User(
    val id: String,
    val email: String,
    val displayName: String,
    val photoUrl: String? = null,
    val plan: PlanCode = PlanCode.FREE,
    val credits: Int = 0,
    val country: String? = null
)

enum class PlanCode { FREE, PRO_MONTHLY, PRO_YEARLY }

data class Hairstyle(
    val id: String,
    val name: String,
    val nameFa: String? = null,
    val gender: Gender,
    val category: String,
    val length: String,
    val imageUrl: String,
    val popularity: Int = 0,
    val featured: Boolean = false,
    val premiumOnly: Boolean = false,
    val tags: List<String> = emptyList()
)

enum class Gender { MEN, WOMEN, UNISEX }

data class HairColorOption(
    val id: String,
    val name: String,
    val hex: String
)

data class GenerationJob(
    val id: String,
    val status: Status,
    val hairstyleId: String,
    val hairColorId: String? = null,
    val originalImageUrl: String? = null,
    val resultImageUrl: String? = null,
    val creditsSpent: Int = 0,
    val createdAtIso: String,
    val failureReason: String? = null
) {
    enum class Status { QUEUED, PROCESSING, SUCCEEDED, FAILED, CANCELLED }
}

data class Plan(
    val code: PlanCode,
    val name: String,
    val monthlyPriceMicros: Long,
    val currency: String,
    val monthlyCredits: Int,
    val features: List<String>,
    val playProductId: String?
)

data class CreditBalance(
    val planCreditsLeft: Int,
    val purchasedCredits: Int,
    val monthlyQuota: Int
)

/** Remote CMS configuration — editable from the Admin Dashboard without an app update. */
data class RemoteConfig(
    val appName: String,
    val heroTitle: String,
    val heroSubtitle: String,
    val banners: List<Banner>,
    val sectionOrder: List<String>,
    val maintenanceMode: Boolean,
    val maintenanceMessage: String?,
    val minSupportedVersion: String,
    val forceUpdate: Boolean,
    val supportEmail: String?,
    val termsUrl: String?,
    val privacyUrl: String?
)

data class Banner(
    val id: String,
    val title: String,
    val subtitle: String?,
    val ctaLabel: String?,
    val targetRoute: String?,
    val imageUrl: String?,
    val gradientCss: String?
)
