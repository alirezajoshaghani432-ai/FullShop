package com.hairvision.app.domain.usecase

import com.hairvision.app.domain.model.CreditBalance
import com.hairvision.app.domain.model.PlanCode
import javax.inject.Inject

/**
 * Pure credit arithmetic — unit-tested. Single source of truth for
 * "can this user generate?" and "what happens to the balance?".
 */
class CreditCalculator @Inject constructor() {

    data class PlanQuota(val monthlyCredits: Int)

    fun quotaFor(plan: PlanCode): PlanQuota = when (plan) {
        PlanCode.FREE -> PlanQuota(monthlyCredits = 5)
        PlanCode.PRO_MONTHLY -> PlanQuota(monthlyCredits = 60)
        PlanCode.PRO_YEARLY -> PlanQuota(monthlyCredits = 60)
    }

    /** Cost of one realistic generation in credits. */
    fun generationCost(): Int = 1

    fun canGenerate(balance: CreditBalance): Boolean =
        balance.planCreditsLeft > 0 || balance.purchasedCredits > 0

    /** Consumes plan credits first, then purchased credits. Negative results are impossible. */
    fun afterGeneration(balance: CreditBalance): CreditBalance {
        require(canGenerate(balance)) { "no credits available" }
        val cost = generationCost()
        if (balance.planCreditsLeft >= cost) {
            return balance.copy(planCreditsLeft = balance.planCreditsLeft - cost)
        }
        val remaining = cost - balance.planCreditsLeft
        return balance.copy(planCreditsLeft = 0, purchasedCredits = balance.purchasedCredits - remaining)
    }

    fun afterPurchase(balance: CreditBalance, creditsBought: Int): CreditBalance {
        require(creditsBought > 0) { "creditsBought must be positive" }
        return balance.copy(purchasedCredits = balance.purchasedCredits + creditsBought)
    }

    fun total(balance: CreditBalance): Int = balance.planCreditsLeft + balance.purchasedCredits
}
