package com.hairvision.app.data.repository

import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.domain.model.Plan
import com.hairvision.app.domain.model.PlanCode
import com.hairvision.app.domain.repository.SubscriptionRepository
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SubscriptionRepositoryImpl @Inject constructor(
    private val api: HairVisionApi
) : SubscriptionRepository {

    override suspend fun plans(): Result<List<Plan>> = runCatching {
        api.plans().map { it.toDomain() }
    }

    override suspend fun currentSubscription(): Result<Plan?> = runCatching {
        val active = api.creditBalance() // lightweight check; entitlement detail arrives in Phase 5
        null // explicit Phase 5 pending marker — entitlements come from server-verified purchases
    }

    /**
     * Google Play Billing: client obtains a purchase token, backend verifies it
     * against the Play Developer API and activates the entitlement. The client
     * NEVER trusts a local purchase result as payment confirmation.
     */
    override suspend fun acknowledgePendingPurchases(): Result<Unit> =
        Result.failure(UnsupportedOperationException("Google Play Billing integrates in Phase 5"))

    private fun com.hairvision.app.data.remote.dto.PlanDto.toDomain() = Plan(
        code = when (code) {
            "pro_monthly" -> PlanCode.PRO_MONTHLY
            "pro_yearly" -> PlanCode.PRO_YEARLY
            else -> PlanCode.FREE
        },
        name = name,
        monthlyPriceMicros = monthlyPriceMicros,
        currency = currency,
        monthlyCredits = monthlyCredits,
        features = features,
        playProductId = playProductId
    )
}
