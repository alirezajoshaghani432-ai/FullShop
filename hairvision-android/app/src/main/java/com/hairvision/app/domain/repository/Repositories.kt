package com.hairvision.app.domain.repository

import com.hairvision.app.domain.model.Banner
import com.hairvision.app.domain.model.CreditBalance
import com.hairvision.app.domain.model.GenerationJob
import com.hairvision.app.domain.model.Hairstyle
import com.hairvision.app.domain.model.Plan
import com.hairvision.app.domain.model.RemoteConfig
import com.hairvision.app.domain.model.User
import kotlinx.coroutines.flow.Flow

/**
 * Repository contracts — the UI layer depends only on these interfaces.
 * Implementations live in data/ and can swap networking/caching without UI changes.
 */
interface AuthRepository {
    val sessionUser: Flow<User?>
    suspend fun signIn(email: String, password: String): Result<User>
    suspend fun register(email: String, password: String, displayName: String): Result<User>
    suspend fun sendPasswordReset(email: String): Result<Unit>
    suspend fun signOut()
    suspend fun deleteAccount(): Result<Unit>
}

interface CatalogRepository {
    /** Paged hairstyle feed; combined from API + Room cache for offline-friendly navigation. */
    fun hairstyles(query: String?, gender: String?, category: String?, page: Int): Flow<List<Hairstyle>>
    suspend fun hairstyle(id: String): Hairstyle?
    suspend fun refreshCatalog(): Result<Unit>
    suspend fun toggleFavorite(hairstyleId: String): Result<Boolean>
    fun favoriteIds(): Flow<Set<String>>
}

interface CmsRepository {
    /** Remote configuration published from the admin dashboard (no app update needed). */
    fun remoteConfig(): Flow<RemoteConfig>
    suspend fun refreshRemoteConfig(): Result<Unit>
    suspend fun banners(): List<Banner>
}

interface GenerationRepository {
    fun history(): Flow<List<GenerationJob>>
    suspend fun generate(
        photoBase64: String,
        hairstyleId: String,
        hairColorId: String?,
        onProgress: (GenerationJob) -> Unit
    ): Result<GenerationJob>

    suspend fun cancel(jobId: String): Result<Unit>
    suspend fun delete(jobId: String): Result<Unit>
    suspend fun creditBalance(): Result<CreditBalance>
}

interface SubscriptionRepository {
    suspend fun plans(): Result<List<Plan>>
    suspend fun currentSubscription(): Result<Plan?>
    /**
     * Google Play Billing purchase flow is wired in Phase 5.
     * The client NEVER decides payment success on its own — the backend
     * verifies the purchase token server-side and activates the entitlement.
     */
    suspend fun acknowledgePendingPurchases(): Result<Unit>
}
