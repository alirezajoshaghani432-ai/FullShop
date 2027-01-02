package com.hairvision.app

import com.hairvision.app.domain.model.CreditBalance
import com.hairvision.app.domain.model.PlanCode
import com.hairvision.app.domain.usecase.CreditCalculator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CreditCalculatorTest {

    private val calc = CreditCalculator()

    private fun balance(plan: Int, purchased: Int) =
        CreditBalance(planCreditsLeft = plan, purchasedCredits = purchased, monthlyQuota = 60)

    @Test
    fun `quota follows plan`() {
        assertEquals(5, calc.quotaFor(PlanCode.FREE).monthlyCredits)
        assertEquals(60, calc.quotaFor(PlanCode.PRO_MONTHLY).monthlyCredits)
        assertEquals(60, calc.quotaFor(PlanCode.PRO_YEARLY).monthlyCredits)
    }

    @Test
    fun `canGenerate requires any credit`() {
        assertTrue(calc.canGenerate(balance(1, 0)))
        assertTrue(calc.canGenerate(balance(0, 2)))
        assertFalse(calc.canGenerate(balance(0, 0)))
    }

    @Test
    fun `plan credits consumed first`() {
        val after = calc.afterGeneration(balance(3, 5))
        assertEquals(2, after.planCreditsLeft)
        assertEquals(5, after.purchasedCredits)
    }

    @Test
    fun `purchased credits cover plan shortfall without going negative`() {
        val after = calc.afterGeneration(balance(1, 2))
        assertEquals(0, after.planCreditsLeft)
        assertEquals(1, after.purchasedCredits)
        assertEquals(1, calc.total(after))
    }

    @Test
    fun `purchase adds credits`() {
        val after = calc.afterPurchase(balance(0, 1), 20)
        assertEquals(21, after.purchasedCredits)
        assertEquals(20, calc.total(after))
    }

    @Test(expected = IllegalArgumentException::class)
    fun `generation without credits is rejected`() {
        calc.afterGeneration(balance(0, 0))
    }

    @Test(expected = IllegalArgumentException::class)
    fun `non-positive purchase is rejected`() {
        calc.afterPurchase(balance(0, 0), 0)
    }
}
